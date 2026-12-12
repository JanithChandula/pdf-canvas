// Office Open XML documents are ZIP packages. Use the vendored browser build
// of fflate 0.8.3 and limit expansion before extracting untrusted entries.
import { unzipSync, zipSync } from '../libs/fflate.mjs';

const MiB = 1024 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function decodeXml(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  return decoder.decode(bytes);
}

export function openOfficeArchive(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 22 || bytes.length > 100 * MiB) {
    throw new Error('Choose a valid Word or PowerPoint file up to 100 MB.');
  }
  const entries = new Map();
  let count = 0;
  let expandedSize = 0;
  const files = unzipSync(bytes, {
    filter({name, originalSize, size, compression}) {
      if (++count > 4096) throw new Error('The Office file contains too many parts.');
      // Only document parts and embedded images are used. Macros, embedded
      // objects, fonts and other attachments stay inside the source package.
      const isXml = /\.(?:xml|rels)$/i.test(name);
      const isImage = /\.(?:png|jpe?g|gif|bmp|webp|tiff?)$/i.test(name);
      if ((!isXml && !isImage) || !resolveOfficePath('', name) || entries.has(name)) return false;
      expandedSize += originalSize;
      if (originalSize > (isXml ? 16 : 48) * MiB || expandedSize > 200 * MiB ||
          (compression === 0 && size !== originalSize)) {
        throw new Error('The Office file contains a part that is too large or damaged.');
      }
      entries.set(name, originalSize);
      return true;
    },
  });
  if (!Object.hasOwn(files, '[Content_Types].xml')) throw new Error('This file is not an Office document.');
  for (const [name, size] of entries) {
    if (files[name]?.length !== size) throw new Error('The Office file appears to be damaged.');
  }
  const read = name => Object.hasOwn(files, name) ? files[name] : null;
  const text = name => {
    const part = read(name);
    return part ? decodeXml(part) : null;
  };
  return {
    read, text,
    has: name => Object.hasOwn(files, name),
    xml(name) {
      const source = text(name);
      if (source === null) return null;
      if (/<!DOCTYPE\b|<!ENTITY\b/i.test(source)) throw new Error('The Office file uses unsupported XML declarations.');
      const doc = new DOMParser().parseFromString(source, 'application/xml');
      if (!doc.documentElement || doc.getElementsByTagName('parsererror').length) {
        throw new Error('The Office file contains invalid XML.');
      }
      return doc;
    },
  };
}

export function makeOfficeArchive(files) {
  const entries = Object.fromEntries(Object.entries(files).map(([path, data]) => [
    path, typeof data === 'string' ? encoder.encode(data) : [data, {level: 0}],
  ]));
  return zipSync(entries, {level: 3});
}

export function escapeXml(value) {
  return String(value ?? '')
    .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

export function resolveOfficePath(partPath, target) {
  if (typeof target !== 'string') return null;
  let decoded;
  try { decoded = decodeURIComponent(target); } catch { return null; }
  if (!decoded || decoded.startsWith('//') || /[:\\?#\u0000-\u001f]/.test(decoded)) return null;
  const parts = decoded.startsWith('/') ? [] : partPath.split('/').slice(0, -1);
  for (const segment of decoded.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(segment);
  }
  return parts.length ? parts.join('/') : null;
}
