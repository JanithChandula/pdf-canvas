#!/usr/bin/env node
// Repackage pdf.js's binary sidecar assets as JSON.
//
// Opera's add-on uploader validates a package by FILE EXTENSION, not by
// content ("Invalid type on file: ..."). It accepts .js/.mjs/.json/.css/
// .html/.png/.ttf/.wasm and rejects everything else — including the three
// extensions pdf.js ships its on-demand assets under:
//
//   libs/cmaps/*.bcmap          CJK CMaps
//   libs/standard_fonts/*.pfb   Type-1 faces for the standard 14
//   libs/iccs/*.icc             DeviceCMYK colour profile
//
// (Its .wasm decoders are fine — the validator walked past all four of them
// to flag the .pfb that follows in zip order.)
//
// Dropping the CMaps is not an option: a CJK PDF that uses a predefined CMap
// with a non-embedded font renders as a COMPLETELY BLANK page, with no error.
// So the Opera build ships them base64-encoded inside .json instead and feeds
// them to pdf.js through a BinaryDataFactory. See viewer/asset-bundle.js.
//
//   node tools/make-asset-bundles.mjs           regenerate
//   node tools/make-asset-bundles.mjs --check   verify they match libs/
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'libs', 'bundles');

// Split rather than combined: a CJK document should not also pull down 1 MB
// of standard fonts it will never ask for. Each is fetched at most once, the
// first time pdf.js requests something from it.
const BUNDLES = {
  'cmaps.json': 'libs/cmaps',
  'standard-fonts.json': 'libs/standard_fonts',
};

// The asset directories also hold LICENSE files. Those must keep shipping as
// readable files in every package, so they are excluded here rather than
// buried base64-encoded inside a bundle.
const ASSET = /\.(bcmap|pfb|ttf)$/;

function build(dir) {
  const src = join(ROOT, dir);
  const files = readdirSync(src).filter((f) => ASSET.test(f)).sort();
  if (!files.length) throw new Error(`${dir} is empty`);
  const out = {};
  for (const f of files) out[f] = readFileSync(join(src, f)).toString('base64');
  return JSON.stringify(out);
}

const check = process.argv.includes('--check');
let stale = 0;
mkdirSync(OUT, { recursive: true });
for (const [name, dir] of Object.entries(BUNDLES)) {
  const json = build(dir);
  const path = join(OUT, name);
  if (check) {
    const have = existsSync(path) ? readFileSync(path, 'utf8') : '';
    if (have !== json) {
      console.error(`✗ libs/bundles/${name} is stale — run: node tools/make-asset-bundles.mjs`);
      stale++;
    }
    continue;
  }
  writeFileSync(path, json);
  const n = Object.keys(JSON.parse(json)).length;
  console.log(`${name}: ${n} files, ${(json.length / 1048576).toFixed(2)} MB`);
}
process.exit(stale ? 1 : 0);
