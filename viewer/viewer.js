import {pageOrder,initialDocumentMode} from './page-structure.js';
import {
  blankPaperDimensions, blankPdfFilename, blankPdfFingerprint, blankPdfRequest, createBlankPdf,
  MAX_BLANK_PAGES, MAX_BLANK_PDF_NAME, MIN_PAPER_MM, MAX_PAPER_MM,
} from './blank-pdf.js';
import { initThemes } from './themes.js';
import { initAccount } from './account.js';
import { CORNELL_PAGE_LAYOUT, layoutLines, paintLayout } from './page-layouts.js';
import { openLayoutPicker } from './layout-picker.js';
import { appendSourcePdf } from './notebook-import.js';
import { encodeProject, decodeProject } from './project-file.js';
import { requireProjectPro, showDocumentRequired } from './project-ui.js';
import { initSettings } from './settings.js';
import { scheduleJotLayerPromo } from './jotlayer-promo.js';
import { startVideoNotebook } from './video-notes.js';
import { initWhatsNew, whatsNewBusy } from './whats-new.js';
import { initDrawingControls } from './drawing-preferences.js';
import { renderPdfLinks, clearPdfLinks, pdfLinkDestination } from './pdf-links.js';
import { attachLinkTool, renderCustomLinks } from './link-tool.js';
// Viewer orchestration: loads the PDF with PDF.js, virtualizes page
// rendering (visible page ± ~1 viewport), owns zoom / stretch / undo /
// autosave, and drives the export worker.

import * as pdfjsLib from '../libs/pdf.min.mjs';
import { fetchPdfSource, parsePdfSource } from './pdf-source.js';
import { pdfLenToCss } from './coords.js';
import * as store from './store.js';
import {
  initGlobalAnnotationListeners,
  attachPageInteraction,
  commitActiveNote,
  insertImageFiles,
  redrawInk,
  redrawHighlights,
  rebuildObjects,
  releaseImageUrls,
  reflowNote,
} from './annotations.js';
import {
  maybeStartOnboarding,
  onboardingBusy,
  onboardingPdfOpened,
  startOnboarding,
} from './onboarding.js';
import {
  askAfterFirstSave,
  initRating,
  openRatingManually,
  ratingDebug,
  recordPdfOpened,
  recordSession,
} from './rating.js';
import { scanNotes } from './text-coverage.js';
import { celebrateFirstSave, resetCelebration } from './confetti.js';
import {
  LOCALES,
  initI18n,
  previewLocale,
  previewedLocale,
  t,
} from './i18n.js';
import { ASSET_MODE } from './build-config.js';
import { bundledFactory } from './asset-bundle.js';
import {
  initBookmarks,
  loadOutline,
  refreshBookmarks,
  makeRibbon,
  undoBookmarkOp,
  bookmarksPayload,
} from './bookmarks.js';
import {
  initSearch,
  openSearch,
  paintSearch,
  searchDocumentOpened,
} from './search.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  '../libs/pdf.worker.min.mjs',
  import.meta.url
).toString();

// pdf.js loads on-demand assets by URL: WASM image/color decoders
// (JPEG2000/OpenJPEG, JBIG2, QCMS), the 14 standard fonts, CJK CMaps, and an
// ICC profile. Without these it can't decode JPEG2000 images ("OpenJPEG
// failed to initialize") or embed missing standard fonts. All are vendored
// under libs/ so nothing is fetched remotely (MV3 forbids remote code).
// getFactoryUrlProp requires each URL to end with a trailing slash.
const asset = (dir) => new URL(`../libs/${dir}/`, import.meta.url).toString();
const PDF_DOC_OPTIONS = {
  wasmUrl: asset('wasm'),
  cMapPacked: true,

  // Opera's uploader rejects .bcmap, .pfb and .icc by extension, so that
  // package carries the CMaps and standard fonts base64-encoded in
  // libs/bundles/*.json and hands them to pdf.js through a factory instead.
  // Doing so moves asset fetching off the worker, which disables ICC colour
  // management — hence the split: only the store that forces it pays for it.
  ...(ASSET_MODE === 'bundle'
    ? {
        useWorkerFetch: false,
        BinaryDataFactory: bundledFactory({
          bundleUrl: asset('bundles'),
          wasmUrl: asset('wasm'),
        }),
      }
    : {
        iccUrl: asset('iccs'),
        standardFontDataUrl: asset('standard_fonts'),
        cMapUrl: asset('cmaps'),
      }),

  // Errors only. Real-world PDFs routinely contain harmless defects that
  // pdf.js reports at WARNINGS (its default) — e.g. "TT: undefined function:
  // N" when an embedded TrueType font's glyph program calls a function its
  // fpgm table never defines. pdf.js recovers on its own (there, by dropping
  // that font's hinting) and the page still renders correctly, but every such
  // warning is collected on the extension's chrome://extensions Errors page,
  // where it looks like a fault in this extension. Genuine failures still
  // surface: errors are logged and load/render rejections are caught below.
  // Raise to VerbosityLevel.WARNINGS when debugging a rendering problem.
  verbosity: pdfjsLib.VerbosityLevel.ERRORS,
};

const $ = (id) => document.getElementById(id);
const viewerContainer = $('viewer-container');
const pagesEl = $('pages');

export const app = {
  pdf: null,
  pdfLoadingTask: null, // owns destroy() for releasing the document
  originalBytes: null, // pristine copy of the source PDF, needed at export
  fingerprint: null,
  restricted: false, // PDF has editing restrictions: cannot be saved into
  fileName: 'document.pdf',
  fileHandle: null, // FileSystemFileHandle to save back to (in-place saves)
  doc: null, // persisted record: { fingerprint, pages: { [num]: pageData } }
  pages: [], // PageView objects, index = pageNum - 1
  scale: 1.25,
  tool: 'pan',
  mode: 'edit',
  setMode: mode => setMode(mode),
  penColor: '#d22f2f',
  penSize: 3, // stroke diameter in PDF points (zoom-independent)
  highlightColor: '#ffe234',
  currentPageNum: 1,
  undoStack: [],

  // Keyed by pv.key — the page number for original PDF pages (so records
  // written before blank-page insertion existed still load), or "b<id>" for
  // an inserted blank. Never the view position, which shifts on insert.
  pageData(key) {
    if (!this.doc.pages[key]) {
      this.doc.pages[key] = {
        mL: 0, // left margin, in page-width units
        mR: 0, // right margin, in page-width units
        strokes: [],
        arrows: [],
        boxes: [],
        images: [],
        highlights: [],
        notes: [],
        links: [],
      };
    }
    return normalizePageData(this.doc.pages[key]);
  },

  pushUndo(op) {
    this.undoStack.push(op);
    if (this.undoStack.length > 100) this.undoStack.shift();
  },

  scheduleSave,
  saveVideoImage: (id, blob) => store.saveImageBlob(app.fingerprint, id, blob),
  refreshPageOverlays,
  setTool: (tool) => setTool(tool),
};

/** Records saved by older versions may predate highlights/notes. */
function normalizePageData(pd) {
  pd.strokes ??= [];
  pd.arrows ??= [];
  pd.boxes ??= [];
  pd.images ??= [];
  pd.highlights ??= [];
  pd.notes ??= [];
  pd.links ??= [];
  // Margins are stored per side in page-width units (1 = one page width).
  // Records saved when there was only a right margin carry `stretch`, a
  // multiplier of the whole width, so stretch 2 == one page width on the
  // right. Migrate it once and keep the field off new records.
  if (pd.mL === undefined || pd.mR === undefined) {
    pd.mL ??= 0;
    pd.mR ??= Math.max(0, (pd.stretch || 1) - 1);
    delete pd.stretch;
  }
  return pd;
}

// ---------------------------------------------------------------- boot

function nameFromUrl(url) {
  try {
    const path = new URL(url, location.href).pathname;
    const base = decodeURIComponent(path.split('/').pop() || '');
    return base || 'document.pdf';
  } catch {
    return 'document.pdf';
  }
}

let videoNotebook = null;

async function main() {
  if (window.top !== window) return;
  const samplePreview = new URL(location.href).searchParams.get('videoNotebook') === 'sample';
  const upgradeEntry = new URL(location.href).searchParams.get('upgrade') === '1';
  initI18n();
  wireToolbar();
  initSettings();
  initThemes();
  initAccount(()=>samplePreview || onboardingBusy() || whatsNewBusy());
  initGlobalAnnotationListeners(app);
  initBookmarks({ app, goToPage });
  initSearch({ app, viewerContainer });
  initRating();
  if (!samplePreview && !upgradeEntry) await initWhatsNew();
  if (!samplePreview && !upgradeEntry) void scheduleJotLayerPromo(onboardingBusy);
  // Counts today towards the days-of-use trigger; may ask later in the
  // session, never on load, and never over the tour.
  if (!samplePreview) recordSession(() => onboardingBusy() || whatsNewBusy());

  // Replay/reset the tour on demand (no dedicated UI yet).
  window.pdfNoteTaker = {
    marginLog, // see MARGIN_LOG — diagnostic for the "+ adds two steps" report
    rating: ratingDebug, // .state() / .reset() / .show()

    // Locale QA: pdfNoteTaker.locale('de') renders the viewer in German until
    // pdfNoteTaker.locale(null). See also .locales and .localeAudit().
    locale: previewLocale,
    locales: LOCALES,
    previewedLocale,
    localeAudit,

    resetCelebration, // re-arm the first-save confetti
    startTour: startOnboarding,
    resetTour: () => {
      try {
        localStorage.removeItem('pdfnt.onboarded.v1');
      } catch {
        /* ignore */
      }
    },
  };

  setBodyToolClass();

  if (new URL(location.href).searchParams.has('videoNotebook')) {
    try {
      videoNotebook = await startVideoNotebook({ app, openPdf, insertBlankPage,
        appendPdf: async file => await requireProjectPro('Shared notebooks') ? appendSourcePdf({file,app,openPdf,store,commit:commitActiveNote,
          refresh:()=>{layoutPages();updatePageIndicator();loadOutline();searchDocumentOpened();},save:()=>store.saveDoc(app.doc)}) : false,
        refresh: () => { const top = viewerContainer.scrollTop, left = viewerContainer.scrollLeft; layoutPages(); viewerContainer.scrollTop = top; viewerContainer.scrollLeft = left; },
        save: () => store.saveDoc(app.doc),
        isBusy: () => !$('export-overlay').hidden,
      });
    } catch (err) {
      $('empty-error').textContent = err.message; $('empty-error').hidden = false;
    }
    return;
  }
  const source = parsePdfSource(location.href);
  if (!source && new URLSearchParams(location.search).has('blankPdf')) {
    try {
      await openBlankPdf(new URL(location.href));
    } catch (err) {
      console.error('Could not create PDF:', err);
      $('empty-error').textContent = t('createPdfFailed');
      $('empty-error').hidden = false;
    }
    return;
  }
  if (!source) {
    // No PDF (opened via the toolbar icon): start the tour on the empty
    // viewer — it begins with the "open a file" gate and continues once a
    // document is opened.
    if(!upgradeEntry)setTimeout(maybeStartOnboarding, 400);
    return;
  }

  await openPdfFromSource(source);
}

async function openNativePdf(source) {
  try {
    const result = await globalThis.chrome?.runtime?.sendMessage({ type: 'open-native-pdf', url: source.href });
    return result?.ok === true;
  } catch (err) {
    console.warn('Browser viewer fallback failed:', err);
    return false;
  }
}

async function openPdfFromSource(source) {
  const local = source.protocol === 'file:';
  const canOpenInBrowser = typeof globalThis.chrome?.runtime?.sendMessage === 'function';
  const actions = $('pdf-source-actions');
  const retry = $('btn-pdf-site-session');
  const native = $('btn-pdf-native');
  const error = $('empty-error');
  if (!local && canOpenInBrowser) {
    retry.addEventListener('click', event => {
      if (event.isTrusted && !retry.disabled && !app.pdf) void load(true);
    });
    native.addEventListener('click', async event => {
      if (!event.isTrusted || native.disabled || app.pdf) return;
      retry.disabled = native.disabled = true;
      if (await openNativePdf(source)) return;
      error.textContent = t('loadError', [source.origin, t('pdfBrowserOpenFailed')]);
      retry.disabled = native.disabled = false;
    });
  }

  async function load(useSiteSession) {
    const finishLoading = startPdfLoading();
    let expectedToken = loadToken;
    retry.disabled = native.disabled = true;
    let downloaded = false;
    try {
      const response = await fetchPdfSource(source, useSiteSession);
      const bytes = await readPdfResponse(response);
      if (expectedToken !== loadToken) return;
      downloaded = true;
      expectedToken++; // openPdf starts a new document load.
      await openPdf(bytes, nameFromUrl(source), {mode:initialDocumentMode(local ? 'disk' : 'url')});
      if (expectedToken === loadToken) actions.hidden = error.hidden = true;
    } catch (err) {
      if (expectedToken !== loadToken) return;
      if (local) {
        if (!await openNativePdf(source)) $('file-access-banner').hidden = false;
        return;
      }
      error.textContent = t('loadError', [source.origin, err.message]);
      error.hidden = false;
      retry.hidden = useSiteSession || downloaded;
      actions.hidden = !canOpenInBrowser;
    } finally {
      retry.disabled = native.disabled = false;
      finishLoading();
    }
  }

  await load(false);
}

// Nested download/parse operations share one indicator. A stale load cannot
// hide the bar while another operation is still loading.
let activePdfLoads = 0;
function startPdfLoading() {
  activePdfLoads++;
  showPdfProgress();
  let finished = false;
  return () => {
    if (finished) return;
    finished = true;
    if (--activePdfLoads === 0) $('pdf-loading').hidden = true;
  };
}
function showPdfProgress(fraction) {
  const bar = $('pdf-loading');
  bar.hidden = false;
  const known = Number.isFinite(fraction);
  bar.classList.toggle('indeterminate', !known);
  bar.firstElementChild.style.transform = known ? `scaleX(${Math.min(1, Math.max(.01, fraction))})` : '';
  if (known) bar.setAttribute('aria-valuenow', Math.round(fraction * 100));
  else bar.removeAttribute('aria-valuenow');
}
async function readPdfResponse(response) {
  if (!response.body) return response.arrayBuffer();
  const total = Number(response.headers.get('content-length'));
  const reader = response.body.getReader();
  const chunks = [];
  let loaded = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.length;
      // Compressed responses may report a different wire length.
      if (total > 0 && !response.headers.get('content-encoding')) showPdfProgress(loaded / total);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes.buffer;
}

// Every openPdf() run takes a token. Loading spans several awaits, so a
// second load (opening another file, or the reload after Save) can start
// while the first is mid-flight; without this guard the two interleave and
// each appends its own copy of the page list — the document appears twice.
// A run whose token has been superseded abandons its work instead.
let loadToken = 0;

/**
 * Release a document's worker-side resources. `destroy()` lives on the
 * loading task, not on PDFDocumentProxy. Freeing memory must never be able
 * to fail the operation that triggered it, so this swallows everything.
 */
function releaseDocument(loadingTask) {
  try {
    Promise.resolve(loadingTask?.destroy?.()).catch(() => {});
  } catch {
    /* never let cleanup break the caller */
  }
}

async function openPdf(arrayBuffer, name, incoming) {
  commitActiveNote();
  const finishLoading = startPdfLoading();
  try {
    return await loadPdfDocument(arrayBuffer, name, incoming);
  } finally {
    finishLoading();
  }
}

async function loadPdfDocument(arrayBuffer, name, incoming) {
  app.projectHandle = null;
  const token = ++loadToken;
  const originalBytes = new Uint8Array(arrayBuffer);
  // PDF.js transfers (detaches) the buffer it is given — hand it a copy.
  const loadingTask = pdfjsLib.getDocument({
    data: originalBytes.slice(),
    ...PDF_DOC_OPTIONS,
  });
  let pdf;
  try {
    pdf = await loadingTask.promise;
  } catch (err) {
    releaseDocument(loadingTask);
    throw err;
  }
  // Editing restrictions: pdf.js decrypts to render, the export engine can't
  // (see export-worker.js). Known now so Save can say so before the picker.
  const restricted = (await pdf.getPermissions().catch(() => null)) !== null;
  if (token !== loadToken) {
    releaseDocument(loadingTask);
    return;
  }
  // Release the previous document; every Save reloads the baked file, so
  // these would otherwise accumulate for the life of the tab.
  const prevTask = app.pdfLoadingTask;
  app.pdfLoadingTask = loadingTask;
  releaseImageUrls(); // previous document's blob URLs pinned their Blobs
  app.originalBytes = originalBytes;
  app.pdf = pdf;
  app.restricted = restricted;
  app.fingerprint = incoming?.fingerprint || pdf.fingerprints[0];
  app.fileName = name;
  document.title = name;

  // Import assets and their annotation record before orphan pruning or page
  // rendering, so neither can observe an empty intermediate document.
  if (incoming?.images) for (const [id, blob] of incoming.images) await store.saveImageBlob(app.fingerprint,id,blob);
  const rec = incoming?.doc || await store.loadDoc(app.fingerprint);
  if (token !== loadToken) return;
  app.doc = rec || { fingerprint: app.fingerprint, pages: {} };
  app.doc.fingerprint = app.fingerprint;
  if (incoming?.blankPdf) app.doc.blankPdf = true;
  app.doc.inserts ??= []; // blank pages the user added between existing ones
  Object.values(app.doc.pages).forEach(normalizePageData);
  // A previously chosen save destination survives reloads via the record
  // (FileSystemFileHandle is structured-cloneable into IndexedDB).
  app.fileHandle = (rec && rec.fileHandle) || null;
  app.undoStack.length = 0;

  // Startup-only cleanup of blobs orphaned by a previous session. Never
  // prune mid-session: an undone image deletion must find its blob again.
  const liveIds = Object.values(app.doc.pages).flatMap((pd) =>
    (pd.images || []).map((im) => im.id)
  );
  store.pruneImageBlobs(app.fingerprint, liveIds).catch(() => {});

  $('empty-state').hidden = true;
  $('file-access-banner').hidden = true;
  setMode(incoming?.mode || 'edit');
  await buildPages(token);
  if (token !== loadToken) return;
  scrollToFirstPageContent();
  loadOutline();
  searchDocumentOpened(); // the previous document's text index is stale
  if (prevTask && prevTask !== loadingTask) releaseDocument(prevTask);
  setBodyToolClass();
  updatePageIndicator();

  // First-run guided tour: resume from the "open a file" gate if the tour was
  // waiting, otherwise auto-start the (gate-less) tour for a PDF-first launch.
  if (!app.sampleNotebook) setTimeout(onboardingPdfOpened, 500);

  // Ask for a store rating once five distinct documents have been opened.
  // Delayed past the tour's own start so a first-run user is never asked.
  if (!app.sampleNotebook) setTimeout(() => recordPdfOpened(app.fingerprint, () => onboardingBusy() || whatsNewBusy()), 1200);
}

/**
 * Replace the working document with the just-saved (baked) bytes, so the
 * annotations become flattened page content — no longer editable overlays.
 * The baked file has a fresh fingerprint, so nothing re-attaches; we restore
 * the save handle (it points at this same file) for future in-place saves,
 * and keep the scroll position so the reload is seamless.
 */
async function reloadBakedFile(bakedBytes, handle) {
  const scrollTop = viewerContainer.scrollTop;
  const scrollLeft = viewerContainer.scrollLeft;
  const videoState = videoNotebook ? await videoNotebook.checkpoint(bakedBytes) : null;
  await openPdf(bakedBytes.slice().buffer, app.fileName, {mode:app.mode});
  if (videoState) {
    app.doc.videoCaptureIds = videoState.applied;
    app.doc.videoSources = videoState.sources;
    await store.saveDoc(app.doc);
  }
  if (handle) {
    app.fileHandle = handle; // in-memory: this session's next save
    // Only persist a real (structured-cloneable) handle; anything else would
    // make every later autosave throw DataCloneError.
    if (
      typeof FileSystemFileHandle !== 'undefined' &&
      handle instanceof FileSystemFileHandle
    ) {
      app.doc.fileHandle = handle;
      try {
        await store.saveDoc(app.doc);
      } catch {
        /* handle persistence is best-effort */
      }
    }
  }
  viewerContainer.scrollTop = scrollTop;
  viewerContainer.scrollLeft = scrollLeft;
}

// ---------------------------------------------------------------- pages

/**
 * The document as the user sees it: every original PDF page, with any
 * inserted blank pages woven in.
 *
 * `app.doc.inserts` is an ordered list of { id, after, w, h } where `after`
 * is the PDF page number the blank follows (0 = before page 1). Blanks
 * sharing an `after` keep their array order. Original pages keep their PDF
 * page numbers as annotation keys, so inserting never renumbers stored work.
 */
function viewOrder() {
  return pageOrder(app.pageProxies,app.doc);
}

async function buildPages(token) {
  app.pageProxies = await Promise.all(
    Array.from({ length: app.pdf.numPages }, (_, i) => app.pdf.getPage(i + 1))
  );
  if (token !== undefined && token !== loadToken) return; // superseded
  layoutPages();
}

// Breathing room left of a page too wide to fit, so its edge is not flush
// against the window. Mirrors the padding on #pages.
const PAGE_GUTTER = 24;

/**
 * Put the horizontal scroll on the first page's ORIGINAL page box, not on the
 * left edge of the stack.
 *
 * `#pages` is `width: max-content`, so the stack is as wide as the widest page
 * in the whole document, and `align-items: center` then centres every page
 * inside that width. In a document where one page carries a large left margin,
 * that has two effects at scrollLeft 0: a narrower page is pushed right, far
 * enough to be off-screen entirely, and a page that IS stretched shows its
 * blank note margin rather than the page. Either way the reader opens the file
 * looking at nothing. Scrolling to the content sidesteps both, whatever the
 * mix of margins happens to be.
 *
 * Only for opening a document. Zoom keeps its own scroll ratio, insert/delete
 * go through relayoutPreservingScroll, and saving restores the exact position
 * via reloadBakedFile — none of them should jump the view.
 */
function scrollToFirstPageContent() {
  const pv = app.pages[0];
  if (!pv || !pv.container) return;

  // offsetParent is #viewer-container (the scroller, `position: relative`),
  // and it has no padding, so offsetLeft is already in scrollLeft's units.
  const contentLeft = pv.container.offsetLeft + pv.leftCss;
  const contentW = Math.round(pv.baseW * app.scale);
  const view = viewerContainer.clientWidth;

  // Centre the page when it fits; otherwise show where its text starts, since
  // centring a page wider than the window would cut off the left edge.
  const target =
    contentW <= view
      ? contentLeft + contentW / 2 - view / 2
      : contentLeft - PAGE_GUTTER;

  const max = viewerContainer.scrollWidth - view;
  viewerContainer.scrollLeft = Math.max(0, Math.min(target, max));
}

/** (Re)build the page views from app.pageProxies + app.doc.inserts. */
function layoutPages() {

  // Clear and repopulate with no await in between, so overlapping loads can
  // never both append into the same list.
  pagesEl.textContent = '';
  app.pages = [];

  const order = viewOrder();
  order.forEach((slot, i) => {
    const page = slot.page || null;
    const vp1 = page ? page.getViewport({ scale: 1 }) : null;
    const pv = {
      num: i + 1, // VIEW position: what the badge shows, shifts on insert
      key: page ? String(page.pageNumber) : 'b' + slot.blank.id,
      blank: page ? null : slot.blank,
      page,
      baseW: vp1 ? vp1.width : slot.blank.w,
      baseH: vp1 ? vp1.height : slot.blank.h,
      viewport: null,
      container: null,
      pdfCanvas: null,
      highlightCanvas: null,
      inkCanvas: null,
      liveCanvas: null,
      imageLayer: null,
      noteLayer: null,
      searchLayer: null, // match highlights (search.js)
      textLayerDiv: null,
      linkLayer: null,
      textLayer: null, // pdf.js TextLayer instance, for cancel()
      dividerL: null,
      dividerR: null,
      bookmarkBtn: null, // per-page bookmark toggle (bookmarks.js)
      pdfViewport: null, // real pdf.js viewport (TextLayer)
      leftCss: 0, // left margin width in CSS px
      rendered: false,
      renderedScale: 0,
      rendering: false,
      visible: false,
    };
    createPageShell(pv);
    app.pages.push(pv);
  });

  setupObserver();
  updatePageIndicator();
  refreshBookmarks();
}

function createPageShell(pv) {
  const c = document.createElement('div');
  c.className = 'page-container';
  c.dataset.page = pv.num;

  pv.pdfCanvas = document.createElement('canvas');
  pv.pdfCanvas.className = 'pdf-canvas';
  pv.highlightCanvas = document.createElement('canvas');
  pv.highlightCanvas.className = 'highlight-canvas';
  pv.textLayerDiv = document.createElement('div');
  pv.textLayerDiv.className = 'text-layer';
  pv.linkLayer = document.createElement('div');
  pv.linkLayer.className = 'pdf-link-layer';
  pv.inkCanvas = document.createElement('canvas');
  pv.inkCanvas.className = 'ink-canvas';
  pv.imageLayer = document.createElement('div');
  pv.imageLayer.className = 'object-layer image-layer';
  pv.noteLayer = document.createElement('div');
  pv.noteLayer.className = 'object-layer note-layer';
  pv.searchLayer = document.createElement('div');
  pv.searchLayer.className = 'search-layer';
  pv.liveCanvas = document.createElement('canvas');
  pv.liveCanvas.className = 'live-canvas';

  pv.dividerL = document.createElement('div');
  pv.dividerL.className = 'margin-divider';
  pv.dividerR = document.createElement('div');
  pv.dividerR.className = 'margin-divider';

  // One control cluster per side, each sitting on the side it affects.
  const makeControls = (side) => {
    const box = document.createElement('div');
    box.className = `page-controls ${side}`;
    const shrink = document.createElement('button');
    shrink.textContent = '−';
    shrink.title = t(side === 'left' ? 'removeLeftMargin' : 'removeRightMargin');
    shrink.addEventListener('click', (e) => changeMargin(pv, side, -1, e));
    const grow = document.createElement('button');
    grow.textContent = '+';
    grow.title = t(side === 'left' ? 'addLeftMargin' : 'addRightMargin');
    grow.addEventListener('click', (e) => changeMargin(pv, side, +1, e));
    // Keep − nearest the page on the left so the pair reads outward.
    box.append(...(side === 'left' ? [grow, shrink] : [shrink, grow]));
    return box;
  };
  const controlsL = makeControls('left');
  const controlsR = makeControls('right');

  const badge = document.createElement('div');
  badge.className = 'page-number-badge';
  badge.textContent = pv.num;

  // "Insert a blank page below this one", on every page's bottom edge. Living
  // inside the page container rather than between containers keeps the flex
  // layout, the IntersectionObserver and pageAtPoint() untouched.
  const insertBelow = document.createElement('button');
  insertBelow.className = 'page-insert below';
  insertBelow.title = t('insertPageBelow');
  insertBelow.setAttribute('aria-label', t('insertPageBelow'));
  insertBelow.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M12 5v14M5 12h14"/></svg>';
  insertBelow.addEventListener('click', () => insertBlankPage(pv.num));

  // Only the first page needs one above it; every other gap is some page's
  // "below".
  let insertAbove = null;
  if (pv.num === 1) {
    insertAbove = insertBelow.cloneNode(true);
    insertAbove.className = 'page-insert above';
    insertAbove.title = t('insertPageAbove');
    insertAbove.setAttribute('aria-label', t('insertPageAbove'));
    insertAbove.addEventListener('click', () => insertBlankPage(0));
  }

  if(pv.blank)c.classList.add('blank-page');
  const removeBtn=document.createElement('button');
  removeBtn.className='page-remove';removeBtn.title=`Delete page ${pv.num}`;
  removeBtn.setAttribute('aria-label',`Delete page ${pv.num}`);removeBtn.textContent='×';
  removeBtn.addEventListener('click',event=>{event.stopPropagation();deletePage(pv);});

  c.append(
    pv.pdfCanvas,
    pv.highlightCanvas,
    pv.textLayerDiv,
    pv.linkLayer,
    pv.imageLayer,
    pv.inkCanvas,
    pv.noteLayer,
    pv.searchLayer,
    pv.liveCanvas,
    pv.dividerL,
    pv.dividerR,
    controlsL,
    controlsR,
    badge,
    makeRibbon(pv),
    insertBelow
  );
  if (insertAbove) c.append(insertAbove);
  if (removeBtn) c.append(removeBtn);
  pagesEl.appendChild(c);
  pv.container = c;

  sizePageShell(pv);
  attachPageInteraction(pv, app);
  attachLinkTool(pv, app);
}

/**
 * A viewport wrapper that shifts CSS coordinates by the page's left margin.
 * PDF.js maps PDF points to coordinates whose origin is the page's own
 * top-left; once a left margin exists the page sits that far into the
 * container, so every annotation conversion must account for the offset.
 * Wrapping it here keeps coords.js and all of annotations.js untouched —
 * they only ever use these three members.
 */
function shiftViewport(vp, dx) {
  if (!dx) return vp;
  return {
    scale: vp.scale,
    width: vp.width,
    height: vp.height,
    convertToPdfPoint: (x, y) => vp.convertToPdfPoint(x - dx, y),
    convertToViewportPoint: (px, py) => {
      const [x, y] = vp.convertToViewportPoint(px, py);
      return [x + dx, y];
    },
  };
}

/**
 * A pdf.js-shaped viewport for a blank page. Only the three members
 * shiftViewport and coords.js use are needed; the mapping is the unrotated
 * y-flip pdf.js would produce for a page of this size.
 */
function blankViewport(wPts, hPts, scale) {
  return {
    scale,
    width: wPts * scale,
    height: hPts * scale,
    convertToPdfPoint: (x, y) => [x / scale, hPts - y / scale],
    convertToViewportPoint: (px, py) => [px * scale, (hPts - py) * scale],
  };
}

// ------------------------------------------------------- inserted pages

let insertSeq = 0;
function newInsertId() {
  const used = new Set((app.doc?.inserts || []).map((b) => b.id));
  let id;
  do {
    id = Date.now().toString(36) + (insertSeq++).toString(36);
  } while (used.has(id));
  return id;
}

/**
 * Insert a blank page at view gap `gapIndex` (0 = above the first page,
 * n = below view page n). Size copies the page it follows so the document
 * stays visually consistent; falling back to the first page for a leading
 * insert, or US Letter for an empty document.
 */
function insertBlankPage(gapIndex, record, pageSize) {
  commitActiveNote(); // its PageView is about to be replaced
  const before = app.pages[gapIndex - 1] || null; // page above the gap
  const size = pageSize ? { baseW: pageSize.w, baseH: pageSize.h } : before || app.pages[0];
  const blank = record || {
    id: newInsertId(),
    // `after` is the PDF page number this blank follows, which is what
    // survives renumbering; blanks sharing it keep their array order.
    after: lastPdfPageAt(gapIndex),
    w: size ? size.baseW : 612,
    h: size ? size.baseH : 792,
  };
  app.doc.inserts ??= [];
  app.doc.inserts.splice(insertArrayIndex(gapIndex), 0, blank);
  relayoutPreservingScroll(gapIndex);
  app.pushUndo({ type: 'page-insert', id: blank.id });
  scheduleSave();
  return blank;
}

/** The PDF page number immediately above view gap `gapIndex` (0 if none). */
function lastPdfPageAt(gapIndex) {
  for (let i = gapIndex - 1; i >= 0; i--) {
    if (app.pages[i].page) return app.pages[i].page.pageNumber;
    if (app.pages[i].blank) return app.pages[i].blank.after;
  }
  return 0;
}

/** Where in app.doc.inserts a blank at this gap belongs. */
function insertArrayIndex(gapIndex) {
  let n = 0;
  for (let i = 0; i < gapIndex && i < app.pages.length; i++) {
    if (app.pages[i].blank) n++;
  }
  return n;
}

/** Confirm removal of any visible page; the source bytes stay intact until Save. */
function deletePage(pv) {
  if(app.mode!=='edit' || !app.pages.includes(pv))return;
  if(app.pages.length<=1){alert('A PDF must contain at least one page.');return;}
  if(!confirm(`Delete page ${pv.num} and its annotations? You can undo this before saving the PDF.`))return;
  if(pv.blank){deleteBlankPage(pv);searchDocumentOpened();return;}
  commitActiveNote();
  app.doc.removedPages ??= [];
  app.doc.removedPages.push(pv.page.pageNumber);
  const data=app.doc.pages[pv.key];delete app.doc.pages[pv.key];
  app.pushUndo({type:'source-page-delete',num:pv.page.pageNumber,key:pv.key,data,at:pv.num-1});
  releaseImageUrls(liveImageIds());relayoutPreservingScroll(pv.num-1);searchDocumentOpened();scheduleSave();
}

/** Remove an inserted blank page, with its annotations. */
function deleteBlankPage(pv) {
  if (!pv.blank) return;
  // Must run before the record is deleted below: committing an empty note
  // touches its page, and a note left active would keep a reference to a
  // page that no longer exists.
  commitActiveNote();
  const idx = (app.doc.inserts || []).findIndex((b) => b.id === pv.blank.id);
  if (idx < 0) return;
  const removed = app.doc.inserts[idx];
  const data = app.doc.pages[pv.key];
  app.doc.inserts.splice(idx, 1);
  delete app.doc.pages[pv.key];
  releaseImageUrls(liveImageIds());
  const at = pv.num - 1;
  relayoutPreservingScroll(at);
  app.pushUndo({ type: 'page-delete', blank: removed, at: idx, data });
  scheduleSave();
}

/** Every image id still referenced by any page — the rest can be released. */
function liveImageIds() {
  return new Set(
    Object.values(app.doc.pages).flatMap((pd) =>
      (pd.images || []).map((im) => im.id)
    )
  );
}

/**
 * Rebuild the page list after an insert or delete, keeping the page the user
 * was looking at under the cursor rather than jumping to the top.
 */
function relayoutPreservingScroll(anchorIndex) {
  const anchor = app.pages[Math.min(anchorIndex, app.pages.length - 1)];
  const before = anchor ? anchor.container.offsetTop : 0;
  const scrollTop = viewerContainer.scrollTop;
  layoutPages();
  const after = app.pages[Math.min(anchorIndex, app.pages.length - 1)];
  if (after) {
    viewerContainer.scrollTop = scrollTop + (after.container.offsetTop - before);
  }
}

/** Margins for a page, in page-width units, migrating the legacy `stretch`. */
function marginsOf(pv) {
  const pd = app.doc.pages[pv.key];
  if (!pd) return { mL: 0, mR: 0 };
  return {
    mL: pd.mL ?? 0,
    mR: pd.mR ?? Math.max(0, (pd.stretch || 1) - 1),
  };
}

/** Container CSS size from scale + margins; keeps pv.viewport current. */
function sizePageShell(pv) {
  const { mL, mR } = marginsOf(pv);
  // An inserted blank page has no pdf.js proxy; synthesise the same mapping.
  const real = pv.page
    ? pv.page.getViewport({ scale: app.scale })
    : blankViewport(pv.baseW, pv.baseH, app.scale);
  pv.pdfViewport = real; // unshifted — pdf.js TextLayer needs the real one
  // pdf.js v6 TextLayer sizes itself with CSS vars the host must provide:
  // it writes width/height as round(down, var(--total-scale-factor) * <pts>,
  // var(--scale-round-x)) onto the text-layer div.
  pv.container.style.setProperty('--scale-factor', app.scale);
  pv.container.style.setProperty('--total-scale-factor', app.scale);
  pv.container.style.setProperty('--scale-round-x', '1px');
  pv.container.style.setProperty('--scale-round-y', '1px');

  const pageW = Math.round(pv.baseW * app.scale);
  const h = Math.round(pv.baseH * app.scale);
  const leftCss = Math.round(pv.baseW * app.scale * mL);
  const rightCss = Math.round(pv.baseW * app.scale * mR);
  pv.leftCss = leftCss;
  pv.viewport = shiftViewport(real, leftCss);

  pv.container.style.width = leftCss + pageW + rightCss + 'px';
  pv.container.style.height = h + 'px';
  pv.container.classList.toggle('stretched', mL > 0 || mR > 0);

  // The page itself — canvas and selectable text — sits after the left margin.
  pv.pdfCanvas.style.left = leftCss + 'px';
  pv.textLayerDiv.style.left = leftCss + 'px';
  pv.textLayerDiv.style.width = pageW + 'px';
  pv.textLayerDiv.style.height = h + 'px';
  pv.linkLayer.style.left = leftCss + 'px';
  pv.linkLayer.style.width = pageW + 'px';
  pv.linkLayer.style.height = h + 'px';
  if(pv.renderedScale && pv.renderedScale!==app.scale){
    clearPdfLinks(pv);
    pv.customLinkLayer?.replaceChildren();
  }

  paintLayout(pv,app.doc.pages[pv.key],app.scale);

  // Dashed rules marking where the original page starts and ends.
  pv.dividerL.style.left = leftCss + 'px';
  pv.dividerL.style.display = mL > 0 ? '' : 'none';
  pv.dividerR.style.left = leftCss + pageW + 'px';
  pv.dividerR.style.display = mR > 0 ? '' : 'none';
}

// Diagnostic ring buffer for the "one click adds two margin steps" report,
// which has never reproduced under scripted clicks. Every call to
// changeMargin lands here, so `pdfNoteTaker.marginLog` after a bad click
// says which of the three possibilities it was: two entries a few ms apart
// (the click fired twice), one entry whose next-shown gap is >1 (the record
// and the render had drifted), or one clean entry (only the layout jumped).
const MARGIN_LOG = 40;
const marginLog = [];

/** Grow/shrink one side's margin by `delta` page widths. */
function changeMargin(pv, side, delta, ev) {
  const pd = app.pageData(pv.key);
  const key = side === 'left' ? 'mL' : 'mR';
  // Step from what the page is actually SHOWING, not from the raw record.
  // The two are normally identical, but any drift between them (a legacy
  // record mid-migration, a view that missed a resize) would otherwise make
  // a single click jump straight to record+1 — several visible steps at once.
  // Reading the rendered value makes "one click = one step" true by
  // construction, whatever state the record is in.
  const shown = marginsOf(pv)[key] || 0;
  const next = Math.min(3, Math.max(0, shown + delta));
  marginLog.push({
    at: Math.round(performance.now()),
    page: pv.num,
    side,
    delta,
    shown, // what the page was rendering
    stored: pd[key], // what the record held
    next,
    trusted: ev ? ev.isTrusted : null, // false => not a real user click
    clicks: ev ? ev.detail : null, // 2+ => browser counted a double-click
    views: app.pages.filter((v) => v.key === pv.key).length, // >1 => dup views
  });
  if (marginLog.length > MARGIN_LOG) marginLog.shift();
  if (next === pd[key]) return;
  pd[key] = next;
  // Margins live on the page record, so resize every view of this page
  // number rather than just the clicked one. There should only ever be one,
  // but a view whose width has drifted from the record would otherwise jump
  // several steps at once on the next click — looking like one click added
  // two margins.
  for (const view of app.pages) {
    if (view.key !== pv.key) continue;
    sizePageShell(view);
    refreshPageOverlays(view);
  }
  scheduleSave();
}

/** Re-size overlay canvases to the container and repaint their contents. */
function refreshPageOverlays(pv) {
  if (!pv.rendered) return;
  sizeOverlayCanvases(pv);
  redrawInk(pv, app);
  redrawHighlights(pv, app);
  rebuildObjects(pv, app);
  renderCustomLinks(pv, app);
}

// Cap on an overlay canvas's backing store, in device pixels. A stretched
// page at high zoom is enormous (a 7x-wide page at 400% is ~200 megapixels
// = 800MB per canvas), so past this budget the overlays render at reduced
// resolution instead of allocating without limit. Ink softens slightly at
// extreme zoom; the alternative is exhausting the tab's memory.
const OVERLAY_PIXEL_BUDGET = 8e6; // ~32MB per canvas

/** Device-pixel scale to use for a w x h CSS area, honouring the budget. */
function overlayScale(w, h) {
  const dpr = window.devicePixelRatio || 1;
  const area = Math.max(1, w * h);
  return Math.min(dpr, Math.sqrt(OVERLAY_PIXEL_BUDGET / area));
}

function sizeOverlayCanvases(pv) {
  const w = pv.container.clientWidth;
  const h = pv.container.clientHeight;
  const s = overlayScale(w, h);
  pv.overlayScale = s;
  // The live canvas is only needed while a stroke is in flight, so it is
  // left unallocated here and armed on pointerdown (see armLiveCanvas).
  for (const canvas of [pv.inkCanvas, pv.highlightCanvas]) {
    canvas.width = Math.round(w * s);
    canvas.height = Math.round(h * s);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    canvas.getContext('2d').setTransform(s, 0, 0, s, 0, 0);
  }
  pv.liveCanvas.style.width = w + 'px';
  pv.liveCanvas.style.height = h + 'px';
  releaseLiveCanvas(pv);
}

/**
 * Free the live canvas between gestures — it would otherwise idle at full
 * page size. annotations.js re-arms it on pointerdown from pv.overlayScale.
 */
function releaseLiveCanvas(pv) {
  pv.liveCanvas.width = 0;
  pv.liveCanvas.height = 0;
}

// ------------------------------------------------------- virtualization

let observer = null;

function setupObserver() {
  if (observer) observer.disconnect();
  observer = new IntersectionObserver(
    (entries) => {
      for (const en of entries) {
        const pv = app.pages[+en.target.dataset.page - 1];
        if (!pv) continue;
        pv.visible = en.isIntersecting;
        if (en.isIntersecting) ensureRendered(pv);
        else teardownPage(pv);
      }
    },
    // One viewport of lookahead above and below keeps the visible page and
    // its immediate neighbors rendered, everything else torn down.
    { root: viewerContainer, rootMargin: '100% 0px' }
  );
  for (const pv of app.pages) observer.observe(pv.container);
}

async function ensureRendered(pv) {
  if (pv.rendering) return;
  if (pv.rendered && pv.renderedScale === app.scale) return;

  // An inserted blank page has no pdf.js proxy to render or extract text
  // from — it is just paper. Everything downstream (ink, notes, images,
  // coordinate conversion) only needs a viewport, so synthesise one.
  if (!pv.page) {
    pv.pdfViewport = blankViewport(pv.baseW, pv.baseH, app.scale);
    pv.viewport = shiftViewport(pv.pdfViewport, pv.leftCss || 0);
    pv.pdfCanvas.width = 0;
    pv.pdfCanvas.height = 0;
    pv.pdfCanvas.style.width = Math.round(pv.baseW * app.scale) + 'px';
    pv.pdfCanvas.style.height = Math.round(pv.baseH * app.scale) + 'px';
    pv.renderedScale = app.scale;
    pv.rendered = true;
    sizeOverlayCanvases(pv);
    redrawInk(pv, app);
    redrawHighlights(pv, app);
    rebuildObjects(pv, app);
    renderCustomLinks(pv, app);
    paintSearch(pv);
    return;
  }

  pv.rendering = true;
  try {
    // Loop: if the zoom changed while a render was in flight, render again
    // at the new scale rather than cancelling mid-frame.
    do {
      const scale = app.scale;
      const viewport = pv.page.getViewport({ scale });
      const dpr = window.devicePixelRatio || 1;
      pv.pdfCanvas.width = Math.round(viewport.width * dpr);
      pv.pdfCanvas.height = Math.round(viewport.height * dpr);
      pv.pdfCanvas.style.width = Math.round(viewport.width) + 'px';
      pv.pdfCanvas.style.height = Math.round(viewport.height) + 'px';
      const task = pv.page.render({
        canvasContext: pv.pdfCanvas.getContext('2d'),
        viewport,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null,
      });
      await task.promise;
      pv.renderedScale = scale;
    } while (pv.renderedScale !== app.scale);
    pv.rendered = true;
    pv.pdfViewport = pv.page.getViewport({ scale: app.scale });
    pv.viewport = shiftViewport(pv.pdfViewport, pv.leftCss || 0);
    sizeOverlayCanvases(pv);
    redrawInk(pv, app);
    redrawHighlights(pv, app);
    rebuildObjects(pv, app);
    renderCustomLinks(pv, app);
    renderTextLayer(pv);
    const pdf=app.pdf,scale=app.scale;
    void renderPdfLinks(pv,{
      isCurrent:()=>app.pdf===pdf && app.pages.includes(pv) && pv.rendered && app.scale===scale,
      navigate:async destination=>{
        try{
          const target=await pdfLinkDestination(pdf,destination,app.pages);
          if(target && app.pdf===pdf)goToPage(target.page,target.within);
        }catch{ /* Broken or deleted destinations have nowhere to navigate. */ }
      },
      action:(name,page)=>{
        const number=({NextPage:page.num+1,PrevPage:page.num-1,FirstPage:1,LastPage:app.pages.length})[name];
        if(number)goToPage(number);
      },
    });
  } catch (err) {
    // Cancellations, and pages belonging to a document that has since been
    // replaced (its worker is gone), are expected — not failures.
    const benign =
      /cancel|destroy/i.test(String((err && err.name) + ' ' + (err && err.message))) ||
      !app.pages.includes(pv);
    if (!benign) console.error(`Render failed for page ${pv.num}:`, err);
  } finally {
    pv.rendering = false;
  }
}

async function renderTextLayer(pv) {
  if (pv.textLayer) {
    pv.textLayer.cancel();
    pv.textLayer = null;
  }
  pv.textLayerDiv.textContent = '';
  try {
    pv.textLayer = new pdfjsLib.TextLayer({
      textContentSource: pv.page.streamTextContent(),
      container: pv.textLayerDiv,
      // The real viewport: TextLayer needs a genuine PageViewport, and the
      // div itself is already offset by the left margin.
      viewport: pv.pdfViewport,
    });
    await pv.textLayer.render();
    paintSearch(pv);
  } catch {
    // Cancelled mid-render (zoom/teardown) — selection is just unavailable
    // for this pass; the next ensureRendered rebuilds it.
  }
}

function teardownPage(pv) {
  if (!pv.rendered) return;
  pv.rendered = false;
  pv.renderedScale = 0;
  // Zero-size the canvases to free their backing stores; the container
  // keeps its CSS size so the scroll height is unchanged.
  for (const canvas of [pv.pdfCanvas, pv.highlightCanvas, pv.inkCanvas, pv.liveCanvas]) {
    canvas.width = 0;
    canvas.height = 0;
  }
  if (pv.textLayer) {
    pv.textLayer.cancel();
    pv.textLayer = null;
  }
  pv.textLayerDiv.textContent = '';
  pv.imageLayer.textContent = '';
  clearPdfLinks(pv);
  pv.customLinkLayer?.replaceChildren();
  pv.noteLayer.textContent = '';
  pv.searchLayer.textContent = '';
  // Drop pdf.js's cached operator list for this page; without this every
  // page visited in a long document stays resident for the whole session.
  try {
    pv.page.cleanup();
  } catch {
    /* cleanup is best-effort */
  }
}

// ------------------------------------------------------------- toolbar

async function openBlankPdf(url) {
  const request = blankPdfRequest(url.searchParams);
  const fingerprint = blankPdfFingerprint(request.id);
  const doc = await store.loadDoc(fingerprint);
  const filename = blankPdfFilename(doc?.blankPdfName);
  const pdf = await createBlankPdf({...request, filename});
  await openPdf(pdf.buffer, filename, {mode: 'edit', blankPdf: true, fingerprint, doc});
}

function wireCreatePdf() {
  const dialog = $('create-pdf-dialog');
  const form = $('create-pdf-form');
  const options = $('create-pdf-options');
  const nameInput = $('create-pdf-name');
  const pageCount = $('create-pdf-pages');
  const paper = $('create-pdf-paper');
  const custom = $('create-pdf-custom');
  const widthInput = $('create-pdf-width');
  const heightInput = $('create-pdf-height');
  const cornell = $('create-pdf-cornell');
  const preview = $('create-pdf-preview');
  const previewSheet = preview.querySelector('rect');
  const previewGuides = preview.querySelector('path');
  const submit = $('create-pdf-submit');
  const cancel = $('create-pdf-cancel');
  const error = $('create-pdf-error');
  nameInput.maxLength = MAX_BLANK_PDF_NAME;
  pageCount.max = MAX_BLANK_PAGES;
  for (const input of [widthInput, heightInput]) {
    input.min = MIN_PAPER_MM;
    input.max = MAX_PAPER_MM;
  }
  previewGuides.setAttribute('stroke', CORNELL_PAGE_LAYOUT.color);
  previewGuides.setAttribute('stroke-width', '.7');

  function updatePreview() {
    custom.hidden = paper.value !== 'custom';
    widthInput.disabled = heightInput.disabled = custom.hidden;
    const dimensions = blankPaperDimensions(paper.value, widthInput.valueAsNumber, heightInput.valueAsNumber);
    preview.style.visibility = dimensions ? '' : 'hidden';
    if (!dimensions) return;
    const {width, height} = dimensions;
    preview.setAttribute('viewBox', `-2 -2 ${width + 4} ${height + 4}`);
    previewSheet.setAttribute('width', width);
    previewSheet.setAttribute('height', height);
    const lines = cornell.checked ? layoutLines(CORNELL_PAGE_LAYOUT, width, height) : [];
    previewGuides.setAttribute('d', lines.map(([x1,y1,x2,y2]) => `M${x1} ${y1}L${x2} ${y2}`).join(' '));
  }

  const show = () => {
    if (dialog.open) return;
    form.reset();
    updatePreview();
    error.hidden = true;
    dialog.showModal();
  };
  $('btn-create-pdf').onclick = show;
  $('btn-create-pdf-empty').onclick = show;
  cancel.onclick = () => dialog.close();
  form.addEventListener('input', updatePreview);
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('cancel', event => {
    if (submit.disabled) event.preventDefault();
  });
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled || !form.reportValidity()) return;
    submit.disabled = cancel.disabled = options.disabled = true;
    error.hidden = true;
    const url = new URL(location.pathname, location.href);
    const id = crypto.randomUUID();
    const pages = pageCount.valueAsNumber;
    url.searchParams.set('blankPdf', id);
    url.searchParams.set('pages', pages);
    url.searchParams.set('paper', paper.value);
    if (paper.value === 'custom') {
      url.searchParams.set('width', widthInput.valueAsNumber);
      url.searchParams.set('height', heightInput.valueAsNumber);
    }
    try {
      const draft = {
        fingerprint: blankPdfFingerprint(id), pages: {},
        blankPdfName: nameInput.value,
      };
      if (cornell.checked) {
        if (!await requireProjectPro('Page layouts')) return;
        // Only the verified action creates a styled draft. A URL can
        // reopen that draft or create a plain sheet of the requested size.
        for (let page = 1; page <= pages; page++) {
          draft.pages[page] = normalizePageData({layout: CORNELL_PAGE_LAYOUT});
        }
      }
      await store.saveDoc(draft);
      if (app.pdf || activePdfLoads || parsePdfSource(location.href) || new URLSearchParams(location.search).has('videoNotebook')) {
        if (globalThis.chrome?.tabs?.create) await chrome.tabs.create({ url: url.href });
        else window.open(url.href, '_blank', 'noopener');
      } else {
        await openBlankPdf(url);
        history.replaceState(null, '', url.href);
      }
      dialog.close();
    } catch (err) {
      console.error('Could not create PDF:', err);
      error.textContent = t('createPdfFailed');
      error.hidden = false;
    } finally {
      submit.disabled = cancel.disabled = options.disabled = false;
    }
  };
}

async function openLocalPdf(file) {
  const finishLoading = startPdfLoading();
  try {
    if (/\.sidepdf$/i.test(file.name)) {
      const project = await decodeProject(file); // validate before replacing the open document
      // Give every imported project an isolated draft namespace.
      await openPdf(project.pdf.buffer, project.name, {
        doc:project.doc, images:project.images, fingerprint:'project-' + crypto.randomUUID(),
      });
      app.fileHandle = null;
      app.undoStack.length = 0;
      layoutPages(); updatePageIndicator(); loadOutline(); searchDocumentOpened();
      await store.saveDoc(app.doc);
    } else await openPdf(await file.arrayBuffer(), file.name,{mode:initialDocumentMode('disk')});
    const url = new URL(location.href);
    if (url.searchParams.has('blankPdf') && !parsePdfSource(location.href)) {
      for (const key of ['blankPdf', 'pages', 'paper', 'width', 'height']) url.searchParams.delete(key);
      history.replaceState(null, '', url.href);
    }
  } finally {
    finishLoading();
  }
}

function wireToolbar() {
  wireCreatePdf();
  $('mode-view').onclick=()=>setMode('view');
  $('mode-edit').onclick=()=>{
    if(!app.pdf){showDocumentRequired('Editing');return;}
    setMode('edit');
  };
  const fileInput = $('file-input');
  // Prefer the File System Access picker: it yields a writable handle, so
  // Save can write straight back into the opened file.
  const pickFile = async () => {
    if (!window.showOpenFilePicker) {
      fileInput.click();
      return;
    }
    let handle;
    try {
      [handle] = await window.showOpenFilePicker({
        types: [
          { description: 'PDF or SidePDF project', accept: { 'application/pdf': ['.pdf'], 'application/octet-stream': ['.sidepdf'] } },
        ],
      });
    } catch {
      return; // user cancelled
    }
    try {
      const file = await handle.getFile();
      await openLocalPdf(file);
      if (/\.sidepdf$/i.test(file.name)) app.projectHandle = handle;
      else rememberFileHandle(handle);
    } catch (err) { alert('Could not open file: ' + err.message); }
  };
  $('btn-layouts').addEventListener('click',()=>{setMode('edit');openLayoutPicker({app,apply:applyPageLayout});});
  $('btn-project').addEventListener('click', saveProject);
  $('btn-open').addEventListener('click', pickFile);
  $('btn-open-empty').addEventListener('click', pickFile);
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files[0];
    if (!f) return;
    try { await openLocalPdf(f); }
    catch (err) { alert('Could not open file: ' + err.message); }
    finally { fileInput.value = ''; }
  });

  const imageInput = $('image-input');
  $('btn-add-image').addEventListener('click', () => {
    if(!app.pdf){showDocumentRequired('Editing');return;}
    setMode('edit');imageInput.click();
  });
  imageInput.addEventListener('change', async () => {
    await insertImageFiles(app, [...imageInput.files]);
    imageInput.value = '';
  });

  $('btn-zoom-in').addEventListener('click', () => setZoom(app.scale * 1.25));
  $('btn-zoom-out').addEventListener('click', () => setZoom(app.scale / 1.25));

  const pageInput = $('page-input');
  const jumpFromInput = () => {
    const n = parseInt(pageInput.value, 10);
    if (Number.isFinite(n)) goToPage(n);
  };
  pageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.keyCode === 13) {
      jumpFromInput();
      pageInput.blur();
    }
  });
  pageInput.addEventListener('change', jumpFromInput);
  pageInput.addEventListener('focus', () => pageInput.select());

  for (const tool of ['pan', 'pen', 'arrow', 'box', 'highlight', 'text', 'link', 'eraser']) {
    $(`tool-${tool}`).addEventListener('click', () => setTool(tool));
  }
  app.drawingControls = initDrawingControls(app);
  $('highlight-color').addEventListener('input', (e) => {
    app.highlightColor = e.target.value;
  });
  $('btn-undo').addEventListener('click', undo);
  $('btn-rate').addEventListener('click', openRatingManually);
  $('btn-export').addEventListener('click', savePdf);

  $('btn-open-settings').addEventListener('click', () => {
    if (typeof chrome !== 'undefined' && chrome.tabs) {
      chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
    }
  });
  $('btn-banner-close').addEventListener('click', () => {
    $('file-access-banner').hidden = true;
  });

  if (document.fullscreenEnabled) {
    $('btn-fullscreen').addEventListener('click', toggleFullscreen);
    // Esc and F11 change fullscreen without going through the button, so the
    // button's state is driven by the event rather than by the click.
    document.addEventListener('fullscreenchange', syncFullscreen);
  } else {
    document.body.classList.add('no-fullscreen');
  }

  viewerContainer.addEventListener('scroll', onScroll, { passive: true });

  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    // Our search, not the browser's: its find bar only sees the few pages
    // that happen to be rendered. Works from inside a note too.
    if (mod && !e.altKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      openSearch();
      return;
    }
    // Never steal keys from form fields or a note being typed into.
    if (e.target.isContentEditable || e.target.matches('input, textarea')) {
      return;
    }
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undo();
      return;
    }
    // Single-letter shortcuts are for the bare key only. Without this,
    // Cmd/Ctrl+F toggled full screen, and Cmd+R, Cmd+P, Cmd+A switched tools
    // on the way to reloading, printing or selecting all.
    if (mod || e.altKey) return;
    if (e.key === 'v') setTool('pan');
    else if (e.key === 'p') setTool('pen');
    else if (e.key === 'a') setTool('arrow');
    else if (e.key === 'r') setTool('box');
    else if (e.key === 'h') setTool('highlight');
    else if (e.key === 't') setTool('text');
    else if (e.key === 'l') setTool('link');
    else if (e.key === 'e') setTool('eraser');
    else if (e.key === 'f') toggleFullscreen();
  });

  // Flush any pending save when the tab is backgrounded or closed.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSave();
  });
}

function setTool(tool, activateEdit=true) {
  if(activateEdit && !app.pdf){showDocumentRequired('Editing');return;}
  if(activateEdit && app.mode!=='edit')setMode('edit');
  app.tool = tool;
  app.drawingControls?.toolChanged(tool);
  for (const t of ['pan', 'pen', 'arrow', 'box', 'highlight', 'text', 'link', 'eraser']) {
    $(`tool-${t}`).classList.toggle('active', t === tool);
  }
  setBodyToolClass();
}

function setMode(mode) {
  if(mode!=='view' && mode!=='edit')return;
  if(mode==='view'){
    commitActiveNote();
    document.querySelectorAll('.annot-image.selected,.annot-note.selected').forEach(el=>el.classList.remove('selected'));
  }
  app.mode=mode;
  if(mode==='view')setTool('pan',false);
  document.querySelectorAll('.annot-note .note-text').forEach(el=>el.contentEditable=String(mode==='edit'));
  $('mode-view').setAttribute('aria-pressed',String(mode==='view'));
  $('mode-edit').setAttribute('aria-pressed',String(mode==='edit'));
  setBodyToolClass();
}

function setBodyToolClass() {
  // The tool class owns body.className, so re-apply the flags that live
  // alongside it rather than letting a tool change wipe them.
  document.body.className = `tool-${app.tool} mode-${app.mode}`;
  if (!document.fullscreenEnabled) document.body.classList.add('no-fullscreen');
  if (document.fullscreenElement) document.body.classList.add('is-fullscreen');
}

/**
 * Report layout damage in the current locale.
 *
 * The failure mode of translated UI is not a wrong word, it is a longer word:
 * German and Russian labels run ~40% past English and can push the toolbar
 * into wrapping or clip a button. This measures rather than eyeballs it —
 * anything overflowing its box, plus a toolbar taller than one row.
 */
function localeAudit() {
  const clipped = [];
  for (const el of document.querySelectorAll('#toolbar button, #toolbar span, #rate-modal button, #empty-state *')) {
    if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) {
      clipped.push({
        el: el.id || el.className || el.tagName,
        text: (el.textContent || '').trim().slice(0, 40),
        scrollW: el.scrollWidth,
        clientW: el.clientWidth,
      });
    }
  }
  // Wrapping means the flex children sit on more than one row. Neither height
  // nor `top` identifies a row on its own: the separators are much shorter
  // than the buttons and are centred, so items on the SAME row have different
  // tops. Cluster their vertical centres instead, with a tolerance of half the
  // tallest child.
  const tb = $('toolbar');
  const boxes = [...tb.children]
    .map((c) => c.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
  const tallest = Math.max(...boxes.map((r) => r.height), 1);
  const centres = boxes.map((r) => r.top + r.height / 2).sort((a, b) => a - b);
  let rowCount = centres.length ? 1 : 0;
  for (let i = 1; i < centres.length; i++) {
    if (centres[i] - centres[i - 1] > tallest * 0.5) rowCount++;
  }
  const rows = { size: rowCount };
  return {
    locale: previewedLocale() || (typeof chrome !== 'undefined' && chrome.i18n
      ? chrome.i18n.getUILanguage() : navigator.language),
    dir: document.documentElement.dir || 'ltr',
    toolbarHeight: Math.round(tb.getBoundingClientRect().height),
    toolbarRows: rows.size,
    toolbarWrapped: rows.size > 1,
    documentScrollsX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    clipped,
  };
}

/**
 * Full screen over the whole viewer, not just the page stack: the toolbar has
 * to come along or there is no way to annotate what you are reading.
 */
function toggleFullscreen() {
  if (!document.fullscreenEnabled) return;
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  } else {
    // Rejects when not user-activated (e.g. the keydown was synthesised) —
    // that is a no-op, not an error worth surfacing.
    document.documentElement.requestFullscreen().catch(() => {});
  }
}

function syncFullscreen() {
  const on = !!document.fullscreenElement;
  document.body.classList.toggle('is-fullscreen', on);
  const btn = $('btn-fullscreen');
  btn.setAttribute('aria-pressed', String(on));
  btn.setAttribute('aria-label', t(on ? 'fullscreenExit' : 'fullscreen'));
  btn.title = t(on ? 'fullscreenExitTitle' : 'fullscreenTitle');
  // The viewport just changed height; re-measure so the page indicator
  // tracks the new midpoint. (Virtualization is driven by an
  // IntersectionObserver, which re-fires on its own after the resize.)
  requestAnimationFrame(updatePageIndicator);
}

function setZoom(scale) {
  const next = Math.min(4, Math.max(0.4, scale));
  if (next === app.scale) return;
  const ratio = next / app.scale;
  app.scale = next;
  $('zoom-label').textContent = Math.round(next * 100) + '%';
  for (const pv of app.pages) sizePageShell(pv);
  viewerContainer.scrollTop *= ratio;
  viewerContainer.scrollLeft *= ratio;
  for (const pv of app.pages) if (pv.visible) ensureRendered(pv);
}

let scrollRaf = 0;
function onScroll() {
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    updatePageIndicator();
  });
}

/**
 * Scroll so page n sits at the top of the view (clamped to the document), or
 * `within` CSS px further down it — where an outline entry's heading is.
 */
function goToPage(n, within = 0) {
  if (!app.pages.length) return;
  const num = Math.min(app.pages.length, Math.max(1, n));
  const pv = app.pages[num - 1];
  viewerContainer.scrollTop = Math.max(0, pv.container.offsetTop + within - 24);
  app.currentPageNum = num;
  updatePageIndicator();
}

function updatePageIndicator() {
  if (!app.pages.length) return;
  const mid = viewerContainer.scrollTop + viewerContainer.clientHeight / 2;
  let current = app.currentPageNum;
  for (const pv of app.pages) {
    const top = pv.container.offsetTop;
    if (top <= mid && mid < top + pv.container.offsetHeight) {
      current = pv.num;
      break;
    }
    if (top > mid) break;
  }
  app.currentPageNum = current;
  const input = $('page-input');
  // Don't overwrite a page number the user is in the middle of typing.
  if (document.activeElement !== input) input.value = current;
  input.max = app.pages.length;
  $('page-total').textContent = `/ ${app.pages.length}`;
}

// ---------------------------------------------------------------- undo

function undo() {
  if(!app.pdf){showDocumentRequired('Editing');return;}
  setMode('edit');
  const op = app.undoStack.pop();
  if (!op) return;

  // Bookmarks belong to the document, not to any page's annotation data.
  if (undoBookmarkOp(op)) return;

  // Page structure changes have no page data of their own, and undoing them
  // relayouts the list — handle before any page lookup.
  if (op.type === 'page-insert') {
    const pv = app.pages.find((v) => v.blank && v.blank.id === op.id);
    if (pv) {
      const i = app.doc.inserts.findIndex((b) => b.id === op.id);
      if (i >= 0) app.doc.inserts.splice(i, 1);
      delete app.doc.pages['b' + op.id];
      relayoutPreservingScroll(Math.max(0, pv.num - 1));
      scheduleSave();
    }
    return;
  }
  if(op.type==='source-page-delete'){
    app.doc.removedPages=(app.doc.removedPages||[]).filter(n=>n!==op.num);
    if(op.data)app.doc.pages[op.key]=op.data;
    relayoutPreservingScroll(op.at);searchDocumentOpened();scheduleSave();return;
  }
  if (op.type === 'page-delete') {
    app.doc.inserts ??= [];
    app.doc.inserts.splice(Math.min(op.at, app.doc.inserts.length), 0, op.blank);
    if (op.data) app.doc.pages['b' + op.blank.id] = op.data;
    const at = app.pages.findIndex((v) => v.blank && v.blank.id === op.blank.id);
    relayoutPreservingScroll(Math.max(0, at));
    scheduleSave();
    return;
  }

  if(op.type==='layout-apply'){for(const p of op.pages)app.doc.pages[p.key]=p.data;layoutPages();scheduleSave();return;}

  // Ops carry the page's stable key, not its view position: inserting a page
  // renumbers the view but must never redirect an undo to a different page.
  const key = op.key;
  const pd = app.pageData(key);
  const pv = app.pages.find((v) => v.key === key);
  switch (op.type) {
    case 'link-add':
      pd.links = pd.links.filter(link => link.id !== op.linkId);
      break;
    case 'link-remove':
      pd.links.splice(op.index, 0, op.link);
      break;
    case 'link-edit': {
      const index = pd.links.findIndex(link => link.id === op.link.id);
      if(index>=0) pd.links[index]=op.link;
      break;
    }
    case 'stroke-add': {
      const i = pd.strokes.findIndex((s) => s.id === op.strokeId);
      if (i >= 0) pd.strokes.splice(i, 1);
      break;
    }
    case 'stroke-remove':
      pd.strokes.splice(Math.min(op.index, pd.strokes.length), 0, op.stroke);
      break;
    case 'arrow-add': {
      const i = pd.arrows.findIndex((a) => a.id === op.arrowId);
      if (i >= 0) pd.arrows.splice(i, 1);
      break;
    }
    case 'arrow-remove':
      pd.arrows.splice(Math.min(op.index, pd.arrows.length), 0, op.arrow);
      break;
    case 'box-add': {
      const i = pd.boxes.findIndex((b) => b.id === op.boxId);
      if (i >= 0) pd.boxes.splice(i, 1);
      break;
    }
    case 'box-remove':
      pd.boxes.splice(Math.min(op.index, pd.boxes.length), 0, op.box);
      break;
    case 'image-add': {
      const i = pd.images.findIndex((im) => im.id === op.imageId);
      if (i >= 0) pd.images.splice(i, 1);
      break;
    }
    case 'image-remove':
      pd.images.push(op.image);
      break;
    case 'image-crop': {
      const i=pd.images.findIndex(im=>im.id===op.imageId);
      if(i>=0)pd.images.splice(i,1,op.image);
      break;
    }
    case 'highlight-add': {
      const i = pd.highlights.findIndex((h) => h.id === op.highlightId);
      if (i >= 0) pd.highlights.splice(i, 1);
      break;
    }
    case 'highlight-remove':
      pd.highlights.splice(
        Math.min(op.index, pd.highlights.length),
        0,
        op.highlight
      );
      break;
    case 'note-add': {
      const i = pd.notes.findIndex((n) => n.id === op.noteId);
      if (i >= 0) pd.notes.splice(i, 1);
      break;
    }
    case 'note-remove':
      pd.notes.push(op.note);
      // Undo restores a flowed note as a single record holding all of its
      // text, so let it redistribute across pages again.
      if (pv) reflowNote(app, pv, op.note);
      break;
  }
  if (pv && pv.rendered) {
    redrawInk(pv, app);
    redrawHighlights(pv, app);
    rebuildObjects(pv, app);
    renderCustomLinks(pv, app);
  }
  scheduleSave();
}

// ------------------------------------------------------------- autosave

let saveTimer = 0;

function scheduleSave() {
  // "Draft" = annotations autosaved to the browser (IndexedDB), distinct
  // from the Save button which bakes a real PDF file.
  $('save-state').textContent = t('savingDraft');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 500);
}

async function flushSave() {
  clearTimeout(saveTimer);
  if (!app.doc) return;
  try {
    await store.saveDoc(app.doc);
    $('save-state').textContent = app.sampleNotebook ? 'Sample changes kept for this session' : t('draftSaved');
  } catch (err) {
    console.error('Autosave failed:', err);
    $('save-state').textContent = t('draftSaveFailed');
  }
}

// ----------------------------------------------------------------- save

function rememberFileHandle(handle) {
  app.fileHandle = handle;
  // Persist only real handles (they clone into IndexedDB; test doubles
  // and polyfills would make the whole record un-storable).
  if (
    typeof FileSystemFileHandle !== 'undefined' &&
    handle instanceof FileSystemFileHandle &&
    app.doc
  ) {
    app.doc.fileHandle = handle;
    scheduleSave();
  }
}

/**
 * Resolve where to write: the known handle (re-requesting permission if it
 * lapsed), else a one-time "Save as" picker whose choice is remembered.
 * Returns null when the File System Access API is unavailable (caller falls
 * back to a download); throws AbortError when the user cancels the picker.
 */
async function resolveSaveHandle() {
  if (app.fileHandle) {
    const h = app.fileHandle;
    if (!h.queryPermission) return h;
    if ((await h.queryPermission({ mode: 'readwrite' })) === 'granted') return h;
    if ((await h.requestPermission({ mode: 'readwrite' })) === 'granted') return h;
    // Permission refused for the remembered file — offer a fresh pick.
  }
  if (!window.showSaveFilePicker) return null;
  const handle = await window.showSaveFilePicker({
    suggestedName: app.fileName,
    types: [{ description: 'PDF document', accept: { 'application/pdf': ['.pdf'] } }],
  });
  rememberFileHandle(handle);
  return handle;
}

function applyPageLayout(indices, layout) {
  commitActiveNote();
  const targets=indices.map(i=>app.pages[i]);
  if(targets.some(p=>!p))throw Error('A selected page no longer exists.');
  if(layout?.type==='screenshot')for(const pv of targets){
    const pd=app.pageData(pv.key);
    if(!pd.images.length || pd.strokes.length || pd.arrows.length || pd.boxes.length || pd.highlights.length || pd.links.some(link=>!link.id?.startsWith('timestamp-')) || pd.notes.some(n=>!n.id?.startsWith('caption-')))
      throw Error('Screenshot layout needs an inserted image and no existing handwritten notes, typed notes or links (page '+pv.num+').');
  }
  const before=targets.map(p=>({key:p.key,data:structuredClone(app.pageData(p.key))}));
  for(const pv of targets){
    const pd=app.pageData(pv.key);
    if(!layout){delete pd.layout;continue;}
    pd.layout=structuredClone(layout);
    pd.mL=Math.max(pd.mL || 0,layout.mL);pd.mR=Math.max(pd.mR || 0,layout.mR);
    if(layout.type==='screenshot'){
      const n=pd.images.length;
      pd.images.forEach((im,i)=>{
        const ratio=im.h/im.w;
        const w=Math.min((pv.baseW-48)/n, pv.baseH*.48/ratio);
        const [cx,cy]=pv.pdfViewport.convertToPdfPoint((24+(pv.baseW-48)*(i+.5)/n)*app.scale,pv.baseH*.3*app.scale);
        im.cx=cx;im.cy=cy;im.w=w;im.h=w*ratio;
      });
    }
  }
  app.pushUndo({type:'layout-apply',pages:before});layoutPages();scheduleSave();
}

async function saveProject() {
  if (!app.pdf) { showDocumentRequired('Editable projects'); return; }
  if (!await requireProjectPro()) return;
  if (videoNotebook?.busy() || !$('export-overlay').hidden) return;
  let handle = app.projectHandle;
  try {
    if (!handle && window.showSaveFilePicker) handle = await window.showSaveFilePicker({
      suggestedName: app.fileName.replace(/\.pdf$/i, '') + '.sidepdf',
      types: [{description:'Editable SidePDF project', accept:{'application/octet-stream':['.sidepdf']}}],
    });
    commitActiveNote();
    $('export-status').textContent = 'Saving editable project…';
    $('export-overlay').hidden = false;
    const blob = await encodeProject({ pdf:app.originalBytes, doc:app.doc, name:app.fileName,
      imageBlob:id => store.getImageBlob(app.fingerprint, id) });
    if (handle) {
      const writable = await handle.createWritable();
      try { await writable.write(blob); await writable.close(); }
      catch (err) { await writable.abort().catch(() => {}); throw err; }
      app.projectHandle = handle;
    } else {
      const url = URL.createObjectURL(blob), link = document.createElement('a');
      link.href = url; link.download = app.fileName.replace(/\.pdf$/i, '') + '.sidepdf'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
    app.doc.editableProject = true;
    await store.saveDoc(app.doc);
    $('save-state').textContent = 'Project saved · PDF exports remain editable here';
  } catch (err) {
    if (err.name !== 'AbortError') alert('Could not save project: ' + err.message);
  } finally { $('export-overlay').hidden = true; $('export-status').textContent = t('savingPdf'); }
}

async function savePdf() {
  if (videoNotebook?.busy()) return;
  if(!app.pdf){showDocumentRequired('Saving');return;}
  if (!$('export-overlay').hidden) return;
  commitActiveNote();
  // Before the picker and before any writing: an encrypted PDF cannot be
  // saved correctly, and an in-place save would overwrite the original with
  // a file that no longer opens. The draft is untouched either way.
  if (app.restricted) {
    alert(t('saveRestricted'));
    return;
  }

  // Typed notes are baked with the embedded Noto Sans subset, which covers
  // Latin, Greek, Cyrillic and Vietnamese but not CJK, Arabic, Devanagari or
  // Thai. Those characters become "?" in the file. Warn BEFORE writing —
  // an in-place save overwrites the original, so telling the user afterwards
  // would be telling them about damage already done.
  const gap = scanNotes(app.doc.pages);
  if (gap.noteCount) {
    const sample = gap.chars.slice(0, 12).join(' ');
    const ok = confirm(
      t('exportCharWarning', [
        String(gap.noteCount),
        gap.scripts.join(', '),
        sample,
      ])
    );
    if (!ok) return;
  }

  // Resolve the destination FIRST, while the click's user activation is
  // fresh — permission prompts and pickers refuse stale activations, and
  // the worker run below can outlive one.
  let handle = null;
  try {
    handle = await resolveSaveHandle();
  } catch (err) {
    if (err && err.name === 'AbortError') return; // user cancelled Save
    console.warn('Save picker unavailable, falling back to download:', err);
  }
  const overlay = $('export-overlay');
  overlay.hidden = false;
  try {
    // Where each page ends up in the SAVED document. Inserted blanks shift
    // everything after them, so map annotation key -> final 0-based index
    // from the view order rather than assuming key N is index N-1.
    const order = viewOrder();
    const finalIndex = new Map();
    const blanks = [];
    order.forEach((slot, i) => {
      if (slot.page) {
        finalIndex.set(String(slot.page.pageNumber), i);
      } else {
        finalIndex.set('b' + slot.blank.id, i);
        blanks.push({ index: i, w: slot.blank.w, h: slot.blank.h });
      }
    });

    const pagesPayload = [];
    const transfers = [];
    for (const [numStr, pd] of Object.entries(app.doc.pages)) {
      const pageIndex = finalIndex.get(numStr);
      // A record whose page no longer exists — a blank the user deleted, or
      // a key from a document with more pages — has nowhere to be drawn.
      if (pageIndex === undefined) continue;
      const mL = pd.mL || 0;
      const mR = pd.mR || 0;
      const empty =
        !pd.strokes.length &&
        !pd.arrows.length &&
        !pd.boxes.length &&
        !pd.images.length &&
        !pd.highlights.length &&
        !pd.notes.length &&
        !(pd.links || []).length;
      if (!mL && !mR && empty && !pd.layout) continue;
      const images = [];
      for (const im of pd.images) {
        const blob = await store.getImageBlob(app.fingerprint, im.id);
        if (!blob) continue;
        const bytes = await blob.arrayBuffer();
        transfers.push(bytes);
        images.push({ bytes, mime: blob.type, cx: im.cx, cy: im.cy, w: im.w, h: im.h });
      }
      pagesPayload.push({
        pageIndex,
        layout:pd.layout,
        mL,
        mR,
        strokes: pd.strokes,
        arrows: pd.arrows,
        boxes: pd.boxes,
        highlights: pd.highlights,
        notes: pd.notes,
        links: pd.links || [],
        images,
      });
    }

    const bytes = app.originalBytes.slice().buffer;
    transfers.push(bytes);

    const worker = new Worker(new URL('./export-worker.js', import.meta.url), {
      type: 'module',
    });
    const result = await new Promise((resolve, reject) => {
      worker.onmessage = (e) => resolve(e.data);
      worker.onerror = (e) => reject(new Error(e.message || 'Worker error'));
      worker.postMessage(
        { bytes, pages: pagesPayload, blanks, removedPages:app.doc.removedPages||[], bookmarks: bookmarksPayload(finalIndex) },
        transfers
      );
    });
    worker.terminate();
    if (!result.ok) {
      const err = new Error(result.error);
      err.code = result.code;
      err.stage = result.stage;
      err.workerStack = result.stack;
      throw err;
    }

    const blob = new Blob([result.bytes], { type: 'application/pdf' });
    if (handle) {
      // Overwrite the same file every save — no new copies.
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      // The file is on disk from here on, so nothing below may report the
      // save as failed. Commit: reload the baked file so what was just saved
      // is flattened page content and no longer editable in this session.
      $('save-state').textContent = t('savedTo', [handle.name || app.fileName]);
      // The file exists on disk from here. Celebrate before the commit
      // reload: reloadBakedFile() only rebuilds the page list, so the
      // canvas (appended to <body>) survives and keeps animating.
      celebrateFirstSave();
      askAfterFirstSave(); // 5s later, once the confetti has had its moment
      try {
        if (app.doc.editableProject || app.doc.blankPdf) {
          // Keep the editable draft for projects and PDFs created in SidePDF.
          // Each export starts from the same pristine PDF.
          await store.saveDoc(app.doc);
        } else await reloadBakedFile(result.bytes, handle);
      } catch (err) {
        // Saved fine; only the post-save reload failed. Say so honestly
        // rather than claiming the save failed.
        console.error('Saved, but reloading the baked file failed:', err);
        $('save-state').textContent = t('savedReload');
      }
    } else {
      // No File System Access API: classic download fallback.
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = app.doc.blankPdf ? app.fileName : app.fileName.replace(/\.pdf$/i, '') + '-annotated.pdf';
      a.click();
      celebrateFirstSave();
      askAfterFirstSave();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }
  } catch (err) {
    // Everything support needs is in this one console line.
    console.error('Save failed:', err, err.stage ? `at: ${err.stage}` : '', err.workerStack || '');
    alert(err.code === 'encrypted' ? t('saveRestricted') : t('saveFailed', [err.message]));
  } finally {
    overlay.hidden = true;
  }
}

main();
