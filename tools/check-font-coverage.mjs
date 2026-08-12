#!/usr/bin/env node
// Asserts the shipped export fonts really cover every range that
// viewer/text-coverage.js promises.
//
// The two are separate on purpose: the worker sanitises against the embedded
// font's actual character set, while the main thread warns the user from the
// declared range list. If a font is ever re-subset more tightly than the list
// claims, the warning would stay silent while the export quietly wrote "?" —
// exactly the failure this whole change was meant to remove. Run it whenever
// libs/fonts/ changes.

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isExportable } from '../viewer/text-coverage.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Code points in a TrueType font's cmap (formats 4 and 12). */
function cmapCodePoints(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const numTables = dv.getUint16(4);
  let cmapOff = 0;
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    const tag = String.fromCharCode(...buf.slice(rec, rec + 4));
    if (tag === 'cmap') cmapOff = dv.getUint32(rec + 8);
  }
  if (!cmapOff) throw new Error('no cmap table');

  const n = dv.getUint16(cmapOff + 2);
  const subtables = [];
  for (let i = 0; i < n; i++) {
    const rec = cmapOff + 4 + i * 8;
    subtables.push({
      platform: dv.getUint16(rec),
      encoding: dv.getUint16(rec + 2),
      offset: cmapOff + dv.getUint32(rec + 4),
    });
  }
  // Prefer a full-repertoire (format 12) table, else the BMP format 4.
  const pick =
    subtables.find((s) => dv.getUint16(s.offset) === 12) ||
    subtables.find((s) => dv.getUint16(s.offset) === 4);
  if (!pick) throw new Error('no usable cmap subtable');

  const out = new Set();
  const format = dv.getUint16(pick.offset);
  if (format === 12) {
    const groups = dv.getUint32(pick.offset + 12);
    for (let g = 0; g < groups; g++) {
      const o = pick.offset + 16 + g * 12;
      const start = dv.getUint32(o);
      const end = dv.getUint32(o + 4);
      for (let c = start; c <= end; c++) out.add(c);
    }
  } else {
    const segX2 = dv.getUint16(pick.offset + 6);
    const segs = segX2 / 2;
    const endO = pick.offset + 14;
    const startO = endO + segX2 + 2;
    const deltaO = startO + segX2;
    const rangeO = deltaO + segX2;
    for (let s = 0; s < segs; s++) {
      const end = dv.getUint16(endO + s * 2);
      const start = dv.getUint16(startO + s * 2);
      const delta = dv.getInt16(deltaO + s * 2);
      const rangeOff = dv.getUint16(rangeO + s * 2);
      if (start === 0xffff) continue;
      for (let c = start; c <= end; c++) {
        let gid;
        if (rangeOff === 0) gid = (c + delta) & 0xffff;
        else {
          const gi = rangeO + s * 2 + rangeOff + (c - start) * 2;
          if (gi + 1 >= buf.byteLength) continue;
          gid = dv.getUint16(gi);
          if (gid) gid = (gid + delta) & 0xffff;
        }
        if (gid) out.add(c);
      }
    }
  }
  return out;
}

let failed = 0;
for (const file of ['NotoSans-Regular.ttf', 'NotoSans-Bold.ttf']) {
  const buf = readFileSync(join(root, 'libs', 'fonts', file));
  const have = cmapCodePoints(buf);
  const missing = [];
  for (let cp = 0x20; cp <= 0xffff; cp++) {
    if (cp === 0x0a || cp === 0x09) continue;
    if (isExportable(cp) && !have.has(cp)) missing.push(cp);
  }
  const label = `${file.padEnd(22)} ${have.size} code points`;
  if (missing.length) {
    failed++;
    console.error(
      `✗ ${label}\n  declared exportable but ABSENT from the font: ` +
        missing.slice(0, 20).map((c) => 'U+' + c.toString(16).toUpperCase()).join(' ') +
        (missing.length > 20 ? ` … (${missing.length} total)` : '')
    );
  } else {
    console.log(`✓ ${label} — covers every declared range`);
  }
}

// Spot-check the characters that motivated this change.
const samples = 'ğşıİąćłżńśźĂÂĐÊÔƠƯăâđêôơưếứộợЖЩЬЮЯїєґΑΩάéñüßÅø—…“”·№';
const notCovered = [...samples].filter((c) => !isExportable(c.codePointAt(0)));
console.log(
  notCovered.length
    ? `✗ declared coverage misses: ${notCovered.join(' ')}`
    : `✓ all ${[...samples].length} spot-check characters are declared exportable`
);
if (notCovered.length) failed++;

process.exit(failed ? 1 : 0);
