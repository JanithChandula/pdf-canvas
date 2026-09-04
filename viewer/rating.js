// Asks for a Chrome Web Store rating once the extension has proved useful.
//
// Three triggers, one state machine, so nobody is ever asked twice:
//
//   1. Three distinct DAYS of use (recordSession)  — the widest reach, and
//      the main one. Annotations draft-autosave, so Save is optional and
//      plenty of happy users never press it; days catch them anyway.
//      Distinct days, not sessions: three visits in an evening is one
//      evening, not a habit.
//   2. The first successful save (askAfterFirstSave) — the strongest moment,
//      but it only reaches people who actually export.
//   3. Five distinct DOCUMENTS (recordPdfOpened) — for heavy readers who
//      neither save nor come back on separate days. Distinct documents, not
//      loads: every Save reloads the baked file, so counting opens would
//      fire at someone who has read one PDF.
//
// Plus the toolbar star (openRatingManually), which is always available and
// spends none of the automatic budget.
//
// Everything is local. No network call is made; Submit just opens a tab —
// on whichever store this copy was installed from, detected at runtime so
// Chrome, Edge and Opera all ship from one branch and one zip.

import { t } from './i18n.js';

const KEY = 'pdfnt.rating.v1';
const THRESHOLD = 5; // distinct documents before the first ask
const DAY_THRESHOLD = 3; // distinct DAYS of use before the first ask
const DAY_DELAY = 45_000; // let the session settle before asking
const MAX_ASKS = 3; // then stop, permanently

// The Chrome Web Store id, used only when chrome.runtime is absent (the dev
// server). Inside any real install chrome.runtime.id returns the id issued by
// whichever store the user installed from, so this is never the Edge or Opera
// id and never needs to be.
const STORE_ID = 'hjkcjckbfhnmanmlepghgpgcnnnblofl';
const STORE_SLUG = 'pdf-note-taker-annotator';

let shownThisSession = false;
let openedManually = false; // set while a toolbar-initiated ask is open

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
      // Distinct calendar days the extension has been opened, and the last
      // one counted. Two numbers, not a list of dates — nothing to grow.
      days: Number(v.days) || 0,
      lastDay: typeof v.lastDay === 'string' ? v.lastDay : '',
    };
  } catch {
    return { state: 'pending', asks: 0, seen: [], days: 0, lastDay: '' };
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
  const v = read();
  write({ state: 'done', asks: MAX_ASKS, seen: [], days: v.days, lastDay: v.lastDay });
  hide();
}

/** Dismissed without rating: clear the tally so the next ask needs 5 more. */
function snooze() {
  // A prompt the user opened themselves must not spend the automatic-ask
  // budget — declining something you asked for isn't a rejection.
  if (openedManually) {
    hide();
    return;
  }
  const v = read();
  const asks = v.asks + 1;
  if (asks >= MAX_ASKS) settle();
  else write({ state: 'pending', asks, seen: [], days: v.days, lastDay: v.lastDay });
  hide();
}

/**
 * Which store this copy came from.
 *
 * Chrome, Edge and Opera are all Chromium and take the same MV3 package, so
 * one build ships to all three — but each store issues its own extension id
 * and hosts its own review page. Detecting at runtime keeps that a single
 * branch, a single zip and a single tag.
 *
 * Order matters: Edge and Opera both put "Chrome/" in their user-agent, so
 * the specific tokens have to be tested first.
 */
function storeFlavour() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/\bEdg[A-Z]?\//.test(ua)) return 'edge'; // Edg/ , EdgA/ , EdgiOS/
  if (/\bOPR\//.test(ua)) return 'opera';
  return 'chrome';
}

function reviewUrl() {
  // chrome.runtime.id is the id of THIS install, so it is already correct for
  // whichever store it came from. The constant is only the dev-server fallback.
  const id =
    (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id) ||
    STORE_ID;

  switch (storeFlavour()) {
    case 'edge':
      // Edge Add-ons has no separate reviews path; the detail page carries
      // the review form.
      return `https://microsoftedge.microsoft.com/addons/detail/${id}`;
    case 'opera':
      // Opera addresses extensions by slug, not by id.
      return `https://addons.opera.com/extensions/details/${STORE_SLUG}/`;
    default:
      // Slug + id + /reviews, and nothing else. Two parameters are
      // deliberately NOT carried over from the dashboard URL:
      //   hl=en-GB   would pin the page to British English for everyone,
      //              including the 19 other languages this extension ships in.
      //   authuser=0 is an account *index*, meaningful only on the machine it
      //              was copied from; on a multi-account browser it can land
      //              someone in the wrong profile.
      // Omitting both lets the store use the visitor's own language and session.
      return `https://chromewebstore.google.com/detail/${STORE_SLUG}/${id}/reviews`;
  }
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

function show(manual = false) {
  openedManually = manual;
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
  write({ ...v, asks: v.asks, seen: v.seen.slice(0, THRESHOLD) });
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


/** Local calendar day, as YYYY-MM-DD. */
function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Count this session's day and, on the third distinct day, ask.
 *
 * Days beat saves for reach: annotations draft-autosave, so Save is optional
 * and plenty of happy users never press it. Someone opening the extension on
 * three separate days has shown a habit. Distinct DAYS, not sessions — three
 * visits in one evening is one evening, not a habit.
 */
export function recordSession(busy, delayMs = DAY_DELAY) {
  const v = read();
  const day = today();
  if (v.lastDay === day) return; // already counted today
  const days = v.days + 1;
  write({ ...v, days, lastDay: day });
  if (v.state === 'done' || shownThisSession) return;
  if (days < DAY_THRESHOLD) return;
  // Never on load: let the session settle so the ask lands on someone who is
  // actually using the thing, not someone who just opened a tab.
  setTimeout(() => {
    if (shownThisSession || read().state === 'done') return;
    if (busy && busy()) return;
    show();
  }, delayMs);
}

/**
 * Opened from the toolbar star. Always shows — someone who clicks this wants
 * to say something, whatever the automatic state says — and dismissing it
 * costs none of the automatic-ask budget.
 */
export function openRatingManually() {
  show(true);
}

/** Test/debug hooks, surfaced on window.pdfNoteTaker. */
export const ratingDebug = {
  state: read,
  storeFlavour,
  reviewUrl,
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
