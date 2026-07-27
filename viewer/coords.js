// Single source of truth for CSS px <-> PDF user-space conversion.
//
// All annotation data is stored in PDF user-space points (y-up, origin at the
// page's real user-space origin, i.e. including any CropBox offset) so it is
// zoom-independent and the export worker can draw it without any CSS math.
// PDF.js PageViewport's affine transform handles page /Rotate and CropBox
// offsets for us, and being affine it extrapolates correctly into the
// stretched margin beyond the original page edge.

/** CSS position (px, relative to the page container's top-left) -> [x, y] in PDF points. */
export function cssToPdf(viewport, cssX, cssY) {
  return viewport.convertToPdfPoint(cssX, cssY);
}

/** PDF point -> [x, y] CSS px relative to the page container's top-left. */
export function pdfToCss(viewport, pdfX, pdfY) {
  return viewport.convertToViewportPoint(pdfX, pdfY);
}

/** Scalar length: CSS px -> PDF points (rotation never scales, only reorients). */
export function cssLenToPdf(viewport, len) {
  return len / viewport.scale;
}

/** Scalar length: PDF points -> CSS px. */
export function pdfLenToCss(viewport, len) {
  return len * viewport.scale;
}
