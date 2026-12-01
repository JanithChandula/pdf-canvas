// Bookmarks panel: the PDF's own outline, exactly as every other reader shows
// it, plus the user's page bookmarks.
//
// User bookmarks live in the document record beside the annotations, keyed by
// the page's STABLE key (pv.key), so inserting a blank page never moves one to
// a different page. Save writes them into the PDF's real outline
// (export-worker.js), so they work in Acrobat, Preview or Chrome's viewer too.
//
// Unlike annotations, they stay editable after saving. Save also records which
// outline entries are ours; reopening the saved file reclaims them as "Your
// bookmarks" (matchOwn), and the next Save replaces them rather than adding a
// second copy.

import { t } from './i18n.js';
import { pdfToCss } from './coords.js';
import { fold, foldQuery, markMatches } from './text-match.js';

const OPEN_KEY = 'pdfnt.bookmarks.open';

let app = null;
let goToPage = null;
// The outline of app.pdf. Held with the document it came from, so a render
// that races a newly opened file can never show the previous file's outline.
let outline = { pdf: null, items: [] };
// The panel's search box, folded (text-match.js). '' = show everything.
let needle = '';
const shown = { user: 0, outline: 0 };

const $ = (id) => document.getElementById(id);

const ICON = {
  ribbon:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 3.5h11v17L12 16.5l-5.5 4z"/></svg>',
  rename:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>',
  remove:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  chevron:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
};

/** Wire the panel. `hooks.goToPage(num, withinPx)` scrolls the viewer. */
export function initBookmarks(hooks) {
  ({ app, goToPage } = hooks);
  $('btn-bookmarks').addEventListener('click', () => setPanelOpen(!isPanelOpen()));
  $('bm-close').addEventListener('click', () => setPanelOpen(false));
  $('bm-add').addEventListener('click', () => {
    const pv = app.pages[app.currentPageNum - 1];
    if (pv) addBookmark(pv, { rename: true });
  });

  let open = false;
  try {
    open = localStorage.getItem(OPEN_KEY) === '1';
  } catch {
    /* storage blocked: start closed */
  }
  setPanelOpen(open, { persist: false });
  $('bm-add').disabled = true; // until a document is open

  const search = $('bm-search');
  search.addEventListener('input', () => {
    needle = foldQuery(search.value);
    renderUserList();
    renderOutline();
  });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && search.value) {
      e.preventDefault();
      clearSearch();
    }
  });
}

function clearSearch() {
  $('bm-search').value = '';
  needle = '';
  renderUserList();
  renderOutline();
}

/** While searching, show only sections with matches — or say there are none. */
function updateSearchEmpty() {
  const searching = !!needle;
  $('bm-user-section').hidden = searching && !shown.user;
  $('bm-outline-section').hidden = searching && !shown.outline;
  $('bm-search-empty').hidden = !searching || shown.user + shown.outline > 0;
}

// ---------------------------------------------------------------- panel

function isPanelOpen() {
  return !$('bookmarks-panel').hidden;
}

function setPanelOpen(open, { persist = true } = {}) {
  $('bookmarks-panel').hidden = !open;
  const btn = $('btn-bookmarks');
  btn.setAttribute('aria-pressed', String(open));
  btn.classList.toggle('active', open);
  if (!persist) return;
  try {
    localStorage.setItem(OPEN_KEY, open ? '1' : '0');
  } catch {
    /* a convenience only */
  }
}

// ---------------------------------------------------------------- model

function list() {
  if (!app.doc) return [];
  app.doc.bookmarks ??= [];
  return app.doc.bookmarks;
}

export function isBookmarked(key) {
  return list().some((b) => b.key === key);
}

function pageOf(key) {
  return app.pages.find((v) => v.key === key) || null;
}

/** An untitled bookmark is named after the page it is on NOW, not the page
 *  it was on when created — inserting a page before it renumbers it. */
function titleOf(b, pageNum) {
  return b.title || t('bookmarkPageTitle', [String(pageNum)]);
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// One bookmark per page: bookmarking an already-bookmarked page shows the
// existing one rather than stacking duplicates on it.
function addBookmark(pv, { rename = false } = {}) {
  if (needle) clearSearch(); // the row we are about to show may not match
  const existing = list().find((b) => b.key === pv.key);
  if (existing) {
    setPanelOpen(true);
    flash(existing.id);
    return;
  }
  const b = { id: newId(), key: pv.key, title: '' };
  list().push(b);
  app.pushUndo({ type: 'bookmark-add', id: b.id });
  changed(pv.key);
  if (rename) {
    setPanelOpen(true);
    startRename(b.id);
  }
}

function removeBookmark(b) {
  const arr = list();
  const i = arr.indexOf(b);
  if (i < 0) return;
  arr.splice(i, 1);
  app.pushUndo({ type: 'bookmark-remove', bookmark: b, index: i });
  changed(b.key);
}

function renameBookmark(b, raw) {
  const title = raw.trim();
  if (title === (b.title || '')) return;
  app.pushUndo({ type: 'bookmark-rename', id: b.id, title: b.title || '' });
  b.title = title;
  changed(b.key);
}

/** Undo for the three bookmark ops; false for any op that is not ours. */
export function undoBookmarkOp(op) {
  const arr = list();
  switch (op.type) {
    case 'bookmark-add': {
      const i = arr.findIndex((b) => b.id === op.id);
      if (i >= 0) changed(arr.splice(i, 1)[0].key);
      return true;
    }
    case 'bookmark-remove':
      arr.splice(Math.min(op.index, arr.length), 0, op.bookmark);
      changed(op.bookmark.key);
      return true;
    case 'bookmark-rename': {
      const b = arr.find((x) => x.id === op.id);
      if (b) {
        b.title = op.title;
        changed(b.key);
      }
      return true;
    }
    default:
      return false;
  }
}

function changed(key) {
  const pv = pageOf(key);
  if (pv) syncRibbon(pv);
  renderUserList();
  app.scheduleSave();
}

/**
 * What Save writes into the outline, in final page order. A bookmark whose
 * page is gone — a blank the user deleted — is skipped but kept in the record,
 * so undoing that delete brings the bookmark back along with the page.
 */
export function bookmarksPayload(finalIndex) {
  return list()
    .map((b) => ({ b, index: finalIndex.get(b.key) }))
    .filter((r) => r.index !== undefined)
    .sort((a, z) => a.index - z.index)
    // `auto`: unnamed. Written as "Page N" so other readers show something,
    // and reclaimed as unnamed so it keeps renumbering here.
    .map(({ b, index }) => ({ index, title: titleOf(b, index + 1), auto: !b.title }));
}

// ---------------------------------------------------------------- page ribbon

/** The per-page toggle, bottom-right, mirroring the page number bottom-left. */
export function makeRibbon(pv) {
  const btn = document.createElement('button');
  btn.className = 'page-bookmark';
  btn.innerHTML = ICON.ribbon;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const b = list().find((x) => x.key === pv.key);
    if (b) removeBookmark(b);
    else addBookmark(pv);
  });
  pv.bookmarkBtn = btn;
  syncRibbon(pv);
  return btn;
}

function syncRibbon(pv) {
  const btn = pv.bookmarkBtn;
  if (!btn) return;
  const on = isBookmarked(pv.key);
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-pressed', String(on));
  const label = t(on ? 'removeBookmark' : 'bookmarkThisPage');
  btn.title = label;
  btn.setAttribute('aria-label', label);
}

// ---------------------------------------------------------------- lists

/** Re-render after anything that renumbers pages (insert, delete, open). */
export function refreshBookmarks() {
  renderUserList();
}

function renderUserList() {
  const ul = $('bm-user');
  ul.textContent = '';
  const all = list()
    .map((b) => ({ b, pv: pageOf(b.key) }))
    .filter((r) => r.pv)
    .sort((a, z) => a.pv.num - z.pv.num);
  // Match what the reader sees: an unnamed bookmark is "Page 12" here, so
  // "page 12" should find it.
  const rows = needle
    ? all.filter(({ b, pv }) => fold(titleOf(b, pv.num)).norm.includes(needle))
    : all;
  $('bm-user-empty').hidden = all.length > 0 || !!needle;
  for (const { b, pv } of rows) ul.append(userRow(b, pv));
  shown.user = rows.length;
  updateSearchEmpty();
}

function iconButton(cls, icon, label) {
  const btn = document.createElement('button');
  btn.className = `bm-icon ${cls}`;
  btn.innerHTML = icon;
  btn.title = label;
  btn.setAttribute('aria-label', label);
  return btn;
}

function userRow(b, pv) {
  const li = document.createElement('li');
  li.className = 'bm-item';
  li.dataset.id = b.id;

  const go = document.createElement('button');
  go.className = 'bm-go';
  const title = document.createElement('span');
  title.className = 'bm-title';
  markMatches(title, titleOf(b, pv.num), needle);
  if (!b.title) title.classList.add('untitled');
  const page = document.createElement('span');
  page.className = 'bm-page';
  page.textContent = t('bookmarkPageLabel', [String(pv.num)]);
  go.append(title, page);
  go.title = title.textContent; // the full name, when the row truncates it
  go.addEventListener('click', () => goToPage(pv.num));
  go.addEventListener('dblclick', () => startRename(b.id));

  const rename = iconButton('bm-rename', ICON.rename, t('renameBookmark'));
  rename.addEventListener('click', () => startRename(b.id));
  const del = iconButton('bm-delete', ICON.remove, t('removeBookmark'));
  del.addEventListener('click', () => removeBookmark(b));

  li.append(go, rename, del);
  return li;
}

function startRename(id) {
  const li = $('bm-user').querySelector(`[data-id="${CSS.escape(id)}"]`);
  const b = list().find((x) => x.id === id);
  const pv = b && pageOf(b.key);
  if (!li || !pv) return;

  const input = document.createElement('input');
  input.className = 'bm-input';
  input.type = 'text';
  input.value = b.title || '';
  input.placeholder = t('bookmarkPageTitle', [String(pv.num)]);
  input.setAttribute('aria-label', t('renameBookmark'));
  li.classList.add('editing');
  li.querySelector('.bm-go').replaceWith(input);

  let done = false;
  const finish = (commit) => {
    if (done) return;
    done = true;
    if (commit) renameBookmark(b, input.value);
    renderUserList(); // restores the row, with the new title if any
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation(); // keep tool shortcuts and Ctrl+Z out of the field
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  input.focus();
  input.select();
}

function flash(id) {
  const li = $('bm-user').querySelector(`[data-id="${CSS.escape(id)}"]`);
  if (!li) return;
  li.scrollIntoView({ block: 'nearest' });
  li.classList.remove('flash');
  void li.offsetWidth; // restart the animation if it is already running
  li.classList.add('flash');
}

// ---------------------------------------------------------------- outline

/** Load the open document's own outline. Call once per opened document. */
export async function loadOutline() {
  const pdf = app.pdf;
  $('bm-add').disabled = !pdf;
  outline = { pdf, items: [] };
  renderOutline();
  let items = [];
  let own = null;
  try {
    items = (await pdf.getOutline()) || [];
  } catch {
    /* a damaged outline: show none rather than fail the open */
  }
  try {
    own = parseOwn((await pdf.getMetadata()).info?.Custom?.SidePDFBookmarks);
  } catch {
    /* no record: every entry is the document's */
  }
  if (app.pdf !== pdf) return; // another file was opened meanwhile

  // Entries a previous Save appended are shown as "Your bookmarks", never
  // also under "Document outline".
  const n = matchOwn(items, own);
  outline = { pdf, items: n ? items.slice(0, -n) : items };
  renderOutline();
  if (n) await importOwn(pdf, items.slice(-n), own.items);
}

function parseOwn(raw) {
  if (typeof raw !== 'string') return null;
  try {
    const rec = JSON.parse(raw);
    return Array.isArray(rec.items) && rec.items.length ? rec : null;
  } catch {
    return null;
  }
}

/**
 * How many trailing top-level entries are the ones Save recorded as ours: all
 * of them, or none. Same rule as removeOwnBookmarks in export-worker.js — the
 * two must agree, or a save could duplicate what the viewer did not reclaim.
 */
function matchOwn(items, own) {
  const n = own ? own.items.length : 0;
  if (!n || items.length < n) return 0;
  const tail = items.slice(-n);
  const ours = tail.every(
    (it, i) => it.title === own.items[i].t && !(it.items && it.items.length)
  );
  return ours ? n : 0;
}

/**
 * Seed the draft from the file, once per document record. After that the
 * record is the truth: a bookmark removed since the last save must not come
 * back from the file on reopen, just because the file still has it.
 */
async function importOwn(pdf, tail, recItems) {
  if (!app.doc || app.doc.bookmarksImported) return;
  const found = [];
  for (let i = 0; i < tail.length; i++) {
    try {
      const dest = tail[i].dest;
      const ref = Array.isArray(dest) ? dest[0] : null;
      const index = ref && typeof ref === 'object' ? await pdf.getPageIndex(ref) : null;
      // Every page of a saved file is an original page, keyed by number.
      if (index !== null) {
        found.push({ id: newId(), key: String(index + 1), title: recItems[i].a ? '' : tail[i].title });
      }
    } catch {
      /* a destination that no longer resolves: skip that one */
    }
  }
  if (app.pdf !== pdf) return;
  const have = new Set(list().map((b) => b.key));
  for (const b of found) {
    if (have.has(b.key)) continue; // one per page, as everywhere else
    have.add(b.key);
    list().push(b);
  }
  app.doc.bookmarksImported = true;
  for (const pv of app.pages) syncRibbon(pv);
  renderUserList();
  app.scheduleSave();
}

function renderOutline() {
  const ul = $('bm-outline');
  ul.textContent = '';
  const items = outline.pdf === app.pdf ? outline.items : [];
  $('bm-outline-empty').hidden = items.length > 0 || !!needle;
  const visible = needle ? filterTree(items) : items;
  appendNodes(ul, visible);
  shown.outline = visible.length;
  updateSearchEmpty();
}

/**
 * The entries whose title matches, each with the chapters above it so it
 * keeps its context — expanded, since a hit hidden in a collapsed chapter
 * is no hit at all. Works on the outline data, not the DOM: children of a
 * never-opened chapter have not been rendered yet.
 */
function filterTree(items) {
  const out = [];
  for (const it of items) {
    const kids = it.items && it.items.length ? filterTree(it.items) : [];
    const self = fold(it.title || '').norm.includes(needle);
    if (self || kids.length) out.push({ ...it, items: kids, count: kids.length ? 1 : 0 });
  }
  return out;
}

// Children render on first expand: a book's outline can run to thousands of
// entries, most of them inside collapsed chapters nobody opens.
function appendNodes(ul, items) {
  for (const it of items) {
    const li = document.createElement('li');
    li.className = 'bm-node';
    const row = document.createElement('div');
    row.className = 'bm-row';

    const kids = it.items && it.items.length ? it.items : null;
    let sub = null;
    if (kids) {
      // A positive /Count is the document asking for the entry to start open.
      const open = it.count > 0;
      sub = document.createElement('ul');
      sub.className = 'bm-tree';
      sub.hidden = !open;
      if (open) appendNodes(sub, kids);
      const tog = iconButton('bm-toggle', ICON.chevron, t('outlineToggle'));
      tog.setAttribute('aria-expanded', String(open));
      tog.addEventListener('click', () => {
        const nowOpen = sub.hidden;
        if (nowOpen && !sub.childElementCount) appendNodes(sub, kids);
        sub.hidden = !nowOpen;
        tog.setAttribute('aria-expanded', String(nowOpen));
      });
      row.append(tog);
    } else {
      const spacer = document.createElement('span');
      spacer.className = 'bm-spacer';
      row.append(spacer);
    }

    const go = document.createElement('button');
    go.className = 'bm-go';
    const title = document.createElement('span');
    title.className = 'bm-title';
    markMatches(title, it.title || '-', needle);
    if (it.bold) title.style.fontWeight = '600';
    if (it.italic) title.style.fontStyle = 'italic';
    go.append(title);
    go.title = title.textContent;
    if (it.dest || it.url) go.addEventListener('click', () => followOutline(it));
    else go.disabled = true; // e.g. a JavaScript action: nothing to follow
    row.append(go);

    li.append(row);
    if (sub) li.append(sub);
    ul.append(li);
  }
}

async function followOutline(it) {
  if (it.url) {
    // pdf.js only fills `url` for schemes it considers safe.
    window.open(it.url, '_blank', 'noopener,noreferrer');
    return;
  }
  const pdf = app.pdf;
  try {
    let dest = it.dest;
    if (typeof dest === 'string') dest = await pdf.getDestination(dest);
    if (!Array.isArray(dest)) return;
    const [ref, mode, ...args] = dest;
    let index = null;
    if (ref && typeof ref === 'object') index = await pdf.getPageIndex(ref);
    else if (Number.isInteger(ref)) index = ref; // some writers use a number
    if (index === null || app.pdf !== pdf) return;

    const pv = app.pages.find((v) => v.page && v.page.pageNumber === index + 1);
    if (!pv) return;
    // Land on the heading, not just its page, when the destination says where.
    let top = null;
    if (mode && mode.name === 'XYZ') top = args[1];
    else if (mode && (mode.name === 'FitH' || mode.name === 'FitBH')) top = args[0];
    let within = 0;
    if (typeof top === 'number' && pv.viewport) {
      within = Math.max(0, pdfToCss(pv.viewport, 0, top)[1]);
    }
    goToPage(pv.num, within);
  } catch {
    /* a broken destination in someone's PDF: nowhere to go */
  }
}
