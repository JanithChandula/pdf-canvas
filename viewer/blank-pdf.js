import { PDFDocument, PDFHexString } from '../libs/pdf-lib.esm.min.js';

export const MAX_BLANK_PAGES = 300;
export const MAX_BLANK_PDF_NAME = 120;
export const MIN_PAPER_MM = 50;
export const MAX_PAPER_MM = 600;
const POINTS_PER_MM = 72 / 25.4;
const DOCUMENT_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const PAPER_SIZES = {
  letter: [612, 792],
  a4: [210 * POINTS_PER_MM, 297 * POINTS_PER_MM],
  legal: [612, 1008],
  a5: [148 * POINTS_PER_MM, 210 * POINTS_PER_MM],
  a3: [297 * POINTS_PER_MM, 420 * POINTS_PER_MM],
};

export function blankPaperDimensions(paper, widthMm, heightMm) {
  if (Object.hasOwn(PAPER_SIZES, paper)) {
    const [width, height] = PAPER_SIZES[paper];
    return {width, height};
  }
  if (paper !== 'custom' ||
      ![widthMm, heightMm].every(n => Number.isFinite(n) && n >= MIN_PAPER_MM && n <= MAX_PAPER_MM)) return null;
  return {width: widthMm * POINTS_PER_MM, height: heightMm * POINTS_PER_MM};
}

export function blankPdfFingerprint(id) {
  return id.replaceAll('-', '');
}

export function blankPdfFilename(value = '') {
  const title = String(value).trim().replace(/\.pdf$/i, '')
    .replace(/[/\\:*?"<>|\u0000-\u001f\u007f]/g, '-')
    .trim().slice(0, MAX_BLANK_PDF_NAME).replace(/[. ]+$/, '');
  if (!title) return 'Untitled.pdf';
  // Windows reserves these names even when a file extension is present.
  const basename = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(title) ? '_' + title : title;
  return basename + '.pdf';
}

export function blankPdfRequest(searchParams) {
  const id = searchParams.get('blankPdf');
  if (!id) return null;
  const pageCount = Number(searchParams.get('pages'));
  const dimensions = blankPaperDimensions(searchParams.get('paper') ?? 'letter',
    Number(searchParams.get('width')), Number(searchParams.get('height')));
  if (!DOCUMENT_ID.test(id) || !Number.isInteger(pageCount) || pageCount < 1 || pageCount > MAX_BLANK_PAGES || !dimensions) {
    throw new RangeError('Invalid blank PDF request.');
  }
  return { id, pageCount, ...dimensions };
}

export async function createBlankPdf({ id, pageCount, width, height, filename = 'Untitled.pdf' }) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(filename.replace(/\.pdf$/i, ''));
  pdf.setCreator('SidePDF');
  // PDF.js uses the trailer ID for the local draft fingerprint. Keep it
  // stable on reload and distinct from other blank PDFs of the same size.
  const pdfId = PDFHexString.of(blankPdfFingerprint(id));
  pdf.context.trailerInfo.ID = pdf.context.obj([pdfId, pdfId]);
  for (let page = 0; page < pageCount; page++) pdf.addPage([width, height]);
  return pdf.save();
}
