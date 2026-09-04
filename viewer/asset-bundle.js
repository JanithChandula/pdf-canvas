// Serves pdf.js's on-demand assets from JSON bundles instead of loose files.
//
// Only the Opera build uses this. Opera's uploader rejects .bcmap, .pfb and
// .icc by extension, so that package ships libs/bundles/*.json in place of
// libs/cmaps/ and libs/standard_fonts/ (see tools/make-asset-bundles.mjs).
// Chrome and Edge take the loose files and never load this module's factory.
//
// pdf.js only consults a BinaryDataFactory when `useWorkerFetch` is false,
// which moves every asset fetch from the worker onto this thread. That has
// one measured side effect: QCMS — and therefore ICC colour management — is
// hard-disabled in that mode, so DeviceCMYK renders with pdf.js's built-in
// approximation (magenta #ea028c -> #fb3199). Nothing else differs; CMaps and
// standard fonts load identically on either path. That is why the loss is
// confined to the one store that forces our hand.

const BUNDLE_FOR = {
  cMapUrl: 'cmaps.json',
  standardFontDataUrl: 'standard-fonts.json',
};

const cache = new Map(); // bundle name -> Promise<Record<string, string>>

function bundle(name, base) {
  let p = cache.get(name);
  if (!p) {
    p = fetch(base + name).then((r) => {
      if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
      return r.json();
    });
    // A failed fetch must not poison the cache for a later retry.
    p.catch(() => cache.delete(name));
    cache.set(name, p);
  }
  return p;
}

function decode(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Mirrors pdf.js's BaseBinaryDataFactory contract: constructed with the three
// URL options, and asked for {kind, filename} -> Uint8Array.
export class BundledBinaryDataFactory {
  constructor({ bundleUrl, wasmUrl } = {}) {
    this.bundleUrl = bundleUrl;
    this.wasmUrl = wasmUrl;
  }

  async fetch({ kind, filename }) {
    // The WASM decoders keep an extension Opera accepts, so they stay loose
    // files and are fetched normally — just from this thread rather than the
    // worker's.
    if (kind === 'wasmUrl') {
      const r = await fetch(this.wasmUrl + filename);
      if (!r.ok) throw new Error(`${filename}: HTTP ${r.status}`);
      return new Uint8Array(await r.arrayBuffer());
    }

    const name = BUNDLE_FOR[kind];
    if (!name) throw new Error(`Unsupported asset kind: ${kind}`);
    const files = await bundle(name, this.bundleUrl);
    const b64 = files[filename];
    // pdf.js asks for CMaps and standard fonts speculatively; a miss is a
    // normal outcome for a font we do not carry, and it expects a throw.
    if (b64 === undefined) throw new Error(`${filename} is not in ${name}`);
    return decode(b64);
  }
}

// pdf.js constructs the factory itself, passing only its own URL options, so
// bind ours in first.
export function bundledFactory({ bundleUrl, wasmUrl }) {
  return class extends BundledBinaryDataFactory {
    constructor() {
      super({ bundleUrl, wasmUrl });
    }
  };
}
