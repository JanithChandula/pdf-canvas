// Asks for a Chrome Web Store rating once the extension has proved useful.
//
// The trigger is FIVE DISTINCT DOCUMENTS, not five loads: every Save reloads
// the baked file and reopening yesterday's paper is common, so counting raw
// opens would fire the prompt at someone who has read one PDF. Documents are
// identified by the same content fingerprint annotations are keyed to, and
// only the count survives — the list is dropped the moment it hits five.
//
// Everything is local. No network call is made; "Rate it" just opens a tab.

const KEY = 'pdfnt.rating.v1';
const THRESHOLD = 5; // distinct documents before the first ask
const MAX_ASKS = 3; // then stop, permanently

// Fallback for the published item; chrome.runtime.id is preferred so the
// link stays correct if the extension is ever re-listed.
const STORE_ID = 'hjkcjckbfhnmanmlepghgpgcnnnblofl';

let shownThisSession = false;

/** { state: 'pending' | 'done', asks: number, seen: string[] } */
function read() {
  try {
    const raw = localStorage.getItem(KEY);
    const v = raw ? JSON.parse(raw) : null;
    if (!v || typeof v !== 'object') throw new Error('reset');
    return {
      state: v.state === 'done' ? 'done' : 'pending',
      asks: Number(v.asks) || 0,
      seen: Array.isArray(v.seen) ? v.seen.filter((s) => typeof s === 'string') : [],
    };
  } catch {
    return { state: 'pending', asks: 0, seen: [] };
  }
}

function write(v) {
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    /* storage blocked (private window, quota) — just don't persist */
  }
}

/** Stop asking, for good. */
function settle() {
  write({ state: 'done', asks: MAX_ASKS, seen: [] });
  hide();
}

/** Dismissed without rating: clear the tally so the next ask needs 5 more. */
function snooze() {
  const v = read();
  const asks = v.asks + 1;
  if (asks >= MAX_ASKS) settle();
  else write({ state: 'pending', asks, seen: [] });
  hide();
}

function reviewUrl() {
  const id =
    (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id) ||
    STORE_ID;
  return `https://chromewebstore.google.com/detail/${id}/reviews`;
}

function openStore() {
  const url = reviewUrl();
  if (typeof chrome !== 'undefined' && chrome.tabs) {
    chrome.tabs.create({ url });
  } else {
    window.open(url, '_blank', 'noopener');
  }
  settle();
}

function el() {
  return document.getElementById('rating-prompt');
}

function hide() {
  const box = el();
  if (!box) return;
  box.classList.remove('in');
  setTimeout(() => {
    box.hidden = true;
  }, 220);
}

function show() {
  const box = el();
  if (!box) return;
  box.hidden = false;
  // Next frame, so the transition has a start state to animate from.
  requestAnimationFrame(() => box.classList.add('in'));
  shownThisSession = true;
}

/**
 * Call when a document finishes loading. Counts it, and shows the prompt once
 * the fifth distinct document has been opened.
 *
 * @param {string} fingerprint  PDF.js content fingerprint
 * @param {() => boolean} busy  true when something else owns the screen (the
 *                              first-run tour) — the ask waits for next time
 */
export function recordPdfOpened(fingerprint, busy) {
  if (shownThisSession || !fingerprint) return;
  const v = read();
  if (v.state === 'done') return;

  if (!v.seen.includes(fingerprint)) v.seen.push(fingerprint);
  if (v.seen.length < THRESHOLD) {
    write(v);
    return;
  }
  // Reached the threshold. Never interrupt the onboarding tour — leave the
  // tally at five so the very next document opened asks instead.
  write({ state: 'pending', asks: v.asks, seen: v.seen.slice(0, THRESHOLD) });
  if (busy && busy()) return;
  show();
}

export function initRating() {
  const box = el();
  if (!box) return;
  document.getElementById('rating-yes').addEventListener('click', openStore);
  document.getElementById('rating-later').addEventListener('click', snooze);
  document.getElementById('rating-close').addEventListener('click', snooze);
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') snooze();
  });
}

/** Test/debug hooks, surfaced on window.pdfNoteTaker. */
export const ratingDebug = {
  state: read,
  reset: () => {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
    shownThisSession = false;
  },
  show,
};
