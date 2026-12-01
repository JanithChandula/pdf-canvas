import { whatsNewBusy } from './whats-new.js';
import { t } from './i18n.js';

// All automatic triggers share this state and lock across editor tabs.
const KEY = 'pdfnt.rating.v1';
const THEME_REVIEW_KEY = 'sidepdf.themeReview.v1';
const THRESHOLD = 5; // distinct documents before the first ask
const DAY_THRESHOLD = 3; // distinct DAYS of use before the first ask
const DAY_DELAY = 45_000; // let the session settle before asking
const IDLE_MS = 2_000;

// The Chrome Web Store id, used only when chrome.runtime is absent (the dev
// server). Inside any real install chrome.runtime.id returns the id issued by
// whichever store the user installed from, so this is never the Edge or Opera
// id and never needs to be.
const STORE_ID = 'hjkcjckbfhnmanmlepghgpgcnnnblofl';
const STORE_SLUG = 'pdf-note-taker-annotator';

let shownThisSession = false;
let lastInteractionAt = -Infinity;
const activePointers = new Set();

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
    return true;
  } catch {
    return false;
  }
}

function readThemeEngagement() {
  try {
    const state = JSON.parse(localStorage.getItem(THEME_REVIEW_KEY) || 'null');
    return {seen: Array.isArray(state?.seen) ? state.seen : [], asked: state?.asked === true};
  } catch {
    return null;
  }
}

function ratingPending(state = read()) {
  // Older builds counted dismissals and recorded the theme prompt separately.
  return !shownThisSession && state.state === 'pending' && state.asks === 0 && readThemeEngagement()?.asked !== true;
}

function withRatingLock(action) {
  const locks = globalThis.navigator?.locks;
  return locks?.request(KEY, () => action()).catch(() => {});
}

export function editorBusy() {
  const active = document.activeElement;
  return document.visibilityState !== 'visible' || !document.hasFocus() || whatsNewBusy() ||
    activePointers.size > 0 || Date.now() - lastInteractionAt < IDLE_MS ||
    document.querySelector('dialog[open], .tour-card, #export-overlay:not([hidden])') ||
    active?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active?.tagName || '');
}

// Called with the lock held. Persist before showing so closing a tab cannot
// lose the decision, and suppress the prompt when storage cannot save it.
function showAutomatically(busy) {
  const state = read();
  if (!ratingPending(state) || editorBusy() || busy?.() || !el('rate-modal')?.hidden) return;
  if (write({...state, state: 'done', asks: 1, seen: []})) show();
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
  withRatingLock(() => write({...read(), state: 'done', seen: []}));
  hide();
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
  if (!box?.hidden) return;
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
  // Escape dismisses, like the close button and backdrop.
  onKey = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      hide();
    }
  };
  document.addEventListener('keydown', onKey, true);
  shownThisSession = true;
}

export function recordPdfOpened(fingerprint, busy) {
  if (shownThisSession || !fingerprint) return;
  return withRatingLock(() => {
    const state = read();
    if (!ratingPending(state)) return;
    if (state.seen.length < THRESHOLD && !state.seen.includes(fingerprint)) {
      state.seen.push(fingerprint);
      write(state);
    }
    if (state.seen.length >= THRESHOLD) showAutomatically(busy);
  });
}

export function initRating() {
  const box = el('rate-modal');
  if (!box) return;
  el('rate-submit').addEventListener('click', openStore);
  el('rate-close')?.addEventListener('click', hide);
  el('rate-backdrop')?.addEventListener('click', hide);

  const noteInteraction = () => { lastInteractionAt = Date.now(); };
  for (const action of ['keydown', 'wheel']) {
    document.addEventListener(action, noteInteraction, {capture:true, passive:true});
  }
  document.addEventListener('pointerdown', event => {
    activePointers.add(event.pointerId);
    noteInteraction();
  }, {capture:true, passive:true});
  for (const action of ['pointerup', 'pointercancel']) {
    document.addEventListener(action, event => {
      activePointers.delete(event.pointerId);
      noteInteraction();
    }, {capture:true, passive:true});
  }
  window.addEventListener('blur', () => activePointers.clear());
}

/** Give the Save celebration time to finish before asking. */
export function askAfterFirstSave(delayMs = 5000) {
  if (!ratingPending()) return;
  setTimeout(() => withRatingLock(showAutomatically), delayMs);
}


/** Local calendar day, as YYYY-MM-DD. */
function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Count distinct days for people who use the editor without exporting. */
export function recordSession(busy, delayMs = DAY_DELAY) {
  return withRatingLock(() => {
    const state = read();
    const day = today();
    if (!ratingPending(state) || state.lastDay === day) return;
    const days = state.days + 1;
    if (write({...state, days, lastDay: day}) && days >= DAY_THRESHOLD) {
      setTimeout(() => withRatingLock(() => showAutomatically(busy)), delayMs);
    }
  });
}

/** The toolbar star is available regardless of the automatic prompt state. */
export function openRatingManually() {
  show();
}

/** Test/debug hooks, surfaced on window.pdfNoteTaker. */
export const ratingDebug = {
  state: read,
  storeFlavour,
  reviewUrl,
  reset: () => {
    try {
      localStorage.removeItem(KEY);
      localStorage.removeItem(THEME_REVIEW_KEY);
    } catch {
      /* ignore */
    }
    shownThisSession = false;
  },
  show,
};

// Ask after three applied themes and 90 idle, visible seconds.
let themeReviewTimer;
export function recordThemeApplied(theme) {
  clearTimeout(themeReviewTimer);
  const engagement = readThemeEngagement();
  if (!engagement || !ratingPending()) return;
  const seen = [...new Set([...engagement.seen,theme.themeId])].filter(v=>typeof v==='string').slice(-16);
  try {
    localStorage.setItem(THEME_REVIEW_KEY,JSON.stringify({seen}));
  }catch{return;}
  if(seen.length<3)return;
  let dwell=0;
  const tick=()=>{
    if(!ratingPending())return;
    if(!editorBusy())dwell+=5000;
    if(dwell<90000){themeReviewTimer=setTimeout(tick,5000);return;}
    withRatingLock(showAutomatically);
  };
  themeReviewTimer=setTimeout(tick,5000);
}
