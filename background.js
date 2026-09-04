// Intercepts PDF navigations and sends them to the extension's viewer.
//
// http(s) PDFs: a declarativeNetRequest dynamic redirect rule (DNR cannot
// match the file: scheme, and redirecting via DNR requires viewer.html to be
// listed in web_accessible_resources).
//
// file:// PDFs: a tabs.onUpdated listener that rewrites the tab URL. Reading
// file:// tab URLs additionally requires the user to enable "Allow access to
// file URLs" for this extension; the viewer shows a help banner when its
// fetch of a file:// URL fails.

const VIEWER_URL = chrome.runtime.getURL('viewer/viewer.html');
const PDF_RULE_ID = 1;

chrome.runtime.onInstalled.addListener(() => {
  chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [PDF_RULE_ID],
    addRules: [
      {
        id: PDF_RULE_ID,
        priority: 1,
        condition: {
          // Main-frame navigations only: embedded PDFs and download links
          // (resourceType "object"/"sub_frame"/"other") are left alone.
          regexFilter: '^https?://.+\\.pdf(\\?.*)?$',
          isUrlFilterCaseSensitive: false,
          resourceTypes: ['main_frame'],
        },
        action: {
          type: 'redirect',
          // \0 = the whole matched URL, passed through unencoded; the viewer
          // parses everything after "?file=" as the raw URL.
          redirect: { regexSubstitution: VIEWER_URL + '?file=\\0' },
        },
      },
    ],
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  const url = changeInfo.url;
  if (!url) return;
  const path = url.split('#')[0].split('?')[0];
  if (!/^file:\/\/.+\.pdf$/i.test(path)) return;
  chrome.tabs.update(tabId, {
    url: VIEWER_URL + '?file=' + encodeURIComponent(url),
  });
});

// Toolbar icon opens an empty viewer with the "Open PDF…" picker.
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: VIEWER_URL });
});

chrome.runtime.setUninstallURL('https://jotlayer.com/sidepdf/uninstall-feedback');
