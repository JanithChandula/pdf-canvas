import { EncryptedPDFError, PDFDict, PDFDocument, PDFName, PDFRawStream } from '../libs/pdf-lib.esm.min.js';

const FILTER = PDFName.of('Filter');
const DECODE_PARAMETERS = PDFName.of('DecodeParms');
const EXTERNAL_FILE = PDFName.of('F');
const BYTE_RANGE = PDFName.of('ByteRange');
const CONTENTS = PDFName.of('Contents');
const FLATE_DECODE = PDFName.of('FlateDecode');

async function loadPdf(bytes) {
  if (!bytes?.byteLength) throw Error('Choose a PDF file.');
  let document;
  try {
    document = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
    if (document.getPageCount()) return document;
  } catch (error) {
    if (error instanceof EncryptedPDFError) throw Error('Use an unencrypted copy of this PDF.');
    throw Error('SidePDF could not read this PDF. Choose a valid PDF file.', { cause: error });
  }
  throw Error('This PDF has no pages.');
}

async function appendPages(output, source, indices) {
  for (const page of await output.copyPages(source, indices)) output.addPage(page);
}

export async function mergePdfs(inputs) {
  if (!Array.isArray(inputs) || inputs.length < 2) throw Error('Choose at least two PDFs to merge.');
  const output = await PDFDocument.create();
  for (const bytes of inputs) {
    const source = await loadPdf(bytes);
    await appendPages(output, source, source.getPageIndices());
  }
  return output.save();
}

export function parsePageGroups(value, pageCount) {
  if (typeof value !== 'string' || !value.trim()) throw Error('Enter pages or ranges such as 1-3, 5, 6-8.');
  return value.split(',').map(part => {
    const range = /^\s*(\d+)(?:\s*[-–]\s*(\d+))?\s*$/.exec(part);
    if (!range) throw Error('Use commas between pages or ranges, for example 1-3, 5, 6-8.');
    const first = Number(range[1]);
    const last = Number(range[2] || range[1]);
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 1 || last < first || last > pageCount) {
      throw Error(`Choose ranges within pages 1–${pageCount}, in ascending order.`);
    }
    return Array.from({ length: last - first + 1 }, (_, index) => first - 1 + index);
  });
}

export async function splitPdf(bytes, groups = null, {maxOutputBytes = Infinity, onProgress = () => {}} = {}) {
  const source = await loadPdf(bytes);
  const pageCount = source.getPageCount();
  const pageGroups = typeof groups === 'string' ? parsePageGroups(groups, pageCount) : groups ?? source.getPageIndices().map(index => [index]);
  if (!pageGroups.length || pageGroups.some(group => !group.length || group.some(index => !Number.isInteger(index) || index < 0 || index >= pageCount))) {
    throw Error(`Choose at least one page within pages 1–${pageCount}.`);
  }
  if (pageGroups.length > 300 || pageGroups.reduce((count, group) => count + group.length, 0) > 1000) {
    throw Error('Split up to 1,000 pages into at most 300 PDFs at a time.');
  }
  const files = [];
  let size = 0;
  for (const [index, group] of pageGroups.entries()) {
    onProgress(index, pageGroups.length);
    const output = await PDFDocument.create();
    await appendPages(output, source, group);
    const part = await output.save();
    size += part.byteLength;
    if (size > maxOutputBytes) throw Error('The split files are too large. Try fewer page groups.');
    files.push(part);
  }
  return files;
}

function compressRawStreams(document) {
  const { context } = document;
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream) || object.getContentsSize() < 128 ||
      object.dict.has(FILTER) || object.dict.has(DECODE_PARAMETERS) || object.dict.has(EXTERNAL_FILE)) continue;
    const compressed = context.flateStream(object.getContents());
    // Allow for the new Filter entry. Leave incompressible streams untouched.
    if (compressed.getContentsSize() + 32 >= object.getContentsSize()) continue;
    const dictionary = object.dict.clone();
    dictionary.set(FILTER, FLATE_DECODE);
    context.assign(ref, PDFRawStream.of(dictionary, compressed.getContents()));
  }
}

async function compressAsImages(document, renderPage) {
  const output = await PDFDocument.create();
  const title = document.getTitle();
  if (title) output.setTitle(title);
  for (const index of document.getPageIndices()) {
    const { bytes, width, height } = await renderPage(index);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      throw Error('This PDF contains an invalid page size.');
    }
    const image = await output.embedJpg(bytes);
    output.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height });
  }
  return output.save();
}

export async function compressPdf(bytes, { renderPage } = {}) {
  const document = await loadPdf(bytes);
  // Rewriting byte offsets would invalidate an existing digital signature.
  const signed = document.context.enumerateIndirectObjects().some(([, object]) =>
    object instanceof PDFDict && object.has(BYTE_RANGE) && object.has(CONTENTS));
  if (signed) throw Error('This PDF has a digital signature. Choose an unsigned copy to compress.');

  let output;
  if (renderPage) {
    output = await compressAsImages(document, renderPage);
  } else {
    compressRawStreams(document);
    output = await document.save({ useObjectStreams: true, updateFieldAppearances: false });
  }
  return output.byteLength < bytes.byteLength ? output : bytes;
}
