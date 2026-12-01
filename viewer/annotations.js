import { ruledRegionAt } from './page-layouts.js';
import {croppedImagePlacement} from './image-crop.js';
import {openImageCrop} from './image-crop-ui.js';
// Interaction layer: pressure-aware ink on a per-page overlay canvas, a
// stroke-level eraser, and drag/drop + paste images that can be moved and
// resized. All committed geometry is stored in PDF user-space points (see
// coords.js) so it is zoom-independent and export-ready.

import { cssToPdf, pdfToCss, cssLenToPdf, pdfLenToCss } from './coords.js';
import {
  strokeOutline,
  outlineToSvgPath,
  arrowGeometry,
  NOTE_LINE_HEIGHT,
  NOTE_BASELINE,
  NOTE_FONT_CSS,
} from './ink.js';
import * as store from './store.js';
import { t } from './i18n.js';

const r2 = (n) => Math.round(n * 100) / 100;
const uid = () =>
  crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;

const objectUrls = new Map(); // imageId -> blob object URL (session cache)

/**
 * Revoke cached blob URLs. Each one pins its whole Blob in memory for the
 * life of the tab, so they must be released when the document changes (or
 * when an image is deleted) rather than accumulating.
 */
export function releaseImageUrls(keepIds) {
  const keep = keepIds ? new Set(keepIds) : null;
  for (const [id, url] of objectUrls) {
    if (keep && keep.has(id)) continue;
    URL.revokeObjectURL(url);
    objectUrls.delete(id);
  }
}

const DEFAULT_NOTE_W_PT = 220; // default text-note content width, PDF points
const MIN_NOTE_W_CSS = 44; // minimum on-screen box width
const GRIP_PAD_CSS = 20; // room for the move grip, which sits left of the box
const HANDLE_PAD_CSS = 10; // room for the width handle, right of the box
const MIN_NOTE_ONPAGE_CSS = 34; // keep at least this much of a note on-page

function pageData(app, pv) {
  return app.pageData(pv.key);
}

/**
 * Image files on a clipboard. Copied image DATA arrives as items; image
 * FILES copied in the OS file manager arrive in `files` — accept both.
 */
function imageFilesFromClipboard(dt) {
  if (!dt) return [];
  const fromItems = [...(dt.items || [])]
    .filter((i) => i.type.startsWith('image/'))
    .map((i) => i.getAsFile())
    .filter(Boolean);
  if (fromItems.length) return fromItems;
  return [...(dt.files || [])].filter((f) => f.type.startsWith('image/'));
}

// ------------------------------------------------------------------ ink

export function redrawInk(pv, app) {
  const ctx = pv.inkCanvas.getContext('2d');
  clearCanvas(ctx, pv.inkCanvas);
  const pd = app.doc.pages[pv.key];
  if (!pd) return;
  for (const s of pd.strokes) {
    paintStroke(ctx, pv, s.points, s.size, s.color, s.sim, true);
  }
  // Arrows and boxes share the ink layer (above images, below notes).
  for (const a of pd.arrows || []) {
    const [x1, y1] = pdfToCss(pv.viewport, a.x1, a.y1);
    const [x2, y2] = pdfToCss(pv.viewport, a.x2, a.y2);
    paintArrow(ctx, x1, y1, x2, y2, pdfLenToCss(pv.viewport, a.size), a.color);
  }
  for (const b of pd.boxes || []) {
    // Stored as an axis-aligned rect in PDF space; convert opposite corners
    // so it stays correct at any zoom and on rotated pages.
    const [ax, ay] = pdfToCss(pv.viewport, b.x, b.y);
    const [bx, by] = pdfToCss(pv.viewport, b.x + b.w, b.y + b.h);
    paintBox(ctx, ax, ay, bx, by, pdfLenToCss(pv.viewport, b.size), b.color);
  }
}

/** Draw one hollow box (outline only — the middle stays transparent). */
function paintBox(ctx, x1, y1, x2, y2, cssSize, color) {
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  const w = Math.abs(x2 - x1);
  const h = Math.abs(y2 - y1);
  if (w < 0.5 || h < 0.5) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = cssSize;
  ctx.lineJoin = 'miter';
  ctx.strokeRect(x, y, w, h); // no fill: interior shows the page through
  ctx.restore();
}

/** Draw one arrow (shaft + filled head) in CSS-pixel coordinates. */
function paintArrow(ctx, x1, y1, x2, y2, cssSize, color) {
  const geo = arrowGeometry(x1, y1, x2, y2, cssSize);
  if (!geo) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = cssSize;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(geo.base[0], geo.base[1]);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(geo.head[0][0], geo.head[0][1]);
  ctx.lineTo(geo.head[1][0], geo.head[1][1]);
  ctx.lineTo(geo.head[2][0], geo.head[2][1]);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * The live canvas carries only the in-flight stroke, so its backing store is
 * allocated on pointerdown and freed on release — at full page size and high
 * zoom it would otherwise sit idle holding tens of megabytes. The scale comes
 * from pv.overlayScale, which viewer.js caps against a pixel budget.
 */
function armLive(pv) {
  const c = pv.liveCanvas;
  if (c.width) return; // already armed
  const s = pv.overlayScale || 1;
  c.width = Math.round(pv.container.clientWidth * s);
  c.height = Math.round(pv.container.clientHeight * s);
  c.getContext('2d').setTransform(s, 0, 0, s, 0, 0);
}

function releaseLive(pv) {
  pv.liveCanvas.width = 0;
  pv.liveCanvas.height = 0;
}

function clearCanvas(ctx, canvas) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
}

/**
 * Paint one stroke. `points` are either PDF points (fromPdf=true, converted
 * through the viewport) or raw CSS points for the in-progress live stroke.
 */
function paintStroke(ctx, pv, points, size, color, sim, fromPdf) {
  let cssPts = points;
  let cssSize = size;
  if (fromPdf) {
    cssPts = points.map(([x, y, p]) => {
      const [cx, cy] = pdfToCss(pv.viewport, x, y);
      return [cx, cy, p];
    });
    cssSize = pdfLenToCss(pv.viewport, size);
  }
  const outline = strokeOutline(cssPts, cssSize, sim);
  if (!outline.length) return;
  ctx.fillStyle = color;
  ctx.fill(new Path2D(outlineToSvgPath(outline)));
}

// ------------------------------------------------------------ highlights

export function redrawHighlights(pv, app) {
  const ctx = pv.highlightCanvas.getContext('2d');
  clearCanvas(ctx, pv.highlightCanvas);
  const pd = app.doc.pages[pv.key];
  if (!pd || !pd.highlights) return;
  for (const hl of pd.highlights) {
    // One fill per highlight: rects of the same highlight never darken each
    // other where they overlap (the canvas itself is multiply-blended).
    const path = new Path2D();
    for (const [x, y, w, h] of hl.rects) {
      const [ax, ay] = pdfToCss(pv.viewport, x, y);
      const [bx, by] = pdfToCss(pv.viewport, x + w, y + h);
      path.rect(
        Math.min(ax, bx),
        Math.min(ay, by),
        Math.abs(bx - ax),
        Math.abs(by - ay)
      );
    }
    ctx.fillStyle = hl.color;
    ctx.fill(path);
  }
}

/** Merge selection client-rects into one rect per text line (CSS space). */
function mergeLineRects(rects) {
  const lines = [];
  for (const r of [...rects].sort((a, b) => a.y - b.y)) {
    const cy = r.y + r.h / 2;
    const line = lines.find(
      (L) => Math.abs(L.cy - cy) < Math.max(L.h, r.h) * 0.6
    );
    if (line) {
      line.rects.push(r);
      line.h = Math.max(line.h, r.h);
    } else {
      lines.push({ cy, h: r.h, rects: [r] });
    }
  }
  return lines.flatMap((L) => {
    const sorted = L.rects.sort((a, b) => a.x - b.x);
    const out = [];
    for (const r of sorted) {
      const last = out[out.length - 1];
      if (last && r.x <= last.x + last.w + 4) {
        last.w = Math.max(last.x + last.w, r.x + r.w) - last.x;
        last.y = Math.min(last.y, r.y);
        last.h = Math.max(last.y + last.h, r.y + r.h) - last.y;
      } else {
        out.push({ ...r });
      }
    }
    return out;
  });
}

/** Turn the current text selection into stored highlights (per page). */
function captureHighlight(app) {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return;
  const clientRects = [...sel.getRangeAt(0).getClientRects()].filter(
    (r) => r.width > 1 && r.height > 1
  );
  if (!clientRects.length) return;
  let captured = false;
  for (const pv of app.pages) {
    if (!pv.rendered) continue;
    const cont = pv.container.getBoundingClientRect();
    const local = clientRects
      .filter(
        (r) =>
          r.left >= cont.left - 1 &&
          r.right <= cont.right + 1 &&
          r.top >= cont.top - 1 &&
          r.bottom <= cont.bottom + 1
      )
      .map((r) => ({
        x: r.left - cont.left,
        y: r.top - cont.top,
        w: r.width,
        h: r.height,
      }));
    if (!local.length) continue;
    const rects = mergeLineRects(local).map(({ x, y, w, h }) => {
      const [ax, ay] = cssToPdf(pv.viewport, x, y);
      const [bx, by] = cssToPdf(pv.viewport, x + w, y + h);
      return [
        r2(Math.min(ax, bx)),
        r2(Math.min(ay, by)),
        r2(Math.abs(bx - ax)),
        r2(Math.abs(by - ay)),
      ];
    });
    const hl = { id: uid(), color: app.highlightColor, rects };
    app.pageData(pv.num).highlights.push(hl);
    app.pushUndo({ type: 'highlight-add', key: pv.key, highlightId: hl.id });
    redrawHighlights(pv, app);
    captured = true;
  }
  if (captured) {
    sel.removeAllRanges();
    app.scheduleSave();
  }
}

// ------------------------------------------------------------------ ink

export function attachPageInteraction(pv, app) {
  attachNoteCreation(pv, app);
  const canvas = pv.liveCanvas;
  let active = null; // { erase } | { arrow, x1, y1, x2, y2 } | { pts, ... }
  let raf = 0;

  const clampX = (v) => Math.min(Math.max(v, 0), pv.container.clientWidth);
  const clampY = (v) => Math.min(Math.max(v, 0), pv.container.clientHeight);

  const addPoint = (ev) => {
    active.pts.push([clampX(ev.offsetX), clampY(ev.offsetY), ev.pressure || 0.5]);
  };

  const renderLive = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!active || active.erase) return;
      const ctx = canvas.getContext('2d');
      clearCanvas(ctx, canvas);
      if (active.arrow) {
        paintArrow(ctx, active.x1, active.y1, active.x2, active.y2, active.cssSize, active.color);
      } else if (active.box) {
        paintBox(ctx, active.x1, active.y1, active.x2, active.y2, active.cssSize, active.color);
      } else {
        paintStroke(ctx, pv, active.pts, active.cssSize, active.color, active.sim, false);
      }
    });
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (app.mode==='view' || app.tool==='link' || !pv.rendered || e.button !== 0) return;
    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* some stylus drivers report pointer ids capture rejects */
    }
    armLive(pv); // allocate the scratch canvas for this gesture only
    // A stylus eraser end (buttons bit 32) erases regardless of active tool.
    const erase =
      app.tool === 'eraser' ||
      (e.pointerType === 'pen' && (e.buttons & 32) !== 0);
    if (erase) {
      active = { erase: true };
      eraseAt(pv, app, e.offsetX, e.offsetY);
      return;
    }
    if (app.tool === 'arrow' || app.tool === 'box') {
      const x = clampX(e.offsetX);
      const y = clampY(e.offsetY);
      active = {
        [app.tool]: true, // `arrow` or `box`
        x1: x,
        y1: y,
        x2: x,
        y2: y,
        color: app.penColor,
        cssSize: pdfLenToCss(pv.viewport, app.penSize),
      };
      return;
    }
    active = {
      erase: false,
      pts: [],
      color: app.penColor,
      sim: e.pointerType !== 'pen', // simulate pressure for mouse/touch
      cssSize: pdfLenToCss(pv.viewport, app.penSize),
    };
    addPoint(e);
    renderLive();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!active) return;
    if (active.erase) {
      eraseAt(pv, app, e.offsetX, e.offsetY);
      return;
    }
    if (active.arrow || active.box) {
      active.x2 = clampX(e.offsetX);
      active.y2 = clampY(e.offsetY);
      // Shift constrains a box to a perfect square.
      if (active.box && e.shiftKey) {
        const side = Math.min(
          Math.abs(active.x2 - active.x1),
          Math.abs(active.y2 - active.y1)
        );
        active.x2 = active.x1 + Math.sign(active.x2 - active.x1) * side;
        active.y2 = active.y1 + Math.sign(active.y2 - active.y1) * side;
      }
      renderLive();
      return;
    }
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of events.length ? events : [e]) addPoint(ev);
    renderLive();
  });

  const finish = () => {
    if (!active) return;
    const a = active;
    active = null;
    if (a.erase) return;
    if (a.arrow || a.box) {
      releaseLive(pv);
      if (a.arrow) commitArrow(pv, app, a);
      else commitBox(pv, app, a);
      return;
    }
    if (!a.pts.length) return;
    const pd = pageData(app, pv);
    const record = {
      id: uid(),
      color: a.color,
      size: app.penSize, // PDF points
      sim: a.sim,
      points: a.pts.map(([x, y, p]) => {
        const [px, py] = cssToPdf(pv.viewport, x, y);
        return [r2(px), r2(py), Math.round(p * 1000) / 1000];
      }),
    };
    pd.strokes.push(record);
    app.pushUndo({ type: 'stroke-add', key: pv.key, strokeId: record.id });
    releaseLive(pv);
    redrawInk(pv, app);
    app.scheduleSave();
  };
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);
}

function commitArrow(pv, app, a) {
  // Ignore accidental taps (a real arrow needs a drag).
  if (Math.hypot(a.x2 - a.x1, a.y2 - a.y1) < 6) return;
  const [x1, y1] = cssToPdf(pv.viewport, a.x1, a.y1);
  const [x2, y2] = cssToPdf(pv.viewport, a.x2, a.y2);
  const rec = {
    id: uid(),
    color: a.color,
    size: app.penSize, // PDF points
    x1: r2(x1),
    y1: r2(y1),
    x2: r2(x2),
    y2: r2(y2),
  };
  pageData(app, pv).arrows.push(rec);
  app.pushUndo({ type: 'arrow-add', key: pv.key, arrowId: rec.id });
  redrawInk(pv, app);
  app.scheduleSave();
}

function commitBox(pv, app, a) {
  // Ignore accidental taps (a real box needs a drag).
  if (Math.abs(a.x2 - a.x1) < 6 || Math.abs(a.y2 - a.y1) < 6) return;
  // Normalise to a bottom-left origin plus size in PDF space. Page rotation
  // is always a multiple of 90°, so a screen-aligned box stays axis-aligned
  // in user space and needs no rotation at export.
  const [ax, ay] = cssToPdf(pv.viewport, a.x1, a.y1);
  const [bx, by] = cssToPdf(pv.viewport, a.x2, a.y2);
  const rec = {
    id: uid(),
    color: a.color,
    size: app.penSize, // border width in PDF points
    x: r2(Math.min(ax, bx)),
    y: r2(Math.min(ay, by)),
    w: r2(Math.abs(bx - ax)),
    h: r2(Math.abs(by - ay)),
  };
  pageData(app, pv).boxes.push(rec);
  app.pushUndo({ type: 'box-add', key: pv.key, boxId: rec.id });
  redrawInk(pv, app);
  app.scheduleSave();
}

/** Squared distance from point p to segment ab (all in PDF points). */
function distSqToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq
    ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / lenSq))
    : 0;
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return (px - cx) ** 2 + (py - cy) ** 2;
}

function eraseAt(pv, app, cssX, cssY) {
  const pd = app.doc.pages[pv.key];
  if (
    !pd ||
    (!pd.strokes.length &&
      !(pd.highlights || []).length &&
      !(pd.arrows || []).length &&
      !(pd.boxes || []).length)
  ) {
    return;
  }
  const [px, py] = cssToPdf(pv.viewport, cssX, cssY);
  const radius = cssLenToPdf(pv.viewport, 8);
  let removed = false;

  const hls = pd.highlights || [];
  let removedHighlight = false;
  for (let i = hls.length - 1; i >= 0; i--) {
    const hit = hls[i].rects.some(
      ([x, y, w, h]) =>
        px >= x - radius &&
        px <= x + w + radius &&
        py >= y - radius &&
        py <= y + h + radius
    );
    if (hit) {
      app.pushUndo({
        type: 'highlight-remove',
        key: pv.key,
        highlight: hls[i],
        index: i,
      });
      hls.splice(i, 1);
      removedHighlight = true;
    }
  }
  if (removedHighlight) {
    redrawHighlights(pv, app);
    app.scheduleSave();
  }
  for (let i = pd.strokes.length - 1; i >= 0; i--) {
    const s = pd.strokes[i];
    const hitSq = (radius + s.size / 2) ** 2;
    // Segment-based test: fast strokes have sparse samples, so a
    // points-only test would leave the middle of straight runs unhittable.
    const hit = s.points.some(([x, y], j) => {
      if (j === 0) {
        return s.points.length === 1 && (x - px) ** 2 + (y - py) ** 2 <= hitSq;
      }
      const [x0, y0] = s.points[j - 1];
      return distSqToSegment(px, py, x0, y0, x, y) <= hitSq;
    });
    if (hit) {
      app.pushUndo({ type: 'stroke-remove', key: pv.key, stroke: s, index: i });
      pd.strokes.splice(i, 1);
      removed = true;
    }
  }
  const arrows = pd.arrows || [];
  for (let i = arrows.length - 1; i >= 0; i--) {
    const a = arrows[i];
    const hitSq = (radius + a.size / 2) ** 2;
    if (distSqToSegment(px, py, a.x1, a.y1, a.x2, a.y2) <= hitSq) {
      app.pushUndo({ type: 'arrow-remove', key: pv.key, arrow: a, index: i });
      arrows.splice(i, 1);
      removed = true;
    }
  }
  const boxes = pd.boxes || [];
  for (let i = boxes.length - 1; i >= 0; i--) {
    const b = boxes[i];
    const hitSq = (radius + b.size / 2) ** 2;
    // Only the outline is erasable — the hollow middle is not part of it.
    const x2 = b.x + b.w;
    const y2 = b.y + b.h;
    const onEdge =
      distSqToSegment(px, py, b.x, b.y, x2, b.y) <= hitSq ||
      distSqToSegment(px, py, x2, b.y, x2, y2) <= hitSq ||
      distSqToSegment(px, py, x2, y2, b.x, y2) <= hitSq ||
      distSqToSegment(px, py, b.x, y2, b.x, b.y) <= hitSq;
    if (onEdge) {
      app.pushUndo({ type: 'box-remove', key: pv.key, box: b, index: i });
      boxes.splice(i, 1);
      removed = true;
    }
  }
  if (removed) {
    redrawInk(pv, app);
    app.scheduleSave();
  }
}

// --------------------------------------------------------------- images

export function initGlobalAnnotationListeners(app) {
  window.addEventListener('dragover', (e) => e.preventDefault());

  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    const files = [...(e.dataTransfer?.files || [])].filter((f) =>
      f.type.startsWith('image/')
    );
    if (!files.length || !app.pdf) return;
    app.setMode?.('edit');
    const pv = pageAtPoint(app, e.clientX, e.clientY) || currentPage(app);
    if (!pv || !pv.rendered) return;
    const rect = pv.container.getBoundingClientRect();
    let x = e.clientX - rect.left;
    let y = e.clientY - rect.top;
    let last = null;
    for (const f of files) {
      last = (await addImage(pv, app, f, x, y)) || last;
      x += 24;
      y += 24;
    }
    if (last) armInsertedImage(app, pv, last);
  });

  window.addEventListener('paste', (e) => {
    // Notes handle their own paste (see createNoteEl) so an image pasted
    // while typing still lands on the page rather than inside the text box.
    if (!app.pdf || e.target.isContentEditable) return;
    const files = imageFilesFromClipboard(e.clipboardData);
    if (files.length) insertImageFiles(app, files);
  });

  // Tap anywhere outside an image/note (and outside the note toolbar) clears
  // the selection and dismisses the note toolbar.
  document.addEventListener('pointerdown', (e) => {
    const keep = e.target.closest &&
      e.target.closest('.annot-image, .annot-note, .note-toolbar');
    if (!keep) {
      for (const el of document.querySelectorAll(
        '.annot-image.selected, .annot-note.selected'
      )) {
        el.classList.remove('selected');
      }
      clearActiveNote(true);
    }
  });

  // Keep the note toolbar pinned to its note as the workspace scrolls/resizes.
  const scroller = document.getElementById('viewer-container');
  if (scroller) {
    scroller.addEventListener(
      'scroll',
      () => activeNote && positionNoteToolbar(),
      { passive: true }
    );
  }
  window.addEventListener('resize', () => activeNote && positionNoteToolbar());

  // Highlighter: a finished text selection becomes a highlight. The
  // setTimeout lets the browser finalize the selection after pointerup.
  document.addEventListener('pointerup', () => {
    if (app.mode==='view' || app.tool !== 'highlight') return;
    setTimeout(() => captureHighlight(app), 0);
  });
}

/**
 * Insert image files onto the current page, centered on its visible portion
 * (staggered when there are several). Shared by the toolbar "Add image…"
 * picker and the paste handler.
 */
export async function insertImageFiles(app, files) {
  if(files.length)app.setMode?.('edit');
  const pv = currentPage(app);
  if (!pv || !pv.rendered) return;
  const cont = pv.container.getBoundingClientRect();
  const scroller = pv.container.closest('#viewer-container');
  const view = scroller
    ? scroller.getBoundingClientRect()
    : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  const L = Math.max(cont.left, view.left);
  const R = Math.min(cont.right, view.right);
  const T = Math.max(cont.top, view.top);
  const B = Math.min(cont.bottom, view.bottom);
  let x = R > L ? (L + R) / 2 - cont.left : pv.container.clientWidth / 2;
  let y = B > T ? (T + B) / 2 - cont.top : pv.container.clientHeight / 2;
  let last = null;
  for (const f of files) {
    if (!f.type.startsWith('image/')) continue;
    last = (await addImage(pv, app, f, x, y)) || last;
    x += 24;
    y += 24;
  }
  if (last) armInsertedImage(app, pv, last);
}

function pageAtPoint(app, clientX, clientY) {
  const hit = document
    .elementsFromPoint(clientX, clientY)
    .find((el) => el.classList && el.classList.contains('page-container'));
  return hit ? app.pages[+hit.dataset.page - 1] : null;
}

function currentPage(app) {
  return app.pages[app.currentPageNum - 1];
}

/** pdf-lib can only embed PNG/JPEG; re-encode anything else to PNG. */
async function normalizeImage(blob) {
  if (blob.type === 'image/png' || blob.type === 'image/jpeg') return blob;
  const bmp = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bmp.width, bmp.height);
  canvas.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close();
  return canvas.convertToBlob({ type: 'image/png' });
}

async function addImage(pv, app, file, cssX, cssY) {
  let blob;
  try {
    blob = await normalizeImage(file);
  } catch (err) {
    console.error('Could not read dropped image:', err);
    return;
  }
  const bmp = await createImageBitmap(blob);
  // Treat image pixels as 96dpi: px * 72/96 = PDF points.
  let w = bmp.width * 0.75;
  let h = bmp.height * 0.75;
  bmp.close();
  const pd = pageData(app, pv);
  // Half the page's *current* total width, margins included — `stretch` was
  // the old single-margin multiplier and no longer exists on the record, so
  // reading it capped every insert at half a bare page however wide the
  // margins were.
  const maxW = pv.baseW * (1 + (pd.mL || 0) + (pd.mR || 0)) * 0.5;
  const maxH = pv.baseH * 0.9;
  if (w > maxW) {
    h *= maxW / w;
    w = maxW;
  }
  if (h > maxH) {
    w *= maxH / h;
    h = maxH;
  }
  const [cx, cy] = cssToPdf(pv.viewport, cssX, cssY);
  const im = { id: uid(), cx: r2(cx), cy: r2(cy), w: r2(w), h: r2(h) };

  await store.saveImageBlob(app.fingerprint, im.id, blob);
  objectUrls.set(im.id, URL.createObjectURL(blob));
  pd.images.push(im);
  app.pushUndo({ type: 'image-add', key: pv.key, imageId: im.id });
  rebuildImages(pv, app); // leaves any focused note (and its caret) intact
  app.scheduleSave();
  return im.id;
}

/**
 * Hand the user a freshly inserted image ready to place.
 *
 * Every tool other than pan swallows the pointer before it reaches an image:
 * pen/arrow/box/eraser sit under the live canvas, and text turns a click into
 * a new note. So an image inserted in those tools can't be moved or resized —
 * the drag and the corner handle are simply unreachable. Switching to pan and
 * selecting the image makes its controls live immediately.
 */
function armInsertedImage(app, pv, imageId) {
  if (app.tool !== 'pan') app.setTool('pan');
  if (!imageId) return;
  const el = pv.imageLayer.querySelector(
    `.annot-image[data-image-id="${imageId}"]`
  );
  if (el) el.classList.add('selected');
}

export function rebuildObjects(pv, app) {
  rebuildImages(pv, app);
  rebuildNotes(pv, app);
}

/**
 * Rebuild only the image layer. Kept separate because recreating the note
 * elements destroys whichever one has focus — inserting an image while the
 * user is typing would otherwise throw away their caret mid-sentence.
 */
export function rebuildImages(pv, app) {
  pv.imageLayer.textContent = '';
  const pd = app.doc.pages[pv.key];
  if (!pd) return;
  for (const im of pd.images || []) {
    pv.imageLayer.appendChild(createImageEl(pv, app, im));
  }
}

function rebuildNotes(pv, app) {
  // The note els are about to be recreated; drop the toolbar's stale target
  // (without deleting an in-progress empty note).
  if (activeNote && activeNote.pv === pv) clearActiveNote(false);
  pv.noteLayer.textContent = '';
  const pd = app.doc.pages[pv.key];
  if (!pd) return;
  for (const note of pd.notes || []) {
    pv.noteLayer.appendChild(createNoteEl(pv, app, note));
  }
}

function createImageEl(pv, app, im) {
  const el = document.createElement('div');
  el.className = 'annot-image';
  el.dataset.imageId = im.id;

  const [ccx, ccy] = pdfToCss(pv.viewport, im.cx, im.cy);
  const w = pdfLenToCss(pv.viewport, im.w);
  const h = pdfLenToCss(pv.viewport, im.h);
  el.style.left = ccx - w / 2 + 'px';
  el.style.top = ccy - h / 2 + 'px';
  el.style.width = w + 'px';
  el.style.height = h + 'px';

  const img = document.createElement('img');
  const cached = objectUrls.get(im.id);
  if (cached) {
    img.src = cached;
  } else {
    store.getImageBlob(app.fingerprint, im.id).then((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      objectUrls.set(im.id, url);
      img.src = url;
    });
  }

  const del = document.createElement('div');
  del.className = 'img-del';
  del.textContent = '×';
  del.title = t('removeImage');
  del.addEventListener('click', () => {
    const pd = pageData(app, pv);
    const i = pd.images.findIndex((x) => x.id === im.id);
    if (i >= 0) {
      app.pushUndo({ type: 'image-remove', key: pv.key, image: pd.images[i] });
      pd.images.splice(i, 1);
    }
    rebuildImages(pv, app);
    app.scheduleSave();
  });

  const crop = document.createElement('button');
  crop.type='button';crop.className='img-crop';crop.title='Crop image';crop.setAttribute('aria-label','Crop image');
  crop.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3v15h15M3 6h15v15"/></svg><span>Crop</span>';
  crop.addEventListener('pointerdown',event=>event.stopPropagation());
  crop.addEventListener('click',async event=>{
    event.stopPropagation();if(app.mode==='view' || crop.disabled)return;
    crop.disabled=true;
    try{await cropPageImage(pv,app,im);}catch(err){alert(err.message || 'Could not open this image for cropping.');}
    finally{crop.disabled=false;}
  });

  const handle = document.createElement('div');
  handle.className = 'img-handle';

  let mode = null; // { resize, startX, startY, left, top, w, h }
  el.addEventListener('pointerdown', (e) => {
    if (app.mode==='view' || e.target === del || e.target.closest('.img-crop') || e.button !== 0) return;
    // In text mode the click bubbles to the container and creates a note on
    // top of the image instead of dragging it.
    if (app.tool === 'text') return;
    e.preventDefault();
    e.stopPropagation();
    el.classList.add('selected');
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* see canvas handler */
    }
    mode = {
      resize: e.target === handle,
      startX: e.clientX,
      startY: e.clientY,
      left: el.offsetLeft,
      top: el.offsetTop,
      w: el.offsetWidth,
      h: el.offsetHeight,
    };
  });
  el.addEventListener('pointermove', (e) => {
    if (!mode) return;
    // See the note handler: a release we never saw would otherwise leave the
    // image stuck to the pointer.
    if (!(e.buttons & 1)) {
      commit();
      return;
    }
    const dx = e.clientX - mode.startX;
    const dy = e.clientY - mode.startY;
    if (mode.resize) {
      const w = Math.max(20, mode.w + dx);
      el.style.width = w + 'px';
      el.style.height = (w * mode.h) / mode.w + 'px';
    } else {
      el.style.left = mode.left + dx + 'px';
      el.style.top = mode.top + dy + 'px';
    }
  });
  const commit = () => {
    if (!mode) return;
    mode = null;
    const [cx, cy] = cssToPdf(
      pv.viewport,
      el.offsetLeft + el.offsetWidth / 2,
      el.offsetTop + el.offsetHeight / 2
    );
    im.cx = r2(cx);
    im.cy = r2(cy);
    im.w = r2(cssLenToPdf(pv.viewport, el.offsetWidth));
    im.h = r2(cssLenToPdf(pv.viewport, el.offsetHeight));
    app.scheduleSave();
  };
  el.addEventListener('pointerup', commit);
  el.addEventListener('pointercancel', commit);
  el.addEventListener('lostpointercapture', commit);

  el.append(img, crop, del, handle);
  return el;
}

async function cropPageImage(pv,app,image) {
  const fingerprint=app.fingerprint,originalId=image.id,key=pv.key;
  const blob=await store.getImageBlob(fingerprint,originalId);
  if(!blob)throw Error('The original image is unavailable. Try inserting it again.');
  await openImageCrop(blob,async(cropped,box,source)=>{
    const pd=app.doc?.pages[key],current=pd?.images.find(im=>im.id===originalId);
    if(app.fingerprint!==fingerprint || !current)throw Error('This image is no longer available. Close the crop window and try again.');
    const placement=croppedImagePlacement(pv.viewport,current,box,source);
    const next={...current,id:uid(),...placement,cx:r2(placement.cx),cy:r2(placement.cy)};
    // Keep the original asset for Undo. Only the cropped asset is referenced
    // by the draft/project, so normal exports need no special clipping layer.
    await store.saveImageBlob(fingerprint,next.id,cropped);
    if(app.fingerprint!==fingerprint || app.doc?.pages[key]!==pd || !pd.images.includes(current))throw Error('The document changed. Close the crop window and try again.');
    app.pushUndo({type:'image-crop',key,imageId:next.id,image:{...current}});
    pd.images.splice(pd.images.indexOf(current),1,next);
    const oldUrl=objectUrls.get(originalId);
    if(oldUrl){URL.revokeObjectURL(oldUrl);objectUrls.delete(originalId);}
    objectUrls.set(next.id,URL.createObjectURL(cropped));
    rebuildImages(pv,app);armInsertedImage(app,pv,next.id);app.scheduleSave();
  });
}

// ----------------------------------------------------------- text notes
//
// A note has a fixed content width (`w`, PDF points): text wraps within it
// and the box grows downward, so a pasted paragraph stays inside the page
// instead of running off the right edge. The width handle resizes the box
// (text reflows, font unchanged); font size is changed only via the floating
// toolbar's A- / A+ buttons.

// Rich text is stored as `note.runs`: [{ t: 'text', b: true|false }].
// `note.text` is kept as the plain-text mirror so emptiness checks, legacy
// records and anything that just wants the string keep working.

/** Runs for a note, migrating records saved before bold existed. */
function noteRuns(note) {
  if (Array.isArray(note.runs) && note.runs.length) return note.runs;
  return note.text ? [{ t: note.text, b: false }] : [];
}

const runsToText = (runs) => runs.map((r) => r.t).join('');

function isBoldEl(el) {
  if (el.tagName === 'B' || el.tagName === 'STRONG') return true;
  const w = el.style && el.style.fontWeight;
  return w === 'bold' || w === 'bolder' || parseInt(w, 10) >= 600;
}

/** contenteditable DOM -> runs. Handles <b>/<strong>, <br> and block splits. */
function readNoteRuns(root) {
  const runs = [];
  const push = (t, b) => {
    if (!t) return;
    const last = runs[runs.length - 1];
    if (last && last.b === b) last.t += t;
    else runs.push({ t, b });
  };
  const BLOCK = /^(DIV|P|LI|H[1-6]|BLOCKQUOTE|PRE)$/;
  const walk = (node, bold) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        push(child.nodeValue, bold);
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        if (child.tagName === 'BR') {
          // A lone <br> inside a block is the browser's placeholder giving an
          // empty line its height — the block boundary already emitted the
          // break, so counting it too would double-space.
          const placeholder =
            child.parentNode !== root && child.parentNode.childNodes.length === 1;
          if (!placeholder) push('\n', bold);
          continue;
        }
        const b = bold || isBoldEl(child);
        if (BLOCK.test(child.tagName) && runs.length) push('\n', b);
        walk(child, b);
      }
    }
  };
  walk(root, false);
  const last = runs[runs.length - 1];
  if (last) last.t = last.t.replace(/\n$/, ''); // drop the trailing break
  return runs.filter((r) => r.t !== '');
}

/** runs -> contenteditable DOM (text nodes, <b> wrappers, <br> breaks). */
function setNoteContent(textEl, note) {
  const frag = document.createDocumentFragment();
  for (const run of noteRuns(note)) {
    String(run.t)
      .split('\n')
      .forEach((part, i) => {
        if (i) frag.appendChild(document.createElement('br'));
        if (!part) return;
        const node = document.createTextNode(part);
        if (run.b) {
          const b = document.createElement('b');
          b.appendChild(node);
          frag.appendChild(b);
        } else {
          frag.appendChild(node);
        }
      });
  }
  textEl.textContent = '';
  textEl.appendChild(frag);
}

/** Read the live DOM back into the note record. */
function syncNoteFromDom(note, textEl) {
  note.runs = readNoteRuns(textEl);
  note.text = runsToText(note.runs);
}

// ---- Multi-page text flow -------------------------------------------
//
// A note that no longer fits above the bottom of its page continues into a
// "continuation" note at the top of the next page, and so on. The chain is
// linked by flowPrev/flowNext ids and is re-normalised as a whole whenever
// anything that affects layout changes (text, width, font size, position).
// Continuations are ordinary notes on ordinary pages, so persistence and
// export need no special handling at all.

const FLOW_TOP_PAD = 28; // where a continuation starts on the next page
const FLOW_BOTTOM_PAD = 14; // keep clear of the page's bottom edge

const runsLength = (runs) => runs.reduce((a, r) => a + r.t.length, 0);

/** Split runs into [first k characters, remainder]. */
function splitRunsAt(runs, k) {
  const head = [];
  const tail = [];
  let seen = 0;
  for (const r of runs) {
    const len = r.t.length;
    if (seen >= k) tail.push({ ...r });
    else if (seen + len <= k) head.push({ ...r });
    else {
      const cut = k - seen;
      if (cut > 0) head.push({ t: r.t.slice(0, cut), b: r.b });
      tail.push({ t: r.t.slice(cut), b: r.b });
    }
    seen += len;
  }
  return [head, tail];
}

/** Offscreen element used to measure how tall a run list wraps. */
function measureBox(pv) {
  let el = pv._flowMeasure;
  if (!el || !el.isConnected) {
    el = document.createElement('div');
    el.className = 'note-text';
    el.style.cssText =
      'position:absolute;left:-99999px;top:0;visibility:hidden;pointer-events:none;';
    pv.noteLayer.appendChild(el);
    pv._flowMeasure = el;
  }
  return el;
}

function heightOfRuns(pv, runs, widthCss, fontPx, lineHeight=NOTE_LINE_HEIGHT) {
  const m = measureBox(pv);
  m.style.width = widthCss + 'px';
  m.style.font = `${fontPx}px/${lineHeight} ${NOTE_FONT_CSS}`;
  setNoteContent(m, { runs });
  return m.offsetHeight;
}

/**
 * Largest number of leading characters of `runs` that still fits in maxH,
 * snapped back to a word boundary so words are not cut in half.
 */
function fitCharCount(pv, runs, widthCss, fontPx, maxH, lineHeight=NOTE_LINE_HEIGHT) {
  const total = runsLength(runs);
  if (!total) return 0;
  if (heightOfRuns(pv, runs, widthCss, fontPx,lineHeight) <= maxH) return total;
  let lo = 0;
  let hi = total;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const [headRuns] = splitRunsAt(runs, mid);
    if (heightOfRuns(pv, headRuns, widthCss, fontPx,lineHeight) <= maxH) lo = mid;
    else hi = mid - 1;
  }
  const text = runsToText(runs);
  const boundary = Math.max(
    text.lastIndexOf(' ', lo - 1),
    text.lastIndexOf('\n', lo - 1)
  );
  // Only snap back if the word is a reasonable length; otherwise a single
  // very long token would push everything to the next page forever.
  if (boundary > 0 && lo - boundary < 120) return boundary + 1;
  return lo;
}

/** Locate a note anywhere in the document by id. */
function findNoteById(app, id) {
  if (!id) return null;
  for (const pv of app.pages) {
    const pd = app.doc.pages[pv.key];
    const note = pd && (pd.notes || []).find((n) => n.id === id);
    if (note) return { pv, pd, note };
  }
  return null;
}

/** Walk to the first note of a chain. */
function flowHead(app, pv, note) {
  let cur = { pv, note };
  for (let i = 0; i < 500 && cur.note.flowPrev; i++) {
    const prev = findNoteById(app, cur.note.flowPrev);
    if (!prev) break;
    cur = { pv: prev.pv, note: prev.note };
  }
  return cur;
}

/** Every note of a chain, head first. */
function flowChain(app, pv, note) {
  const head = flowHead(app, pv, note);
  const out = [head];
  let cur = head;
  for (let i = 0; i < 500 && cur.note.flowNext; i++) {
    const next = findNoteById(app, cur.note.flowNext);
    if (!next) break;
    out.push({ pv: next.pv, note: next.note });
    cur = { pv: next.pv, note: next.note };
  }
  return out;
}

/**
 * Re-distribute a chain's text across pages so no part is hidden below a
 * page edge. Returns the set of page numbers whose notes changed.
 */
/**
 * Finish whatever note is being edited and drop the reference to its page.
 *
 * layoutPages() replaces every PageView, so an activeNote captured before a
 * rebuild points at a discarded object. Committing first — while the page
 * record still exists — keeps an empty note from being stranded and stops
 * a later blur from running removeNote against a page that is gone.
 */
export function commitActiveNote() {
  clearActiveNote(true);
}

export function reflowNote(app, pv, note) {
  const chain = flowChain(app, pv, note);
  const head = chain[0];
  const touched = new Set(chain.map((c) => c.pv.num));

  // Take all the text, then drop every continuation and rebuild the chain.
  let rest = chain.flatMap((c) => noteRuns(c.note).map((r) => ({ ...r })));
  for (const c of chain.slice(1)) {
    // The page record is created lazily and deleted with an inserted page, so
    // a chain can outlive one of its pages. Skip rather than dereference.
    const pd = app.doc.pages[c.pv.key];
    if (!pd) continue;
    const i = (pd.notes || []).findIndex((n) => n.id === c.note.id);
    if (i >= 0) pd.notes.splice(i, 1);
  }

  const [headXCss] = pdfToCss(head.pv.viewport, head.note.x, head.note.y);
  let cursorPv = head.pv;
  let cursorNote = head.note;
  let pageIdx = app.pages.indexOf(head.pv);

  for (let guard = 0; guard < app.pages.length + 2; guard++) {
    const widthCss = pdfLenToCss(cursorPv.viewport, cursorNote.w);
    const fontPx = pdfLenToCss(cursorPv.viewport, cursorNote.size);
    const [, topCss] = pdfToCss(cursorPv.viewport, cursorNote.x, cursorNote.y);
    const maxH = Math.max(
      fontPx * NOTE_LINE_HEIGHT,
      cursorPv.container.clientHeight - topCss - FLOW_BOTTOM_PAD
    );
    const k = fitCharCount(cursorPv, rest, widthCss, fontPx, maxH, cursorNote.lineStep ? cursorNote.lineStep/cursorNote.size : NOTE_LINE_HEIGHT);
    const [fit, over] = splitRunsAt(rest, k);
    cursorNote.runs = fit;
    cursorNote.text = runsToText(fit);
    rest = over;

    if (!runsLength(rest)) {
      cursorNote.flowNext = null;
      break;
    }
    const nextPv = app.pages[++pageIdx];
    if (!nextPv) {
      // No page left to flow onto — keep the remainder here rather than
      // silently discarding it.
      cursorNote.runs = fit.concat(rest);
      cursorNote.text = runsToText(cursorNote.runs);
      cursorNote.flowNext = null;
      break;
    }
    const nextPd = app.pageData(nextPv.key);
    const [nx, ny] = cssToPdf(
      nextPv.viewport,
      Math.max(GRIP_PAD_CSS, Math.min(headXCss, nextPv.container.clientWidth - 40)),
      FLOW_TOP_PAD
    );
    const cont = {
      id: uid(),
      x: r2(nx),
      y: r2(ny),
      w: cursorNote.ruled ? Math.min(cursorNote.w,cssLenToPdf(nextPv.viewport,nextPv.container.clientWidth-Math.max(GRIP_PAD_CSS,Math.min(headXCss,nextPv.container.clientWidth-40))-10)) : cursorNote.w,
      size: cursorNote.size,
      color: cursorNote.color,
      text: '',
      runs: [],
      lineStep:cursorNote.lineStep,
      flowPrev: cursorNote.id,
      flowNext: null,
    };
    cursorNote.flowNext = cont.id;
    nextPd.notes.push(cont);
    touched.add(nextPv.num);
    cursorPv = nextPv;
    cursorNote = cont;
  }
  return touched;
}

/**
 * Reflow a chain and refresh the pages it touches. Rebuilding note elements
 * destroys focus and the floating toolbar's target, so when the text ends up
 * distributed exactly as before this does nothing at all — which is the
 * common case for every note that already fits.
 */
function reflowAndRefresh(app, pv, note) {
  const signature = () =>
    flowChain(app, pv, note)
      .map((c) => `${c.note.id}@${c.pv.num}:${c.note.text}`)
      .join('|');
  const before = signature();
  const touched = reflowNote(app, pv, note);
  if (signature() === before) return false;
  for (const num of touched) {
    const target = app.pages[num - 1];
    if (target && target.rendered) rebuildNotes(target, app);
  }
  app.scheduleSave();
  return true;
}

/** In text mode, clicking empty page space creates a note at that point. */
function attachNoteCreation(pv, app) {
  pv.container.addEventListener('pointerdown', (e) => {
    if (app.mode==='view' || !pv.rendered || e.button !== 0) return;
    if (e.target.closest('.annot-note, .page-controls, .note-toolbar, .page-insert, .page-bookmark, .page-remove')) return;
    const rect = pv.container.getBoundingClientRect();
    const cssX=e.clientX-rect.left,cssY=e.clientY-rect.top;
    const pd=app.pageData(pv.key);
    if(app.tool==='pan' || app.tool==='text'){
      const hit=ruledRegionAt(pd.layout,pv.baseW,pv.baseH,pd.mL || 0,pd.mR || 0,cssX/app.scale-pv.baseW*(pd.mL || 0),cssY/app.scale);
      if(hit){
        e.preventDefault();e.stopPropagation();
        focusRuledNote(pv,app,hit);return;
      }
    }
    if(app.tool!=='text')return;
    e.preventDefault();
    // Don't let the document-level outside-click handler see this gesture and
    // immediately delete the empty note we're about to create.
    e.stopPropagation();
    createNote(pv, app, cssX, cssY);
  });
}

function focusRuledNote(pv,app,hit){
  const pd=app.pageData(pv.key);
  let note=pd.notes.find(n=>n.ruled?.region===hit.region);
  if(!note){
    const size=Math.min(14,hit.spacing/NOTE_LINE_HEIGHT);
    const baseline=NOTE_BASELINE*size+(hit.spacing-NOTE_LINE_HEIGHT*size)/2;
    const [x,y]=cssToPdf(pv.viewport,(hit.x+pv.baseW*(pd.mL || 0))*app.scale,(hit.y-2-baseline)*app.scale);
    note={id:uid(),x:r2(x),y:r2(y),w:r2(hit.width),size,color:app.penColor,text:'',runs:[],lineStep:hit.spacing,ruled:{region:hit.region,line:hit.line}};
    pd.notes.push(note);app.pushUndo({type:'note-add',key:pv.key,noteId:note.id});rebuildNotes(pv,app);
  }
  app.setTool('text');
  const el=pv.noteLayer.querySelector(`[data-note-id="${note.id}"]`);
  if(el){
    el.classList.add('editing');const text=el.querySelector('.note-text');setActiveNote({pv,app,note,el,text});text.focus();
    const selection=window.getSelection(),range=document.createRange();range.selectNodeContents(text);range.collapse(false);selection.removeAllRanges();selection.addRange(range);
  }
  app.scheduleSave();
}

function createNote(pv, app, cssX, cssY) {
  // Choose a default width that fits inside the current writable area
  // (page, or stretched margin) and shift the box left if the click was too
  // close to the right edge, so pasted text has room to wrap on-page.
  const pad = 10;
  const rightEdge = pv.container.clientWidth;
  const bottomEdge = pv.container.clientHeight;
  let wCss = Math.min(pdfLenToCss(pv.viewport, DEFAULT_NOTE_W_PT), rightEdge - 2 * pad);
  wCss = Math.max(wCss, MIN_NOTE_W_CSS);
  let left = cssX;
  if (left + wCss > rightEdge - pad) left = rightEdge - pad - wCss;
  left = Math.max(pad, left);
  const top = Math.min(Math.max(cssY, pad), bottomEdge - pad);

  const [x, y] = cssToPdf(pv.viewport, left, top);
  const note = {
    id: uid(),
    x: r2(x),
    y: r2(y), // visual top-left corner, PDF user space
    w: r2(cssLenToPdf(pv.viewport, wCss)), // content width, PDF points
    size: 14, // font size in PDF points
    color: app.penColor,
    text: '',
    runs: [], // [{ t, b }] — rich text, see noteRuns()
  };
  const pd = pageData(app, pv);
  pd.notes.push(note);
  app.pushUndo({ type: 'note-add', key: pv.key, noteId: note.id });
  rebuildObjects(pv, app);
  const el = pv.noteLayer.querySelector(`[data-note-id="${note.id}"]`);
  if (el) {
    el.classList.add('editing');
    setActiveNote({ pv, app, note, el, text: el.querySelector('.note-text') });
    el.querySelector('.note-text').focus();
  }
  app.scheduleSave();
}

function removeNote(pv, app, note, withUndo) {
  // A flowed note spans several pages but is one thing to the user, so
  // deleting any part deletes all of it. Undo restores a single note holding
  // the whole text, which then re-flows itself across the pages again.
  const chain = flowChain(app, pv, note);
  const head = chain[0];
  if (withUndo) {
    const allRuns = chain.flatMap((c) => noteRuns(c.note).map((r) => ({ ...r })));
    app.pushUndo({
      type: 'note-remove',
      key: head.pv.key,
      note: {
        ...head.note,
        runs: allRuns,
        text: runsToText(allRuns),
        flowPrev: null,
        flowNext: null,
      },
    });
  }
  const touched = new Set();
  for (const c of chain) {
    // Same as above: a page whose record has gone (an inserted page the user
    // deleted) has nothing left to remove.
    const pd = app.doc.pages[c.pv.key];
    if (!pd) continue;
    const i = (pd.notes || []).findIndex((n) => n.id === c.note.id);
    if (i >= 0) {
      pd.notes.splice(i, 1);
      touched.add(c.pv.num);
    }
  }
  for (const num of touched) {
    const target = app.pages[num - 1];
    if (target) rebuildNotes(target, app);
  }
  app.scheduleSave();
}

function createNoteEl(pv, app, note) {
  const el = document.createElement('div');
  el.className = 'annot-note' + (note.ruled ? ' ruled-note' : '');
  el.dataset.noteId = note.id;
  const [cx, cy] = pdfToCss(pv.viewport, note.x, note.y);
  el.style.left = cx + 'px';
  el.style.top = cy + 'px';

  const text = document.createElement('div');
  text.className = 'note-text';
  // Rich (not plaintext-only) so ranges can be bolded. Paste is sanitised to
  // plain text below, so the only markup ever present is <b> and <br>.
  text.contentEditable = app.mode==='view'?'false':'true';
  text.spellcheck = false;
  text.style.font = `${pdfLenToCss(pv.viewport, note.size)}px/${NOTE_LINE_HEIGHT} ${NOTE_FONT_CSS}`;
  if(note.ruled && note.lineStep)text.style.lineHeight=pdfLenToCss(pv.viewport,note.lineStep)+'px';
  text.style.color = note.color;
  setNoteContent(text, note);

  // Width: from note.w, or a fitting default for notes saved before widths
  // existed (persisted so it survives the next save).
  let wCss;
  if (note.w) {
    wCss = pdfLenToCss(pv.viewport, note.w);
  } else {
    const pad = 10;
    wCss = Math.min(
      pdfLenToCss(pv.viewport, DEFAULT_NOTE_W_PT),
      Math.max(MIN_NOTE_W_CSS, pv.container.clientWidth - cx - pad)
    );
    note.w = r2(cssLenToPdf(pv.viewport, wCss));
  }
  text.style.width = wCss + 'px';

  const ctx = { pv, app, note, el, text };

  text.addEventListener('input', () => {
    syncNoteFromDom(note, text);
    updateBoldButtonState();
    positionNoteToolbar(); // height may change as text wraps
    app.scheduleSave();
  });
  // Paste as plain text: keeps the stored model to <b>/<br> only, and stops
  // pasted web markup (fonts, colours, links) leaking into the note.
  text.addEventListener('paste', (e) => {
    const dt = e.clipboardData;
    if (!dt) return;
    // A note stores plain text runs only, so the browser must never insert
    // anything itself: contenteditable happily embeds a pasted image as an
    // <img>, which the run serializer then silently drops on the next
    // rebuild — the image looks pasted, then disappears. Always take over.
    e.preventDefault();
    const plain = dt.getData('text/plain');
    if (plain) {
      document.execCommand('insertText', false, plain);
      syncNoteFromDom(note, text);
      // A large paste is exactly what overflows a page, so flow it now
      // rather than waiting for blur.
      reflowAndRefresh(app, pv, note);
      return;
    }
    // Image pasted while typing: place it on the page, not in the text box.
    const files = imageFilesFromClipboard(dt);
    if (files.length) insertImageFiles(app, files);
  });
  text.addEventListener('focus', () => {
    if(app.mode==='view')return;
    el.classList.add('editing');
    setActiveNote(ctx);
  });
  text.addEventListener('blur', () => {
    if(app.mode==='view')return;
    // Only leave edit mode; deletion of an empty note happens when the note
    // is truly deselected (clearActiveNote), so clicking a toolbar button
    // that steals focus won't discard a brand-new note.
    el.classList.remove('editing');
    // Typing is left alone so the caret is never yanked mid-sentence; the
    // text is re-flowed across pages once editing stops.
    reflowAndRefresh(app, pv, note);
  });
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') text.blur();
  });

  // Left-edge grip: drag to move the whole box (and its text) in any tool,
  // including while typing — so the text box never traps you in edit mode.
  const grip = document.createElement('div');
  grip.className = 'note-grip';
  grip.title = t('dragToMove');
  grip.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/>' +
    '<circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/>' +
    '<circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>';

  const handle = document.createElement('div');
  handle.className = 'note-handle';
  handle.title = t('dragToResize');

  let mode = null; // { resize, startX, startY, left, top, wCss }
  el.addEventListener('pointerdown', (e) => {
    if (app.mode==='view' || e.button !== 0) return;
    // In text mode / while editing, a click on the text starts editing —
    // but the grip and width handle always take priority for move/resize.
    const onGrip = e.target.closest('.note-grip');
    const onHandle = e.target === handle;
    // `text.contains` rather than `e.target === text`: contenteditable wraps
    // lines after an Enter in <div>s and bold runs in <b>, so clicks land on
    // those children. Requiring the exact element blocked caret placement on
    // every line but the first — the caret appeared frozen and the click
    // started a drag instead.
    if (
      !onGrip &&
      !onHandle &&
      text.contains(e.target) &&
      (note.ruled || app.tool === 'text' || el.classList.contains('editing'))
    ) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    el.classList.add('selected');
    setActiveNote(ctx);
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* see canvas handler */
    }
    mode = {
      resize: e.target === handle,
      startX: e.clientX,
      startY: e.clientY,
      left: el.offsetLeft,
      top: el.offsetTop,
      wCss: text.offsetWidth,
    };
  });
  el.addEventListener('pointermove', (e) => {
    if (!mode) return;
    // End the drag if the button is no longer held. Without this, a release
    // we never saw — let go outside the window, focus stolen by another app,
    // pointer capture broken — leaves the box stuck to the pointer and it
    // keeps resizing on every later mouse move.
    if (!(e.buttons & 1)) {
      commit();
      return;
    }
    const dx = e.clientX - mode.startX;
    const dy = e.clientY - mode.startY;
    if (mode.resize) {
      // Width only — text reflows, font size is untouched.
      text.style.width = Math.max(MIN_NOTE_W_CSS, mode.wCss + dx) + 'px';
    } else {
      // Keep the box (and therefore its grip and width handle, which sit
      // just outside its edges) inside the page. The object layer clips
      // anything beyond it, and a clipped control cannot be clicked again.
      const maxLeft = pv.container.clientWidth - el.offsetWidth - HANDLE_PAD_CSS;
      const maxTop = pv.container.clientHeight - MIN_NOTE_ONPAGE_CSS;
      el.style.left =
        Math.max(GRIP_PAD_CSS, Math.min(mode.left + dx, Math.max(GRIP_PAD_CSS, maxLeft))) + 'px';
      el.style.top =
        Math.max(0, Math.min(mode.top + dy, Math.max(0, maxTop))) + 'px';
    }
    positionNoteToolbar();
  });
  const commit = () => {
    if (!mode) return;
    mode = null;
    const [x, y] = cssToPdf(pv.viewport, el.offsetLeft, el.offsetTop);
    note.x = r2(x);
    note.y = r2(y);
    note.w = r2(cssLenToPdf(pv.viewport, text.offsetWidth));
    app.scheduleSave();
    // Both a narrower box and a lower position reduce the room left on the
    // page, so the chain may need to redistribute.
    reflowAndRefresh(app, pv, note);
  };
  el.addEventListener('pointerup', commit);
  el.addEventListener('pointercancel', commit);
  // Losing capture (element re-rendered, browser stole the pointer) also ends
  // the drag — otherwise the release that follows never reaches us.
  el.addEventListener('lostpointercapture', commit);

  // Double-click edits from any tool.
  el.addEventListener('dblclick', () => {
    if(app.mode==='view')return;
    el.classList.add('editing');
    setActiveNote(ctx);
    text.focus();
  });

  if(note.ruled){text.setAttribute('aria-label','Type on ruled lines');el.append(text);}
  else el.append(text, grip, handle);
  return el;
}

// ---- Floating text toolbar (colour, font size, delete) ----

let noteToolbar = null;
let activeNote = null; // { pv, app, note, el, text }

function ensureNoteToolbar() {
  if (noteToolbar) return noteToolbar;
  const bar = document.createElement('div');
  bar.className = 'note-toolbar';

  const swatch = document.createElement('label');
  swatch.className = 'nt-swatch';
  swatch.title = t('textColour');
  const color = document.createElement('input');
  color.type = 'color';
  swatch.appendChild(color);
  color.addEventListener('input', () => {
    if (!activeNote) return;
    activeNote.note.color = color.value;
    activeNote.text.style.color = color.value;
    swatch.style.background = color.value;
    activeNote.app.scheduleSave();
  });

  const sep1 = document.createElement('span');
  sep1.className = 'nt-sep';

  const dec = document.createElement('button');
  dec.type = 'button';
  dec.title = t('decreaseFont');
  dec.innerHTML =
    '<span class="nt-a">A</span>' +
    '<svg class="nt-caret" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>';
  dec.addEventListener('click', () => changeActiveFont(-2));

  const inc = document.createElement('button');
  inc.type = 'button';
  inc.title = t('increaseFont');
  inc.innerHTML =
    '<span class="nt-a">A</span>' +
    '<svg class="nt-caret" viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>';
  inc.addEventListener('click', () => changeActiveFont(2));

  const bold = document.createElement('button');
  bold.type = 'button';
  bold.className = 'nt-bold';
  bold.title = t('boldTitle');
  bold.textContent = 'B';
  bold.addEventListener('click', toggleActiveBold);

  const sep2 = document.createElement('span');
  sep2.className = 'nt-sep';

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'nt-del';
  del.title = t('deleteNote');
  del.innerHTML =
    '<svg viewBox="0 0 24 24"><path d="M4 7h16"/>' +
    '<path d="M9 7V4.5h6V7"/><path d="M6 7l1 13h10l1-13"/></svg>';
  del.addEventListener('click', () => {
    if (!activeNote) return;
    const { pv, app, note } = activeNote;
    clearActiveNote(false);
    removeNote(pv, app, note, true);
  });

  bar.append(swatch, sep1, dec, inc, bold, sep2, del);
  // Keep the note focused when using buttons (don't blur the contenteditable),
  // except for the native colour input which must receive focus to open.
  bar.addEventListener('pointerdown', (e) => {
    if (e.target.tagName !== 'INPUT') e.preventDefault();
  });
  document.body.appendChild(bar);
  bar._color = color;
  bar._swatch = swatch;
  bar._bold = bold;
  noteToolbar = bar;
  // Reflect the caret/selection's bold state on the B button.
  document.addEventListener('selectionchange', updateBoldButtonState);
  return bar;
}

/**
 * Toggle bold on the current selection. With a collapsed caret this sets the
 * typing state (like any editor); with no selection inside the note at all
 * — e.g. the note is merely selected — it applies to the whole note.
 */
function toggleActiveBold() {
  if (!activeNote) return;
  const { note, text, app } = activeNote;
  const sel = window.getSelection();
  const inNote =
    sel &&
    sel.rangeCount > 0 &&
    text.contains(sel.getRangeAt(0).commonAncestorContainer);
  if (!inNote) {
    text.focus();
    const range = document.createRange();
    range.selectNodeContents(text);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  // execCommand is deprecated but remains the only reliable way to toggle
  // bold across a selection in contenteditable. styleWithCSS=false keeps the
  // output as <b> tags rather than inline styles, which readNoteRuns wants.
  document.execCommand('styleWithCSS', false, false);
  document.execCommand('bold');
  syncNoteFromDom(note, text);
  updateBoldButtonState();
  app.scheduleSave();
}

function updateBoldButtonState() {
  if (!noteToolbar || !noteToolbar._bold) return;
  let on = false;
  try {
    on = !!activeNote && document.queryCommandState('bold');
  } catch {
    /* queryCommandState can throw when there's no editable selection */
  }
  noteToolbar._bold.classList.toggle('active', on);
}

function changeActiveFont(delta) {
  if (!activeNote) return;
  const { pv, note, text, app } = activeNote;
  const next = Math.min(note.ruled && note.lineStep ? note.lineStep / NOTE_LINE_HEIGHT : 96, Math.max(6, Math.round(note.size + delta)));
  if (next === note.size) return;
  if(note.ruled && note.lineStep){
    const baseline=size=>NOTE_BASELINE*size+(note.lineStep-NOTE_LINE_HEIGHT*size)/2;
    const [left,top]=pdfToCss(pv.viewport,note.x,note.y);
    const newTop=top+pdfLenToCss(pv.viewport,baseline(note.size)-baseline(next));
    const [x,y]=cssToPdf(pv.viewport,left,newTop);note.x=x;note.y=y;activeNote.el.style.top=newTop+'px';
  }
  note.size = next;
  text.style.fontSize = pdfLenToCss(pv.viewport, note.size) + 'px';
  positionNoteToolbar();
  app.scheduleSave();
  reflowAndRefresh(app, pv, note);
}

function setActiveNote(ctx) {
  if (activeNote && activeNote.note !== ctx.note) clearActiveNote(true);
  activeNote = ctx;
  const bar = ensureNoteToolbar();
  bar._color.value = ctx.note.color;
  bar._swatch.style.background = ctx.note.color;
  bar.classList.add('show');
  positionNoteToolbar();
}

function clearActiveNote(deleteIfEmpty) {
  const ctx = activeNote;
  activeNote = null;
  if (noteToolbar) noteToolbar.classList.remove('show');
  if (ctx && deleteIfEmpty && !ctx.note.text.trim()) {
    removeNote(ctx.pv, ctx.app, ctx.note, false);
  }
}

function positionNoteToolbar() {
  if (!activeNote || !noteToolbar) return;
  const r = activeNote.el.getBoundingClientRect();
  const bw = noteToolbar.offsetWidth;
  const bh = noteToolbar.offsetHeight;
  let left = Math.max(8, Math.min(r.left, window.innerWidth - bw - 8));
  let top = r.top - bh - 8;
  if (top < 8) top = r.bottom + 8; // flip below if no room above
  top = Math.max(8, Math.min(top, window.innerHeight - bh - 8));
  noteToolbar.style.left = left + 'px';
  noteToolbar.style.top = top + 'px';
}
