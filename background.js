// Load all classic-worker dependencies eagerly from extension-root URLs.
// Keeping the complete chain here avoids nested relative-path loading and
// ensures Chrome caches every dependency when the worker is installed.
if (typeof importScripts === 'function') {
  importScripts(
    chrome.runtime.getURL('video/notebooks.js'),
    chrome.runtime.getURL('video/dev-config.js'),
    chrome.runtime.getURL('video/pro-access.js'),
    chrome.runtime.getURL('video/auth-config.js'),
    chrome.runtime.getURL('video/upgrade-attribution.js'),
    chrome.runtime.getURL('video/video-links.js'),
    chrome.runtime.getURL('video/auth.js'),
    chrome.runtime.getURL('video/purchase-polling.js'),
    chrome.runtime.getURL('video/pricing-checkout.js'),
    chrome.runtime.getURL('video/slide-scan-background.js'),
    chrome.runtime.getURL('video/background.js'),
  );
}
// Intercepts PDF navigations and sends them to the extension's viewer.
//
// http(s) PDFs: a declarativeNetRequest dynamic redirect rule. DNR cannot
// match the file: scheme. DNR needs a web-accessible destination, so it opens
// the handoff page, which passes validated PDF URLs to the private editor.
//
// file:// PDFs: a tabs.onUpdated listener that rewrites the tab URL. Reading
// file:// tab URLs additionally requires the user to enable "Allow access to
// file URLs" for this extension; the viewer shows a help banner when its
// fetch of a file:// URL fails.

const VIEWER_URL = chrome.runtime.getURL('viewer/viewer.html');
const PDF_HANDOFF_URL = chrome.runtime.getURL('viewer/pdf-handoff.html');
const PDF_RULE_ID = 1;

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install' || reason === 'update') {
    void globalThis.videoNotebooks.getInstallation().catch(() => {});
  }
  chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [PDF_RULE_ID],
    addRules: [
      {
        id: PDF_RULE_ID,
        priority: 1,
        condition: {
          // Main-frame navigations only: embedded PDFs and download links
          // (resourceType "object"/"sub_frame"/"other") are left alone.
          regexFilter: '^https?://[^/?#]+/[^?#]*\\.pdf(\\?.*)?$',
          isUrlFilterCaseSensitive: false,
          resourceTypes: ['main_frame'],
        },
        action: {
          type: 'redirect',
          // \0 = the whole matched URL, passed through unencoded; the viewer
          // handoff parses everything after "?file=" as the raw URL.
          redirect: { regexSubstitution: PDF_HANDOFF_URL + '?file=\\0' },
        },
      },
    ],
  });
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  const url = changeInfo.url;
  if (!url) return;
  const path = url.split('#')[0].split('?')[0];
  if (!/^file:\/\/.+\.pdf$/i.test(path)) return;
  // Session rules survive service-worker suspension; use the same exception
  // for local-file interception as for network redirects.
  const rules = await chrome.declarativeNetRequest.getSessionRules();
  if (rules.some(r => r.condition.tabIds?.includes(tabId) &&
    new RegExp(r.condition.regexFilter).test(url.split('#')[0]))) return;
  chrome.tabs.update(tabId, {
    url: VIEWER_URL + '?file=' + encodeURIComponent(url),
  });
});

// Toolbar icon opens an empty viewer with the "Open PDF…" picker.
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: VIEWER_URL });
});

chrome.runtime.setUninstallURL('https://jotlayer.com/sidepdf/uninstall-feedback');

// A failed document is bypassed only in its own tab, for its exact URL.
// Keep the exception for reloads; it disappears on tab close/browser restart.
const NATIVE_RULE_BASE = 10000;
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== 'open-native-pdf') return;
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 ||
      sender.url?.split('?')[0] !== VIEWER_URL || !sender.tab) {
    respond({ ok: false });
    return;
  }
  (async () => {
    const url = new URL(message.url);
    if (!['http:', 'https:', 'file:'].includes(url.protocol)) throw new Error('Invalid PDF URL');
    const target = url.href.split('#')[0];
    const regexFilter = '^' + target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$';
    const id = NATIVE_RULE_BASE + sender.tab.id;
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [id],
      addRules: [{ id, priority: 2, action: { type: 'allow' }, condition: {
        regexFilter, isUrlFilterCaseSensitive: true,
        tabIds: [sender.tab.id], resourceTypes: ['main_frame'],
      } }],
    });
    try {
      await chrome.tabs.update(sender.tab.id, { url: url.href });
    } catch (err) {
      await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [id] });
      throw err;
    }
    respond({ ok: true });
  })().catch(err => respond({ ok: false, error: err.message }));
  return true;
});
chrome.tabs.onRemoved.addListener(tabId => {
  chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [NATIVE_RULE_BASE + tabId],
  }).catch(() => {});
});
