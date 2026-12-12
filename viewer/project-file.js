import {safePdfLinkUrl,pdfLinkBounds} from './pdf-links.js';
import { validateLayout } from './page-layouts.js';
// Portable binary container: magic + manifest byte length + UTF-8 manifest +
// source PDF and image bytes. No remote resources, executable code or paths.
const MAGIC = new TextEncoder().encode('SIDEPDF1\n');
const MAX_SIZE = 512 * 1024 * 1024;
const MAX_HEADER = 16 * 1024 * 1024;

export const SAVED_FREE_PROJECTS = 'sidepdf.freeProjects.v1';
export const FREE_PROJECT_LIMIT = 5;

export function loadSavedFreeProjects(storage = localStorage) {
  return new Set(JSON.parse(storage.getItem(SAVED_FREE_PROJECTS) || '[]'));
}

export async function encodeProject({ pdf, doc, name, imageBlob }) {
  const clean = JSON.parse(JSON.stringify(doc, (key, value) => key === 'fileHandle' ? undefined : value));
  delete clean.fingerprint;
  clean.editableProject = true;
  const parts = [pdf];
  let offset = pdf.byteLength;
  const assets = [];
  const ids = new Set(Object.values(clean.pages).flatMap(p => (p.images || []).map(im => im.id)));
  for (const id of ids) {
    const blob = await imageBlob(id);
    if (!blob) throw Error('Missing image: ' + id + '. Project was not saved.');
    if (!['image/png', 'image/jpeg'].includes(blob.type)) throw Error('Unsupported project image type');
    assets.push({ id, offset, length: blob.size, mime: blob.type });
    parts.push(blob); offset += blob.size;
  }
  const header = new TextEncoder().encode(JSON.stringify({ format:'sidepdf-project', version:1, name, doc:clean, pdfLength:pdf.byteLength, assets }));
  if (header.length > MAX_HEADER || offset + header.length > MAX_SIZE) throw Error('Project exceeds the 512 MB size limit.');
  const size = new Uint8Array(4); new DataView(size.buffer).setUint32(0, header.length);
  return new Blob([MAGIC, size, header, ...parts], {type:'application/octet-stream'});
}

export async function decodeProject(file) {
  if (file.size > MAX_SIZE || file.size < MAGIC.length + 4) throw Error('Invalid or oversized SidePDF project.');
  const prefix = new Uint8Array(await file.slice(0, MAGIC.length + 4).arrayBuffer());
  if (!MAGIC.every((byte, i) => prefix[i] === byte)) throw Error('This is not a SidePDF project.');
  const length = new DataView(prefix.buffer).getUint32(MAGIC.length);
  const start = MAGIC.length + 4 + length;
  if (length > MAX_HEADER || start > file.size) throw Error('Invalid project manifest.');
  const manifest = JSON.parse(await file.slice(MAGIC.length + 4, start).text(), (key, value) => {
    if (['__proto__','constructor','prototype'].includes(key)) throw Error('Invalid project field.');
    if (typeof value === 'number' && !Number.isFinite(value)) throw Error('Invalid project number.');
    return value;
  });
  if (manifest.format !== 'sidepdf-project' || manifest.version !== 1) throw Error('Unsupported SidePDF project version.');
  const {doc, assets, pdfLength, name} = manifest;
  if (!doc || !doc.pages || Array.isArray(doc.pages) || typeof doc.pages !== 'object' ||
      !Array.isArray(assets) || typeof name !== 'string' || !Number.isSafeInteger(pdfLength) || pdfLength < 5 || start + pdfLength > file.size) throw Error('Invalid project contents.');
  for (const [key, page] of Object.entries(doc.pages)) {
    if (!/^(?:[1-9][0-9]*|b[a-zA-Z0-9_-]+)$/.test(key) || !page || typeof page !== 'object') throw Error('Invalid project page.');
    if (page.layout) validateLayout(page.layout);
    if(page.links!==undefined && (!Array.isArray(page.links) || page.links.some(link=>!link || typeof link.id!=='string' || (link.label!==undefined && (typeof link.label!=='string' || link.label.length>2048)) || !safePdfLinkUrl(link.url) || !pdfLinkBounds(link.rect,{convertToViewportPoint:(x,y)=>[x,y]}))))throw Error('Invalid project link.');
    for (const field of ['strokes','arrows','boxes','images','highlights','notes','links']) {
      if (page[field] !== undefined && !Array.isArray(page[field])) throw Error('Invalid annotation list.');
    }
  }
  if (doc.inserts !== undefined && (!Array.isArray(doc.inserts) || doc.inserts.some(b => !b || !/^[a-zA-Z0-9_-]+$/.test(b.id) || !Number.isSafeInteger(b.after) || b.after < 0 || !(b.w > 0 && b.h > 0)))) throw Error('Invalid inserted page.');
  if(doc.removedPages!==undefined && (!Array.isArray(doc.removedPages)||doc.removedPages.some(n=>!Number.isSafeInteger(n)||n<1)))throw Error('Invalid deleted page list.');
  const images = new Map();
  let offset = pdfLength;
  for (const asset of assets) {
    if (!asset || typeof asset.id !== 'string' || images.has(asset.id) || asset.offset !== offset || !Number.isSafeInteger(asset.length) || asset.length <= 0 || !['image/png','image/jpeg'].includes(asset.mime)) throw Error('Invalid project image.');
    offset += asset.length;
    if (start + offset > file.size) throw Error('Truncated project image.');
    images.set(asset.id, file.slice(start + asset.offset, start + offset, asset.mime));
  }
  if (start + offset !== file.size) throw Error('Invalid project data length.');
  for (const page of Object.values(doc.pages)) for (const image of page.images || []) {
    if (!images.has(image.id)) throw Error('Missing project image.');
  }
  const pdf = new Uint8Array(await file.slice(start, start + pdfLength).arrayBuffer());
  if (new TextDecoder().decode(pdf.slice(0,5)) !== '%PDF-') throw Error('Invalid source PDF.');
  delete doc.fileHandle; delete doc.fingerprint;
  doc.editableProject = true;
  return { pdf, doc, name, images };
}
