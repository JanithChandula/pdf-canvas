// Shared stroke geometry, imported by BOTH the live annotation layer and the
// export worker so on-screen ink and baked-in ink are pixel-for-pixel the
// same shape. perfect-freehand turns a pressure-sampled polyline into a
// closed outline polygon, which renders as a fill — that is what lets
// pressure-variable stroke width survive into the PDF, where stroked paths
// can only have one constant width.

import { getStroke } from '../libs/perfect-freehand.mjs';

// One set of feel parameters everywhere. `size` is supplied per stroke in
// whatever unit the caller's coordinate space uses (CSS px live, PDF points
// at export) — the geometry is unit-agnostic.
const STROKE_OPTIONS = {
  thinning: 0.6,
  smoothing: 0.5,
  streamline: 0.5,
  last: true,
};

/**
 * @param {Array<[number, number, number]>} points  [x, y, pressure]
 * @param {number} size  stroke diameter in the caller's units
 * @param {boolean} simulatePressure  true for pointers with no real pressure
 * @returns {Array<[number, number]>} closed outline polygon
 */
export function strokeOutline(points, size, simulatePressure) {
  return getStroke(points, { ...STROKE_OPTIONS, size, simulatePressure });
}

// ---- Text-note metrics, shared by the DOM rendering (annotations.js) and
// the export worker so typed notes land at the same place in both. The note
// div uses `font: <size>px/<NOTE_LINE_HEIGHT> Helvetica...`; the exporter
// draws each line NOTE_BASELINE*size below the note's visual top, stepping
// NOTE_LINE_HEIGHT*size per line. NOTE_BASELINE approximates the browser's
// first-line baseline (half-leading + Helvetica/Arial ascent).
export const NOTE_LINE_HEIGHT = 1.25;
export const NOTE_BASELINE = 0.92;
export const NOTE_FONT_CSS = 'Helvetica, Arial, sans-serif';

/**
 * Arrow geometry, shared by the live/redraw canvas and the export worker so
 * on-screen and baked-in arrows match. Unit-agnostic: pass CSS px (live) or
 * PDF points (export), with `size` (line thickness) in the same unit.
 *
 * Returns the point where the shaft should end (`base`, so a filled head
 * doesn't leave the line poking through its tip) and the three points of the
 * arrowhead triangle `[left, tip, right]`. null for a zero-length arrow.
 */
export function arrowGeometry(x1, y1, x2, y2, size) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return null;
  const ux = dx / len;
  const uy = dy / len;
  // Head length scales with thickness but has an absolute floor so thin
  // arrows still read, and is capped so short arrows aren't all head.
  const headLen = Math.min(len * 0.6, Math.max(size * 3.2, 9));
  const halfW = headLen * 0.45;
  const bx = x2 - ux * headLen;
  const by = y2 - uy * headLen;
  const px = -uy; // unit perpendicular
  const py = ux;
  return {
    base: [bx, by],
    head: [
      [bx + px * halfW, by + py * halfW],
      [x2, y2],
      [bx - px * halfW, by - py * halfW],
    ],
  };
}

/** Outline polygon -> SVG path string (quadratic-smoothed, like the pf docs). */
export function outlineToSvgPath(outline) {
  if (!outline.length) return '';
  const r = (n) => Math.round(n * 100) / 100;
  const d = [`M ${r(outline[0][0])} ${r(outline[0][1])}`];
  for (let i = 1; i < outline.length; i++) {
    const [x0, y0] = outline[i - 1];
    const [x1, y1] = outline[i];
    d.push(`Q ${r(x0)} ${r(y0)} ${r((x0 + x1) / 2)} ${r((y0 + y1) / 2)}`);
  }
  d.push('Z');
  return d.join(' ');
}
