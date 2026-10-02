// Search the PDF's own text and the user's typed notes.
//
// Ctrl/Cmd+F or the toolbar button opens a find bar: "3 of 27", Enter / Shift+
// Enter to step, Esc to close. Matching is case- and accent-insensitive
// (text-match.js).
//
// Text: pages are virtualized, so the browser's own find only sees the few
// pages that happen to be rendered. Instead each page's text is read once
// with page.getTextContent() and kept for the life of the document, so only
// the first search of a long book waits on it — and that pass starts at the
// page being read and wraps, so the nearest result arrives first.
//
// Highlights are boxes measured from the text layer. pdf.js builds that layer
// from the same getTextContent() call (default options, see renderTextLayer
// in viewer.js), so span i IS item i; a DOM Range over that span gives the
// exact glyph rectangles, rotation and scaleX included. If a layer ever does
// not line up, its boxes are skipped rather than drawn in the wrong place.
//
// Notes are searched live from the document record, so a note typed after
// the search started is found by the next one.

import { t } from './i18n.js';
import { fold, foldQuery, findAll } from './text-match.js';
import { pdfToCss } from './coords.js';

const $ = (id) => document.getElementById(id);

// Faint boxes for every match on a page, capped: a one-letter search on a
// dense page would otherwise build thousands of elements for no benefit.
const MAX_BOXES_PER_PAGE = 400;
const DEBOUNCE_MS = 220;

let app = null;
let viewerContainer = null;

// pageNumber -> { items: [{ str, transform, height }], starts, text, folded }
let index = { pdf: null, pages: new Map() };

let state = {
  query: '',
  needle: '',
  results: [], // document order; see compare()
  byKey: new Map(), // page key -> results on that page
  current: null, // the result object, not an index: results can shift
  token: 0, // bumped by every run; a stale run stops at its next await
  done: true,
  scanned: 0,
  total: 0,
};

export function initSearch(hooks) {
  ({ app, viewerContainer } = hooks);
  const input = $('find-input');
  let timer = 0;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => run(input.value), DEBOUNCE_MS);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      // A query typed faster than the debounce: search it now, don't step.
      if (foldQuery(input.value) !== state.needle) {
        clearTimeout(timer);
        run(input.value);
      } else {
        step(e.shiftKey ? -1 : 1);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeSearch();
    }
  });
  $('find-next').addEventListener('click', () => step(1));
  $('find-prev').addEventListener('click', () => step(-1));
  $('find-close').addEventListener('click', closeSearch);
  $('btn-search').addEventListener('click', () =>
    isOpen() ? closeSearch() : openSearch()
  );
}

const isOpen = () => !$('find-bar').hidden;

export function openSearch() {
  const bar = $('find-bar');
  const input = $('find-input');
  const wasOpen = isOpen();
  bar.hidden = false;
  $('btn-search').setAttribute('aria-pressed', 'true');
  $('btn-search').classList.add('active');
  input.focus();
  input.select();
  // Reopening with a query still in the box: show its results again.
  if (!wasOpen && input.value.trim()) run(input.value);
}

export function closeSearch() {
  $('find-bar').hidden = true;
  $('btn-search').setAttribute('aria-pressed', 'false');
  $('btn-search').classList.remove('active');
  state.token++; // stop any scan in progress
  clearResults();
  paintRendered();
  updateStatus();
}

/** A new document replaced the old one: its text index is useless now. */
export function searchDocumentOpened() {
  index = { pdf: app.pdf, pages: new Map() };
  state.token++;
  clearResults();
  updateStatus();
  if (isOpen() && $('find-input').value.trim()) run($('find-input').value);
}

function clearResults() {
  state.results = [];
  state.byKey = new Map();
  state.current = null;
  state.needle = '';
  state.done = true;
}

// ---------------------------------------------------------------- index

async function pageText(page) {
  const hit = index.pages.get(page.pageNumber);
  if (hit) return hit;
  const tc = await page.getTextContent();
  const items = [];
  const starts = [];
  let text = '';
  for (const it of tc.items) {
    if (it.str === undefined) continue; // marked content (not requested)
    starts.push(text.length);
    items.push({ str: it.str, transform: it.transform, height: it.height });
    text += it.str;
    // pdf.js puts real spaces between words as their own items; a line end
    // is only a flag, so make it a space or "end of line" + "next" would
    // run together into one word.
    if (it.hasEOL) text += '\n';
  }
  const f = fold(text);
  const rec = { items, starts, text, folded: { norm: f.norm, map: Int32Array.from(f.map) } };
  if (index.pdf === app.pdf) index.pages.set(page.pageNumber, rec);
  return rec;
}

/** Index of the last item starting at or before `pos`. */
function itemAt(starts, pos) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// ---------------------------------------------------------------- run

function noteText(note) {
  if (typeof note.text === 'string') return note.text;
  return (note.runs || []).map((r) => r.t).join('');
}

function findNote(key, id) {
  const pd = app.doc && app.doc.pages[key];
  return pd && (pd.notes || []).find((n) => n.id === id);
}

async function run(query) {
  const token = ++state.token;
  clearResults();
  state.query = query;
  state.needle = foldQuery(query);
  state.done = false;
  const pdf = app.pdf;
  const pages = app.pages.slice();
  const viewIndex = new Map(pages.map((pv, i) => [pv.key, i]));
  const startAt = Math.max(0, Math.min(pages.length - 1, (app.currentPageNum || 1) - 1));
  state.scanned = 0;
  state.total = pages.length;
  paintRendered();
  updateStatus();
  if (!state.needle || !pdf) {
    state.done = true;
    updateStatus();
    return;
  }

  const insert = (r) => {
    r.view = viewIndex.get(r.key);
    // Binary insert: pages arrive out of order (the scan wraps).
    let lo = 0;
    let hi = state.results.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (compare(state.results[mid], r) < 0) lo = mid + 1;
      else hi = mid;
    }
    state.results.splice(lo, 0, r);
    if (!state.byKey.has(r.key)) state.byKey.set(r.key, []);
    state.byKey.get(r.key).push(r);
  };

  // Notes first: they are already in memory.
  for (const pv of pages) {
    const pd = app.doc && app.doc.pages[pv.key];
    for (const note of (pd && pd.notes) || []) {
      const hits = findAll(fold(noteText(note)), state.needle);
      hits.forEach((_, occ) => insert({ key: pv.key, kind: 'note', noteId: note.id, occ, y: note.y }));
    }
  }

  // Then the PDF's text, from the page being read, wrapping to the start.
  let lastPaint = 0;
  for (let n = 0; n < pages.length; n++) {
    const pv = pages[(startAt + n) % pages.length];
    if (pv.page) {
      let rec;
      try {
        rec = await pageText(pv.page);
      } catch {
        rec = null; // a page pdf.js cannot read text from: nothing to find
      }
      if (token !== state.token || app.pdf !== pdf) return;
      if (rec) {
        for (const [start, end] of findAll(rec.folded, state.needle)) {
          insert({ key: pv.key, kind: 'text', pageNumber: pv.page.pageNumber, start, end });
        }
      }
    }
    state.scanned = n + 1;
    if (!state.current) pickFirst(startAt);
    const now = performance.now();
    if (now - lastPaint > 120) {
      lastPaint = now;
      paintRendered();
      updateStatus();
    }
  }
  state.done = true;
  if (!state.current && state.results.length) setCurrent(state.results[0]);
  paintRendered();
  updateStatus();
}

// Document order: page, then the PDF's text in reading order, then notes top
// to bottom.
function compare(a, b) {
  if (a.view !== b.view) return a.view - b.view;
  if (a.kind !== b.kind) return a.kind === 'text' ? -1 : 1;
  if (a.kind === 'text') return a.start - b.start;
  return b.y - a.y || a.occ - b.occ; // PDF y grows upwards
}

/**
 * Jump to the first result at or after the page being read — but only from
 * pages whose text has been scanned. Notes are all known up front, so a note
 * three pages on must not win while those pages' text, which sorts before
 * it, is still unread.
 */
function pickFirst(startAt) {
  const r = state.results.find((x) => x.view >= startAt);
  if (r && r.view < startAt + state.scanned) setCurrent(r);
}

// ---------------------------------------------------------------- navigate

function step(dir) {
  const n = state.results.length;
  if (!n) return;
  const i = state.current ? state.results.indexOf(state.current) : -1;
  setCurrent(state.results[(i + dir + n) % n]);
}

function setCurrent(r) {
  state.current = r;
  reveal(r);
  paintRendered();
  updateStatus();
}

/** Scroll the result into view — before its page renders, from PDF geometry. */
function reveal(r) {
  const pv = app.pages.find((v) => v.key === r.key);
  if (!pv || !pv.viewport) return;
  let x = 0;
  let y = 0;
  if (r.kind === 'text') {
    const rec = index.pages.get(r.pageNumber);
    if (!rec) return;
    const it = rec.items[itemAt(rec.starts, r.start)];
    const [, , c, d, e, f] = it.transform;
    const h = it.height || Math.hypot(c, d);
    const [x1, y1] = pdfToCss(pv.viewport, e, f);
    const [x2, y2] = pdfToCss(pv.viewport, e, f + h);
    x = Math.min(x1, x2);
    y = Math.min(y1, y2);
  } else {
    const note = findNote(r.key, r.noteId);
    if (!note) return;
    [x, y] = pdfToCss(pv.viewport, note.x, note.y);
  }
  const vc = viewerContainer;
  const top = pv.container.offsetTop + y;
  if (top < vc.scrollTop + 48 || top > vc.scrollTop + vc.clientHeight - 96) {
    vc.scrollTop = Math.max(0, top - vc.clientHeight / 3);
  }
  const left = pv.container.offsetLeft + x;
  if (left < vc.scrollLeft + 16 || left > vc.scrollLeft + vc.clientWidth - 96) {
    vc.scrollLeft = Math.max(0, left - vc.clientWidth / 3);
  }
}

// ---------------------------------------------------------------- paint

function paintRendered() {
  for (const pv of app.pages) if (pv.rendered) paintSearch(pv);
}

/**
 * Draw this page's highlights. viewer.js calls it whenever the page's text
 * layer has just been (re)built — first render, zoom, scrolling back.
 */
export function paintSearch(pv) {
  const layer = pv.searchLayer;
  if (!layer) return;
  layer.textContent = '';
  for (const el of pv.noteLayer.querySelectorAll('.search-current')) {
    el.classList.remove('search-current');
  }
  const hits = state.needle ? state.byKey.get(pv.key) : null;
  if (!hits || !hits.length || !pv.rendered) return;

  const base = pv.container.getBoundingClientRect();
  let boxes = 0;
  for (const r of hits) {
    const cur = r === state.current;
    if (!cur && boxes >= MAX_BOXES_PER_PAGE) continue;
    const rects = r.kind === 'text' ? textRects(pv, r) : noteRects(pv, r, cur);
    for (const rc of rects) {
      if (!rc.width || !rc.height) continue;
      const d = document.createElement('div');
      d.className = cur ? 'search-hit current' : 'search-hit';
      d.style.left = rc.left - base.left + 'px';
      d.style.top = rc.top - base.top + 'px';
      d.style.width = rc.width + 'px';
      d.style.height = rc.height + 'px';
      layer.append(d);
      boxes++;
    }
  }
}

function textRects(pv, r) {
  const rec = index.pages.get(r.pageNumber);
  const divs = pv.textLayer && pv.textLayer.textDivs;
  if (!rec || !divs || divs.length !== rec.items.length) return [];
  const out = [];
  const range = document.createRange();
  for (let i = itemAt(rec.starts, r.start); i < rec.items.length; i++) {
    const s0 = rec.starts[i];
    if (s0 >= r.end) break;
    const len = rec.items[i].str.length;
    const a = Math.max(r.start, s0) - s0;
    const b = Math.min(r.end, s0 + len) - s0;
    if (b <= a) continue; // only the line-break we added lies in range
    const node = divs[i].firstChild;
    if (!node || node.nodeType !== Node.TEXT_NODE || node.data !== rec.items[i].str) continue;
    range.setStart(node, a);
    range.setEnd(node, b);
    out.push(...range.getClientRects());
  }
  return out;
}

function noteRects(pv, r, cur) {
  const box = pv.noteLayer.querySelector(`[data-note-id="${CSS.escape(r.noteId)}"]`);
  const el = box && box.querySelector('.note-text');
  if (!el) return [];
  if (cur) box.classList.add('search-current');
  // Rebuild the note's plain text from its DOM (a <br> is the stored "\n")
  // and find the same occurrence there, so the box sits on the words as
  // they are laid out now.
  const nodes = [];
  let text = '';
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === Node.TEXT_NODE) {
        nodes.push([c, text.length]);
        text += c.data;
      } else if (c.nodeName === 'BR') text += '\n';
      else walk(c);
    }
  };
  walk(el);
  const hit = findAll(fold(text), state.needle)[r.occ];
  if (!hit) return [];
  const [a, b] = hit;
  const out = [];
  const range = document.createRange();
  for (const [node, s0] of nodes) {
    const s1 = s0 + node.data.length;
    if (s1 <= a || s0 >= b) continue;
    range.setStart(node, Math.max(a, s0) - s0);
    range.setEnd(node, Math.min(b, s1) - s0);
    out.push(...range.getClientRects());
  }
  return out;
}

// ---------------------------------------------------------------- status

function updateStatus() {
  const status = $('find-status');
  const n = state.results.length;
  const i = state.current ? state.results.indexOf(state.current) : -1;
  let text = '';
  if (state.needle) {
    if (n) {
      text = t('searchCount', [String(i + 1), String(n)]);
    } else if (!state.done) {
      const pct = state.total ? Math.floor((state.scanned / state.total) * 100) : 0;
      text = t('searchBusy', [String(pct)]);
    } else {
      text = t('searchNone');
    }
  }
  status.textContent = text;
  status.classList.toggle('none', !!state.needle && state.done && !n);
  // "More may be coming": a count shown mid-scan is still growing.
  status.classList.toggle('busy', !state.done && n > 0);
  $('find-note-chip').hidden = !(state.current && state.current.kind === 'note');
  $('find-prev').disabled = n < 2;
  $('find-next').disabled = n < 2;
}
