import { whatsNewBusy } from './whats-new.js';

// All automatic triggers share this state and lock across editor tabs.
const KEY = 'pdfnt.rating.v1';
const THEME_REVIEW_KEY = 'sidepdf.themeReview.v1';
const THRESHOLD = 5; // distinct documents before the first ask
const DAY_THRESHOLD = 3; // distinct DAYS of use before the first ask
const DAY_DELAY = 45_000; // let the session settle before asking
const IDLE_MS = 2_000;
const RESULT_DELAY_MS = 10_000;
const RESULT_RETRY_MS = 1_000;

// The Chrome Web Store id, used only when chrome.runtime is absent (the dev
// server). Inside any real install chrome.runtime.id returns the id issued by
// whichever store the user installed from, so this is never the Edge or Opera
// id and never needs to be.
const STORE_ID = 'hjkcjckbfhnmanmlepghgpgcnnnblofl';
const STORE_SLUG = 'pdf-note-taker-annotator';

let shownThisSession = false;
let lastInteractionAt = -Infinity;
let resultTimer;
const activePointers = new Set();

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
      ...(Number.isFinite(v.resultReviewAt) && v.resultReviewAt > 0 && {resultReviewAt: v.resultReviewAt}),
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

export function editorBusy(allowedDialog) {
  const active = document.activeElement;
  if (document.visibilityState !== 'visible' || !document.hasFocus() || whatsNewBusy() ||
    activePointers.size > 0 || Date.now() - lastInteractionAt < IDLE_MS ||
    document.querySelector('.tour-card, #export-overlay:not([hidden])') ||
    active?.isContentEditable || (!allowedDialog && /^(INPUT|TEXTAREA|SELECT)$/.test(active?.tagName || ''))) return true;
  if (!allowedDialog) return !!document.querySelector('dialog[open]');
  return [...document.querySelectorAll('dialog[open]')].some(dialog => dialog !== allowedDialog);
}

// Called with the lock held. Persist before showing so closing a tab cannot
// lose the decision, and suppress the prompt when storage cannot save it.
function markAndShow(state) {
  const next = {...state, state: 'done', asks: 1, seen: []};
  delete next.resultReviewAt;
  if (write(next)) show();
}

function showAutomatically(busy) {
  const state = read();
  if (!ratingPending(state) || state.resultReviewAt || editorBusy() || busy?.()) return;
  markAndShow(state);
}

function scheduleResultReview(minWait = 0) {
  clearTimeout(resultTimer);
  const state = read();
  if (!state.resultReviewAt || !ratingPending(state) || document.visibilityState !== 'visible' || !document.hasFocus()) return;
  resultTimer = setTimeout(() => withRatingLock(checkResultReview), Math.max(minWait, state.resultReviewAt - Date.now()));
}

function checkResultReview() {
  const state = read();
  if (!state.resultReviewAt || !ratingPending(state)) return;
  const toolsDialog = document.querySelector('dialog.pdf-tools[open][data-result-review-ready]:not(:has(form[aria-busy="true"]))');
  if (state.resultReviewAt > Date.now() || editorBusy(toolsDialog)) {
    scheduleResultReview(RESULT_RETRY_MS);
    return;
  }
  markAndShow(state);
}

/** Queue the first result from an explicit Save, Merge, or Split action. */
export function recordSuccessfulPdfResult(dialog) {
  if (!ratingPending()) return;
  return withRatingLock(() => {
    const state = read();
    if (!ratingPending(state)) return;
    if (!state.resultReviewAt && !write({...state, resultReviewAt: Date.now() + RESULT_DELAY_MS})) return;
    if (dialog?.open) dialog.dataset.resultReviewReady = 'true';
    scheduleResultReview();
  });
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

function el(id) {
  return document.getElementById(id);
}

function hide() {
  el('rate-modal')?.close();
}

function show() {
  const box = el('rate-modal');
  if (!box || box.open) return;
  box.showModal();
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
  box.addEventListener('keydown', event => event.stopPropagation());
  box.addEventListener('click', event => {
    if (event.target !== box) return;
    const {left, right, top, bottom} = box.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) hide();
  });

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
  const resume = () => scheduleResultReview();
  window.addEventListener('focus', resume);
  window.addEventListener('storage', event => { if (event.key === KEY) resume(); });
  document.addEventListener('visibilitychange', resume);
  resume();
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
    clearTimeout(resultTimer);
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
