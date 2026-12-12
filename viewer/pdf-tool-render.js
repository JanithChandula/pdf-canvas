import * as pdfjs from '../libs/pdf.min.mjs';
import { ASSET_MODE } from './build-config.js';
import { bundledFactory } from './asset-bundle.js';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('../libs/pdf.worker.min.mjs', import.meta.url).href;

// Keep the editor and conversion tools on the same bundled PDF.js assets.
const asset = dir => new URL(`../libs/${dir}/`, import.meta.url).href;
const options = {
  wasmUrl: asset('wasm'),
  cMapPacked: true,
  ...(ASSET_MODE === 'bundle' ? {
    useWorkerFetch: false,
    BinaryDataFactory: bundledFactory({bundleUrl: asset('bundles'), wasmUrl: asset('wasm')}),
  } : {
    iccUrl: asset('iccs'),
    standardFontDataUrl: asset('standard_fonts'),
    cMapUrl: asset('cmaps'),
  }),
  // PDF.js recovers from common font warnings without reporting extension errors.
  verbosity: pdfjs.VerbosityLevel.ERRORS,
};

export function loadPdfBytes(bytes) {
  // The worker takes ownership of the byte buffer.
  return pdfjs.getDocument({...options, data:bytes});
}

export async function withToolPdf(bytes, convert) {
  const task = loadPdfBytes(bytes.slice());
  try {
    const pdf = await task.promise;
    if (await pdf.getPermissions() !== null) throw new Error('This PDF is protected and cannot be converted.');
    if (pdf.numPages > 300) throw new Error('Convert at most 300 PDF pages at once.');
    return await convert(pdf);
  } catch (error) {
    if (error.name === 'PasswordException') throw new Error('This PDF is password-protected.');
    throw error;
  } finally {
    await task.destroy().catch(() => {});
  }
}

export async function renderToolPdfPage(page, {scale = 1.75, quality = .88} = {}) {
  const {width, height} = page.getViewport({scale: 1});
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('The PDF contains a page with an invalid size.');
  }
  // Limit the backing canvas for oversized posters and scanned pages.
  const viewport = page.getViewport({scale: Math.min(scale, 4096 / Math.max(width, height), Math.sqrt(10_000_000 / (width * height)))});
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  try {
    const context = canvas.getContext('2d', {alpha:false});
    if (!context) throw new Error('This browser could not render the PDF page.');
    await page.render({canvasContext:context, viewport, background:'#ffffff'}).promise;
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob) throw new Error('The PDF page could not be converted to an image.');
    return {bytes:new Uint8Array(await blob.arrayBuffer()), width, height};
  } finally {
    canvas.width = canvas.height = 0;
    page.cleanup();
  }
}
