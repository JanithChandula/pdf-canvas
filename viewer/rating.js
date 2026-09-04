// Asks for a Chrome Web Store rating once the extension has proved useful.
//
// The trigger is FIVE DISTINCT DOCUMENTS, not five loads: every Save reloads
// the baked file and reopening yesterday's paper is common, so counting raw
// opens would fire the prompt at someone who has read one PDF. Documents are
// identified by the same content fingerprint annotations are keyed to, and
// only the count survives — the list is dropped the moment it hits five.
//
// Everything is local. No network call is made; "Rate it" just opens a tab.

import { t } from './i18n.js';

const KEY = 'pdfnt.rating.v1';
const THRESHOLD = 5; // distinct documents before the first ask
const MAX_ASKS = 3; // then stop, permanently

// Fallback for the published item; chrome.runtime.id is preferred so the
// link stays correct if the extension is ever re-listed.
const STORE_ID = 'hjkcjckbfhnmanmlepghgpgcnnnblofl';
const STORE_SLUG = 'pdf-note-taker-annotator';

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
  // Slug + id + /reviews, and nothing else. Two parameters are deliberately
  // NOT carried over from the dashboard URL:
  //   hl=en-GB   would pin the store page to British English for everyone,
  //              including the 19 other languages this extension ships in.
  //   authuser=0 is an account *index*, meaningful only on the machine it was
  //              copied from; on a multi-account browser it can land someone
  //              in the wrong profile.
  // Omitting both lets Google use the visitor's own language and session.
  return `https://chromewebstore.google.com/detail/${STORE_SLUG}/${id}/reviews`;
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

const STAR_PATH =
  'M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5 6.1 20.6l1.2-6.5-4.8-4.6 6.6-.9z';

// Pre-filled at 4.5: a positive default that reads as a real score rather
// than a maxed-out slider. Becomes a whole number as soon as anyone clicks.
const DEFAULT_STARS = 4.5;
let stars = DEFAULT_STARS;
let onKey = null;

function el(id) {
  return document.getElementById(id);
}

/** Paint `value` stars; a .5 leaves the last one half-filled. */
function paintStars(value = stars) {
  const row = el('rate-stars');
  if (!row) return;
  const whole = Math.floor(value);
  [...row.children].forEach((b, i) => {
    b.classList.toggle('on', i < whole);
    b.classList.toggle('half', i === whole && value - whole >= 0.5);
    b.setAttribute('aria-checked', String(i + 1 === value));
  });
}

function buildStars() {
  const row = el('rate-stars');
  if (!row || row.children.length) return;
  for (let i = 1; i <= 5; i++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', t('rateStarN', [String(i)]));
    b.innerHTML =
      `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}"/></svg>`;
    b.addEventListener('click', () => {
      stars = i; // a click always lands on a whole star
      paintStars();
    });
    // Hover previews the score without committing it.
    b.addEventListener('pointerenter', () => paintStars(i));
    row.appendChild(b);
  }
  // Arrow fn, not a bare reference: the handler would pass the event in as
  // paintStars(value) and Math.floor(PointerEvent) is NaN.
  row.addEventListener('pointerleave', () => paintStars());
}

function hide() {
  const box = el('rate-modal');
  const back = el('rate-backdrop');
  if (!box) return;
  box.classList.remove('in');
  if (back) back.classList.remove('in');
  if (onKey) {
    document.removeEventListener('keydown', onKey, true);
    onKey = null;
  }
  setTimeout(() => {
    box.hidden = true;
    if (back) back.hidden = true;
  }, 240);
}

function show() {
  const box = el('rate-modal');
  const back = el('rate-backdrop');
  if (!box) return;
  buildStars();
  stars = DEFAULT_STARS;
  paintStars();
  box.hidden = false;
  if (back) back.hidden = false;
  requestAnimationFrame(() => {
    box.classList.add('in');
    if (back) back.classList.add('in');
    el('rate-submit')?.focus();
  });
  // Escape declines, like the "No, thanks" button.
  onKey = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      snooze();
    }
  };
  document.addEventListener('keydown', onKey, true);
  shownThisSession = true;
}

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
  const box = el('rate-modal');
  if (!box) return;
  el('rate-submit').addEventListener('click', openStore);
  // No visible decline button: Escape and the backdrop are the way out.
  el('rate-no')?.addEventListener('click', snooze);
  el('rate-backdrop')?.addEventListener('click', snooze);
}

/**
 * Ask after the first successful save, once the confetti has had its moment.
 *
 * This is the better of the two triggers — the user has just produced a file
 * they can keep — so it runs on a short delay rather than competing with the
 * celebration. recordPdfOpened() remains as a fallback for people who read
 * and annotate but never save.
 */
export function askAfterFirstSave(delayMs = 5000) {
  if (shownThisSession) return;
  if (read().state === 'done') return;
  setTimeout(() => {
    if (shownThisSession || read().state === 'done') return;
    show();
  }, delayMs);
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
