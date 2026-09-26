#!/usr/bin/env node
// Generates the hand-built fixtures:
//
//   cjk / cmyk / ding  prove the Opera build's JSON asset bundles behave
//                      exactly like the loose files Chrome and Edge ship. Each
//                      depends on an asset pdf.js has to fetch on demand; open
//                      tools/asset-parity.html against the dev server.
//   outline            a nested document outline, for the bookmarks panel and
//                      tools/bookmark-test.html (Save must append to it, never
//                      rewrite it).
//
//   node tools/make-asset-fixtures.mjs
//
// Kept apart from make-fixtures.mjs because these need no pdf-lib: that
// library always embeds its fonts, and the whole point here is NOT to.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
mkdirSync(OUT, { recursive: true });

// These three exist to prove the Opera build's JSON asset bundles behave
// exactly like the loose files Chrome/Edge ship (tools/asset-parity.html).
// pdf-lib always embeds its fonts, so they are assembled by hand: each one
// deliberately depends on an asset pdf.js must fetch.

function rawPdf(objs) {
  let pdf = '%PDF-1.7\n';
  const offsets = [];
  objs.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) pdf += `${String(o).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

const stream = (s) => `<</Length ${s.length}>>\nstream\n${s}\nendstream`;
const page = (res, contents) =>
  `<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 100]/Resources<<${res}>>/Contents ${contents} 0 R>>`;
const HEAD = [`<</Type/Catalog/Pages 2 0 R>>`, `<</Type/Pages/Kids[3 0 R]/Count 1>>`];

// Needs libs/cmaps: a predefined CMap (Shift-JIS) with a NON-embedded CID
// font. Without the CMap this renders as a completely blank page, silently.
writeFileSync(join(OUT, 'cjk.pdf'), rawPdf([
  ...HEAD,
  page('/Font<</F1 4 0 R>>', 6),
  `<</Type/Font/Subtype/Type0/BaseFont/KozMinPro-Regular/Encoding/90ms-RKSJ-H/DescendantFonts[5 0 R]>>`,
  `<</Type/Font/Subtype/CIDFontType0/BaseFont/KozMinPro-Regular/CIDSystemInfo<</Registry(Adobe)/Ordering(Japan1)/Supplement 2>>/FontDescriptor 7 0 R/DW 1000>>`,
  stream(`BT /F1 24 Tf 20 40 Td <93FA967B8CEA> Tj ET`), // 日本語
  `<</Type/FontDescriptor/FontName/KozMinPro-Regular/Flags 4/FontBBox[0 -120 1000 880]/ItalicAngle 0/Ascent 880/Descent -120/CapHeight 700/StemV 80>>`,
]));

// Needs libs/iccs: DeviceCMYK swatches. With the profile the first is
// #ea028c; with pdf.js's built-in approximation it is #fb3199.
writeFileSync(join(OUT, 'cmyk.pdf'), rawPdf([
  ...HEAD,
  page('', 4),
  stream(`0 1 0 0 k 10 10 80 80 re f
1 0 0 0 k 110 10 80 80 re f
0.6 0.4 0.4 1 k 210 10 80 80 re f`),
]));

// Needs libs/standard_fonts: Symbol and ZapfDingbats are the only standard-14
// faces pdf.js fetches font data for even when using system fonts, because
// nothing on the system substitutes for them.
writeFileSync(join(OUT, 'ding.pdf'), rawPdf([
  ...HEAD,
  page('/Font<</D 4 0 R/S 5 0 R>>', 6),
  `<</Type/Font/Subtype/Type1/BaseFont/ZapfDingbats>>`,
  `<</Type/Font/Subtype/Type1/BaseFont/Symbol>>`,
  stream(`BT /D 36 Tf 20 55 Td (34567) Tj ET
BT /S 36 Tf 20 15 Td (abgd) Tj ET`),
]));

// A book-style outline: "Chapter 1" starts open (/Count 1) with a nested
// "Section 1.1" that lands 100pt down page 2 (/XYZ), then "Chapter 2" on page
// 3 via /Fit. Covers nesting, the open/closed flag and two destination kinds.
{
  const content = (rgb) => stream(`${rgb} rg 20 20 260 460 re f`);
  const pageAt = (n) =>
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 500]/Contents ${n} 0 R>>`;
  writeFileSync(join(OUT, 'outline.pdf'), rawPdf([
    `<</Type/Catalog/Pages 2 0 R/Outlines 9 0 R>>`,
    `<</Type/Pages/Kids[3 0 R 4 0 R 5 0 R]/Count 3>>`,
    pageAt(6), pageAt(7), pageAt(8),
    content('0 0 1'), content('0 1 0'), content('1 0 0'),
    `<</Type/Outlines/First 10 0 R/Last 12 0 R/Count 3>>`,
    `<</Title(Chapter 1)/Parent 9 0 R/Next 12 0 R/First 11 0 R/Last 11 0 R/Count 1/Dest[3 0 R/XYZ null 500 null]>>`,
    `<</Title(Section 1.1)/Parent 10 0 R/Dest[4 0 R/XYZ null 400 null]>>`,
    `<</Title(Chapter 2)/Parent 9 0 R/Prev 10 0 R/Dest[5 0 R/Fit]>>`,
  ]));
}
