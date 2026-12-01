import '../video/notebooks.js';
import { editorBusy } from './rating.js';

const JOTLAYER_STORE_URL = 'https://chromewebstore.google.com/detail/jotlayer-draw-on-notion-h/jagldjpfejaiccobhdgofbjaemjkmpjo';
export const JOTLAYER_ICON = new URL('./assets/jotlayer-icon.png', import.meta.url).href;
const DRAWING_HERO = new URL('./assets/jotlayer-drawing-hero.png', import.meta.url).href;
const CHROME_ICON = new URL('./assets/chrome-store-icon.png', import.meta.url).href;

const PROMO_KEY = 'sidepdf.jotlayerPromo.v1';
const INSTALL_DELAY = 10 * 24 * 60 * 60 * 1000;
const CHECK_DELAY = 5000;

export function jotLayerStoreUrl(campaign) {
  const url = new URL(JOTLAYER_STORE_URL);
  url.searchParams.set('utm_source', 'sidepdf');
  url.searchParams.set('utm_medium', 'extension');
  // Chrome Web Store Impressions breaks out campaigns by name.
  url.searchParams.set('utm_campaign', campaign);
  return url.href;
}

function showJotLayerPromo(campaign) {
  if (document.querySelector('.jotlayer-promo[open]')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'sidepdf-settings pro-pitch jotlayer-promo';
  dialog.setAttribute('aria-labelledby', 'jotlayer-promo-title');
  dialog.innerHTML = `
    <button type="button" class="settings-close" aria-label="Close JotLayer introduction" autofocus>×</button>
    <p class="pro-pitch-eyebrow jotlayer-promo-brand"><img src="${JOTLAYER_ICON}" alt="" width="22" height="22">JotLayer for Notion</p>
    <div class="pro-pitch-hero">
      <div>
        <h2 id="jotlayer-promo-title">Draw directly on Notion pages without embedding any links</h2>
        <p class="pro-pitch-description">Take handwritten notes, sketch ideas and highlight what matters right on the page.</p>
      </div>
      <img class="jotlayer-promo-art" src="${DRAWING_HERO}" alt="" width="480" height="480">
    </div>
    <ul class="pro-pitch-benefits">
      <li>Use pens, highlighters and arrows alongside your notes.</li>
      <li>Keep your drawings in place as you scroll.</li>
      <li>Export your work as a PDF or PNG.</li>
    </ul>
    <div class="settings-actions">
      <a class="settings-upgrade pro-pitch-upgrade" href="${jotLayerStoreUrl(campaign)}" target="_blank" rel="noopener noreferrer"><img class="jotlayer-store-icon" src="${CHROME_ICON}" alt="" width="18" height="18">View on Chrome Web Store <span aria-hidden="true">↗</span></a>
    </div>`;
  const close = () => dialog.close();
  dialog.querySelector('.settings-close').addEventListener('click', close);
  dialog.querySelector('.settings-upgrade').addEventListener('click', close);
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}

export function openJotLayerPromo() {
  showJotLayerPromo('jotlayer_promo_manual');
  try { localStorage.setItem(PROMO_KEY, '1'); } catch { /* Manual access still works. */ }
}

export async function scheduleJotLayerPromo(onboardingBusy) {
  if (!globalThis.chrome?.runtime?.id || !navigator.locks) return;
  let dueAt;
  try {
    if (localStorage.getItem(PROMO_KEY)) return;
    const { createdAt } = await globalThis.videoNotebooks.getInstallation();
    if (!Number.isFinite(createdAt)) return;
    dueAt = createdAt + INSTALL_DELAY;
  } catch {
    return;
  }

  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  let timer;
  const stop = () => {
    clearTimeout(timer);
    lifecycle.abort();
  };
  function queueCheck() {
    clearTimeout(timer);
    timer = setTimeout(check, Math.max(CHECK_DELAY, dueAt - Date.now()));
  }
  async function check() {
    try {
      await navigator.locks.request(PROMO_KEY, () => {
        if (signal.aborted || localStorage.getItem(PROMO_KEY)) return stop();
        if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
        if (Date.now() < dueAt || onboardingBusy() || editorBusy() || document.getElementById('rate-modal')?.hidden === false) {
          queueCheck();
          return;
        }
        localStorage.setItem(PROMO_KEY, '1');
        stop();
        showJotLayerPromo('jotlayer_promo_day_10');
      });
    } catch {
      stop();
    }
  }
  window.addEventListener('focus', queueCheck, { signal });
  document.addEventListener('visibilitychange', queueCheck, { signal });
  window.addEventListener('pagehide', stop, { once: true, signal });
  queueCheck();
}
