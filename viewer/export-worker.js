import {safePdfLinkUrl} from './pdf-links.js';
import {linkText,linkTextMetrics,fitLinkText,linkTextHitRect} from './link-appearance.js';
import {removeSourcePages} from './page-structure.js';
import { layoutLines, visualPointToPdf } from './page-layouts.js';
// Export engine. Runs as a *module Web Worker inside the viewer page* rather
// than an MV3 Offscreen Document: chrome.runtime messaging is JSON-only, so
// an offscreen document would force base64 round-trips of the whole PDF,
// while a worker receives the ArrayBuffer as a zero-copy transferable and
// keeps the UI thread free.
//
// Input :  { bytes, blanks, pages: [{ pageIndex, mL, mR, strokes, ... }] }
//   blanks : [{ index, w, h }] blank pages to insert, ascending by FINAL index
//   pageIndex: index in the FINISHED document (after blanks are inserted)
//   mL/mR : left & right margins in page-width units (legacy: `stretch`)
//   strokes: [{ color, size, sim, points: [[x, y, pressure]] }]  (PDF points)
//   arrows : [{ color, size, x1, y1, x2, y2 }]  (tail -> head, PDF points)
//   boxes  : [{ color, size, x, y, w, h }]  hollow outline, PDF points
//   images : [{ bytes, mime, cx, cy, w, h }]  (center + visual size, PDF pts)
//   notes  : [{ color, size, x, y, w, text }]  (top-left + wrap width, PDF pts)
//   bookmarks: [{ index, title, auto }] the user's page bookmarks, ascending
//            by FINAL index; they REPLACE the ones a previous save appended
//            (see replaceOwnBookmarks), after the document's own entries.
//            auto = unnamed, shown as "Page N" and renumbering in the viewer
// Output:  { ok: true, bytes: Uint8Array }
//        | { ok: false, error, code?: 'encrypted', stage, stack }

import {
  PDFDocument,
  PDFHexString,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  StandardFonts,
  BlendMode,
  LineCapStyle,
  degrees,
  rgb,
} from '../libs/pdf-lib.esm.min.js';
import fontkit from '../libs/fontkit.esm.js';
import {
  strokeOutline,
  outlineToSvgPath,
  arrowGeometry,
  NOTE_LINE_HEIGHT,
  NOTE_BASELINE,
} from './ink.js';

// Typed notes are drawn with an embedded subset of Noto Sans rather than the
// standard Helvetica. Helvetica is WinAnsi-encoded — Latin-1 only — so it
// turned every Polish ł, Turkish ğ, Vietnamese ế and all Cyrillic into "?".
// Noto Sans covers Latin (all extensions), Greek, Cyrillic and Vietnamese.
// It does NOT cover CJK, Arabic, Devanagari or Thai; those still degrade, and
// the viewer warns about them before saving (see viewer/text-coverage.js).
const FONT_URLS = {
  regular: new URL('../libs/fonts/NotoSans-Regular.ttf', import.meta.url),
  bold: new URL('../libs/fonts/NotoSans-Bold.ttf', import.meta.url),
};

// Fetched once per worker; the worker is created and terminated per save, so
// this is effectively per-export.
let fontBytesPromise = null;
function fontBytes() {
  fontBytesPromise ??= Promise.all([
    fetch(FONT_URLS.regular).then((r) => r.arrayBuffer()),
    fetch(FONT_URLS.bold).then((r) => r.arrayBuffer()),
  ]);
  return fontBytesPromise;
}

// Keyed by document: an embedded font belongs to the doc that embedded it.
const fontCache = new WeakMap();

async function getFonts(doc) {
  const hit = fontCache.get(doc);
  if (hit) return hit;

  let fonts;
  try {
    doc.registerFontkit(fontkit);
    const [reg, bold] = await fontBytes();
    // subset: true keeps only the glyphs actually used — a page of notes adds
    // a few KB rather than the whole 100 KB face.
    const [regular, boldFont] = await Promise.all([
      doc.embedFont(reg, { subset: true }),
      doc.embedFont(bold, { subset: true }),
    ]);
    const set = new Set(regular.getCharacterSet());
    fonts = { regular, bold: boldFont, canEncode: (cp) => set.has(cp), unicode: true };
  } catch (err) {
    // Never fail a save over a font: fall back to the built-in Helvetica and
    // accept the Latin-1 limitation for this run.
    console.error('Noto embed failed, falling back to Helvetica:', err);
    const [regular, boldFont] = await Promise.all([
      doc.embedFont(StandardFonts.Helvetica),
      doc.embedFont(StandardFonts.HelveticaBold),
    ]);
    fonts = {
      regular,
      bold: boldFont,
      canEncode: (cp) =>
        cp === 0x0a || (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff),
      unicode: false,
    };
  }
  fontCache.set(doc, fonts);
  return fonts;
}

self.onmessage = async (e) => {
  const { bytes, pages, blanks = [], removedPages = [], bookmarks = [] } = e.data;
  let stage = 'load'; // reported with any failure: which step broke
  try {
    // ignoreEncryption only so the check below decides, with a clear code,
    // instead of pdf-lib throwing its own generic error.
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });

    // Encrypted = editing restrictions (an owner password; the file still
    // opens without one). pdf.js decrypts these to render them, but pdf-lib
    // cannot decrypt at all, and BOTH ways of carrying on are broken:
    //  - with compressed object streams, the page tree is inside encrypted
    //    streams pdf-lib cannot read -> "Expected instance of n, but got
    //    instance of undefined" (a user's real report);
    //  - without them, the save "succeeds" but writes a file no reader can
    //    open ("No password given") — over the original, on an in-place save.
    // Refuse instead. The viewer checks first; this is the backstop.
    if (doc.isEncrypted) {
      self.postMessage({ ok: false, code: 'encrypted', error: 'PDF is encrypted', stage });
      return;
    }

    // Blank pages the user inserted, FIRST — `pages[].pageIndex` below is
    // each page's index in the finished document, so the blanks have to be
    // in place before anything is drawn. The indices arrive ascending, and
    // inserting in that order leaves every later index still correct.
    stage = 'remove pages';
    removeSourcePages(doc,removedPages,blanks.length);
    stage = 'insert blank pages';
    for (const b of blanks) {
      doc.insertPage(b.index, [b.w, b.h]);
    }

    for (const p of pages) {
      stage = `page ${p.pageIndex + 1}`;
      await processPage(doc, p);
    }
    // After the pages: a bookmark points at a page object, and the blanks
    // above are what give every page its final index.
    stage = 'bookmarks';
    replaceOwnBookmarks(doc, bookmarks);
    // Stamp a fresh trailer /ID. PDF.js derives its document fingerprint
    // from the /ID (falling back to hashing the file's first bytes, which
    // our appended content does NOT change) — without a new ID, a saved
    // file can inherit the original's fingerprint, re-attach the stored
    // annotations on reopen, and get them baked in twice on the next save.
    const idHex = [...crypto.getRandomValues(new Uint8Array(16))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
    const id = PDFHexString.of(idHex);
    doc.context.trailerInfo.ID = doc.context.obj([id, id]);
    stage = 'write';
    const out = await doc.save();
    self.postMessage({ ok: true, bytes: out }, [out.buffer]);
  } catch (err) {
    // The stage and stack go to the viewer's console: the one-line alert is
    // all a user can see, and on its own it cannot say where it failed.
    self.postMessage({
      ok: false,
      error: String((err && err.message) || err),
      stage,
      stack: (err && err.stack) || null,
    });
  }
};

/**
 * Append the user's page bookmarks to the document outline — the panel that
 * Acrobat, Preview and Chrome all call "Bookmarks".
 *
 * Appended, never rebuilt: the document's own entries are left exactly as
 * they were, including whatever we do not model (nesting, colours, actions
 * other than go-to-page). Ours follow them at the top level. Rewriting the
 * tree instead would silently lose those details from someone's document.
 */
function appendBookmarks(doc, bookmarks) {
  const pages = doc.getPages();
  const valid = bookmarks.filter((b) => pages[b.index]);
  if (!valid.length) return valid;

  const { context, catalog } = doc;
  const OUTLINES = PDFName.of('Outlines');
  const FIRST = PDFName.of('First');
  const LAST = PDFName.of('Last');
  const NEXT = PDFName.of('Next');
  const PREV = PDFName.of('Prev');
  const COUNT = PDFName.of('Count');

  // The spec requires /Outlines to be an indirect reference, since every
  // item points back at it through /Parent. Register a direct one if some
  // writer left it inline, and create the root if there is none.
  let root = catalog.lookupMaybe(OUTLINES, PDFDict);
  let rootRef = catalog.get(OUTLINES);
  if (!root) {
    root = context.obj({ Type: 'Outlines' });
    rootRef = context.register(root);
    catalog.set(OUTLINES, rootRef);
  } else if (!(rootRef instanceof PDFRef)) {
    rootRef = context.register(root);
    catalog.set(OUTLINES, rootRef);
  }

  const refs = valid.map(() => context.nextRef());
  valid.forEach((b, i) => {
    const page = pages[b.index];
    // /XYZ with the page's top edge and null left/zoom: land on the top of
    // the page at whatever zoom the reader is already using. A bare /Fit
    // would change the reader's zoom on every jump.
    const { y, height } = page.getCropBox();
    const item = context.obj({
      // UTF-16BE: titles are shown in the reader's own UI font, so any
      // script works here — no embedded font needed, unlike note text.
      Title: PDFHexString.fromText(b.title),
      Parent: rootRef,
      Dest: [page.ref, 'XYZ', null, y + height, null],
    });
    if (i > 0) item.set(PREV, refs[i - 1]);
    if (i < refs.length - 1) item.set(NEXT, refs[i + 1]);
    context.assign(refs[i], item);
  });

  const oldLast = root.get(LAST);
  const lastItem = oldLast instanceof PDFRef ? context.lookupMaybe(oldLast, PDFDict) : null;
  if (lastItem) {
    lastItem.set(NEXT, refs[0]);
    context.lookup(refs[0], PDFDict).set(PREV, oldLast);
  } else {
    root.set(FIRST, refs[0]);
  }
  root.set(LAST, refs[refs.length - 1]);

  // The root's /Count is its number of visible items. Ours are top-level
  // and childless, so each adds exactly one. If the document had entries but
  // no /Count, leave it absent: readers recompute it, and a guess would be
  // wrong in exactly the files that nest.
  const count = root.lookupMaybe(COUNT, PDFNumber);
  if (count) root.set(COUNT, PDFNumber.of(Math.max(0, count.asNumber()) + refs.length));
  else if (!lastItem) root.set(COUNT, PDFNumber.of(refs.length));
  return valid;
}

// ------------------------------------------------ editable across saves
//
// Saving reloads the baked file under a new fingerprint, so the viewer has to
// be able to find its own outline entries again, tell them apart from the
// document's, and hand them back as editable bookmarks. A private key in the
// document Info dictionary records which entries are ours: their titles, in
// order, as the LAST top-level items. Other readers ignore unknown Info keys.
// pdf.js exposes them as metadata.info.Custom, which is how the viewer reads
// the same record (bookmarks.js, matchOwn).
//
// The record is only trusted when the outline still ends with exactly those
// titles and none of them has gained children. If another program has edited
// the outline since, nothing is claimed: those entries stay ordinary document
// bookmarks — never deleted, never duplicated.
const OWN_KEY = PDFName.of('SidePDFBookmarks');

function titleText(dict) {
  const t = dict.lookupMaybe(PDFName.of('Title'), PDFString, PDFHexString);
  return t ? t.decodeText() : '';
}

function readOwnRecord(doc) {
  const info = doc.context.lookupMaybe(doc.context.trailerInfo.Info, PDFDict);
  const raw = info && info.lookupMaybe(OWN_KEY, PDFString, PDFHexString);
  if (!raw) return null;
  try {
    const rec = JSON.parse(raw.decodeText());
    return Array.isArray(rec.items) && rec.items.length ? rec : null;
  } catch {
    return null;
  }
}

/** Unlink the entries a previous save appended, if they are still ours. */
function removeOwnBookmarks(doc) {
  const rec = readOwnRecord(doc);
  const { context, catalog } = doc;
  const root = catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict);
  if (!rec || !root) return;

  const top = [];
  const seen = new Set();
  let ref = root.get(PDFName.of('First'));
  while (ref instanceof PDFRef && !seen.has(ref.tag)) {
    seen.add(ref.tag); // a cyclic /Next chain in a damaged file must not hang
    top.push(ref);
    const item = context.lookupMaybe(ref, PDFDict);
    ref = item && item.get(PDFName.of('Next'));
  }
  const n = rec.items.length;
  if (top.length < n) return;
  const tail = top.slice(-n);
  const ours = tail.every((r, i) => {
    const item = context.lookupMaybe(r, PDFDict);
    return item && !item.get(PDFName.of('First')) && titleText(item) === rec.items[i].t;
  });
  if (!ours) return;

  const before = top[top.length - n - 1];
  if (before) {
    context.lookup(before, PDFDict).delete(PDFName.of('Next'));
    root.set(PDFName.of('Last'), before);
  } else {
    root.delete(PDFName.of('First'));
    root.delete(PDFName.of('Last'));
  }
  const count = root.lookupMaybe(PDFName.of('Count'), PDFNumber);
  if (count) root.set(PDFName.of('Count'), PDFNumber.of(Math.max(0, count.asNumber() - n)));
  for (const r of tail) context.delete(r); // pdf-lib writes every live object
}

/** Swap last save's bookmarks for the current set, and record the new set. */
function replaceOwnBookmarks(doc, bookmarks) {
  removeOwnBookmarks(doc);
  const written = appendBookmarks(doc, bookmarks);
  const info = doc.getInfoDict();
  if (written.length) {
    const items = written.map((b) => ({ t: b.title, a: b.auto ? 1 : 0 }));
    info.set(OWN_KEY, PDFHexString.fromText(JSON.stringify({ v: 1, items })));
  } else {
    info.delete(OWN_KEY);
  }
}

async function processPage(
  doc,
  {
    pageIndex,
    layout,
    stretch,
    mL,
    mR,
    strokes,
    images,
    highlights = [],
    notes = [],
    arrows = [],
    boxes = [],
    links = [],
  }
) {
  const page = doc.getPage(pageIndex);
  const rot = normalizeRotation(page.getRotation().angle);
  const originalBox = page.getCropBox();

  // `stretch` is the legacy right-only field; mL/mR supersede it.
  const marginL = mL ?? 0;
  const marginR = mR ?? Math.max(0, (stretch || 1) - 1);
  if (marginL > 0 || marginR > 0) expandBoxes(page, rot, marginL, marginR);

  if(layout){
    const w=rot%180?originalBox.height:originalBox.width,h=rot%180?originalBox.width:originalBox.height;
    for(const [x1,y1,x2,y2] of layoutLines(layout,w,h,marginL,marginR)){
      const [ax,ay]=visualPointToPdf(x1,y1,originalBox,rot),[bx,by]=visualPointToPdf(x2,y2,originalBox,rot);
      page.drawLine({start:{x:ax,y:ay},end:{x:bx,y:by},thickness:layout.lineWidth,color:hexToRgb(layout.color)});
    }
  }

  // Link text and its native PDF annotation are drawn together below.
  const visibleLinks=[];
  for(const link of links){
    const url=safePdfLinkUrl(link.url),rect=link.rect;
    if(!url || !Array.isArray(rect) || rect.length!==4 || !rect.every(Number.isFinite) || rect[2]<=rect[0] || rect[3]<=rect[1])continue;
    visibleLinks.push(link);
  }

  // Paint order mirrors the on-screen stacking (bottom -> top): highlights
  // (multiply-blended so text stays legible), then IMAGES as the lowest
  // annotation layer, then ink strokes, then typed notes on top.
  for (const hl of highlights) {
    const color = hexToRgb(hl.color);
    for (const [x, y, width, height] of hl.rects) {
      page.drawRectangle({
        x,
        y,
        width,
        height,
        color,
        blendMode: BlendMode.Multiply,
      });
    }
  }

  for (const im of images) {
    const embedded =
      im.mime === 'image/png'
        ? await doc.embedPng(im.bytes)
        : await doc.embedJpg(im.bytes);
    drawImageUpright(page, embedded, im, rot);
  }

  for (const s of strokes) {
    // Annotation coords are y-up PDF user space. drawSvgPath interprets the
    // path as y-down from its (x, y) anchor, so serialize with y negated and
    // anchor at the origin: plottedY = 0 - (-y) = y. This is the single
    // y-flip in the pipeline (coords.js handled screen->PDF already).
    const flipped = s.points.map(([x, y, p]) => [x, -y, p]);
    const outline = strokeOutline(flipped, s.size, s.sim);
    const path = outlineToSvgPath(outline);
    if (!path) continue;
    page.drawSvgPath(path, { x: 0, y: 0, color: hexToRgb(s.color) });
  }

  for (const a of arrows) {
    const geo = arrowGeometry(a.x1, a.y1, a.x2, a.y2, a.size);
    if (!geo) continue;
    const color = hexToRgb(a.color);
    // Shaft: drawLine works in native y-up user space (no flip needed).
    page.drawLine({
      start: { x: a.x1, y: a.y1 },
      end: { x: geo.base[0], y: geo.base[1] },
      thickness: a.size,
      color,
      lineCap: LineCapStyle.Round,
    });
    // Head: filled triangle via drawSvgPath, which is y-down from its anchor,
    // so negate y (same single flip the strokes use above).
    const [h0, tip, h2] = geo.head;
    const headPath =
      `M ${h0[0]} ${-h0[1]} L ${tip[0]} ${-tip[1]} ` +
      `L ${h2[0]} ${-h2[1]} Z`;
    page.drawSvgPath(headPath, { x: 0, y: 0, color });
  }

  for (const b of boxes) {
    // Outline only. pdf-lib defaults to a black fill *only* when neither
    // `color` nor `borderColor` is given, so passing borderColor alone
    // leaves the middle transparent. Coordinates are already axis-aligned
    // in user space, so no rotation is applied.
    page.drawRectangle({
      x: b.x,
      y: b.y,
      width: b.w,
      height: b.h,
      borderColor: hexToRgb(b.color),
      borderWidth: b.size,
    });
  }

  if (notes.length) {
    const fonts = await getFonts(doc);
    for (const note of notes) {
      drawNoteUpright(page, fonts, note, rot);
    }
  }
  if(visibleLinks.length){
    const fonts=await getFonts(doc);
    for(const link of visibleLinks)drawLinkText(doc,page,fonts,link,rot);
  }
}

function drawLinkText(doc,page,fonts,link,rot) {
  const [x1,y1,x2,y2]=link.rect;
  const width=rot%180?y2-y1:x2-x1,height=rot%180?x2-x1:y2-y1;
  const {padding,size,maxWidth,baseline}=linkTextMetrics(width,height);
  const text=fitLinkText(sanitize(linkText(link),fonts),maxWidth,t=>fonts.regular.widthOfTextAtSize(t,size),fonts.canEncode(0x2026)?'…':'...');
  if(!text)return;
  const topLeft=({0:[x1,y2],90:[x1,y1],180:[x2,y1],270:[x2,y2]})[rot];
  const [dx,dy]=VISUAL_DOWN[rot],rx=-dy,ry=dx,color=hexToRgb('#2563eb');
  const x=topLeft[0]+rx*padding+dx*baseline,y=topLeft[1]+ry*padding+dy*baseline;
  page.drawText(text,{x,y,size,font:fonts.regular,color,rotate:degrees(rot)});
  const underline=size*.15,length=fonts.regular.widthOfTextAtSize(text,size);
  page.drawLine({start:{x:x+dx*underline,y:y+dy*underline},end:{x:x+dx*underline+rx*length,y:y+dy*underline+ry*length},thickness:Math.max(.3,size/18),color});
  // Only the visible label is clickable, including when it is truncated.
  const hitRect=linkTextHitRect(link.rect,rot,length);
  if(hitRect)page.node.addAnnot(doc.context.register(doc.context.obj({
    Type:'Annot',Subtype:'Link',Rect:hitRect,Border:[0,0,0],
    A:{S:'URI',URI:PDFString.of(safePdfLinkUrl(link.url))},
  })));
}

// Direction that is visually "down" on screen, per /Rotate, in user space.
const VISUAL_DOWN = { 0: [0, -1], 90: [1, 0], 180: [0, 1], 270: [-1, 0] };

/**
  * Replace characters the embedded font has no glyph for (keeps \n).
  *
  * Asks the FONT rather than assuming an encoding: with Noto Sans embedded
  * this passes Cyrillic, Greek, Vietnamese and all of Latin Extended through
  * untouched, and only falls back to "?" for scripts we genuinely cannot
  * draw (CJK, Arabic, Devanagari, Thai). The viewer warns about those before
  * the save runs, so this is the last line of defence rather than the policy.
  */
function sanitize(s, fonts) {
  let out = '';
  for (const ch of String(s)) {
    const cp = ch.codePointAt(0);
    out += ch === '\n' || fonts.canEncode(cp) ? ch : '?';
  }
  return out;
}

/** Note runs, migrating records saved before rich text existed. */
function noteRuns(note) {
  if (Array.isArray(note.runs) && note.runs.length) return note.runs;
  return note.text ? [{ t: note.text, b: false }] : [];
}

/** Runs -> one token list per paragraph; tokens keep words and spaces apart. */
function tokenizeRuns(runs, fonts) {
  const paras = [[]];
  for (const run of runs) {
    sanitize(run.t, fonts)
      .split('\n')
      .forEach((part, i) => {
        if (i) paras.push([]);
        for (const piece of part.split(/(\s+)/)) {
          if (piece) {
            paras[paras.length - 1].push({
              t: piece,
              b: !!run.b,
              space: /^\s+$/.test(piece),
            });
          }
        }
      });
  }
  return paras;
}

/**
 * Greedy word-wrap to `maxWidth` (PDF points), measuring every token with its
 * own weight's metrics so mixed bold/regular lines break where the on-screen
 * box breaks. Returns an array of lines, each a token list. Long unbreakable
 * words are split character-by-character (CSS uses overflow-wrap: anywhere).
 * Non-finite maxWidth = no wrapping (legacy notes saved before widths).
 */
function wrapNoteRuns(runs, fonts, size, maxWidth) {
  const fontFor = (tok) => (tok.b ? fonts.bold : fonts.regular);
  const width = (tok) => fontFor(tok).widthOfTextAtSize(tok.t, size);
  const lines = [];
  for (const tokens of tokenizeRuns(runs, fonts)) {
    let line = [];
    let lineW = 0;
    const flush = () => {
      lines.push(line);
      line = [];
      lineW = 0;
    };
    for (const tok of tokens) {
      if (!line.length && tok.space) continue; // no leading space on a line
      const w = width(tok);
      if (!Number.isFinite(maxWidth) || lineW + w <= maxWidth) {
        line.push(tok);
        lineW += w;
        continue;
      }
      if (tok.space) {
        flush(); // break at the space and drop it
        continue;
      }
      if (line.length) flush();
      if (w <= maxWidth) {
        line = [tok];
        lineW = w;
        continue;
      }
      // Single token wider than the box — hard-split it.
      let chunk = '';
      for (const ch of tok.t) {
        const next = { t: chunk + ch, b: tok.b };
        if (chunk && width(next) > maxWidth) {
          line = [{ t: chunk, b: tok.b }];
          flush();
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      if (chunk) {
        line = [{ t: chunk, b: tok.b }];
        lineW = width(line[0]);
      }
    }
    flush();
  }
  return lines;
}

/**
 * Draw a typed note so its first line's visual top-left lands on the stored
 * (x, y) anchor, upright on rotated pages. Text is wrapped to the note's box
 * width; lines step NOTE_LINE_HEIGHT*size apart along the visual-down axis,
 * with the first baseline NOTE_BASELINE*size below the top — mirroring the
 * note div's CSS line boxes.
 */
function drawNoteUpright(page, fonts, note, rot) {
  const [dx, dy] = VISUAL_DOWN[rot];
  // Text advances along the axis perpendicular to "down" (down rotated 90°
  // counter-clockwise), so bold and regular runs chain correctly on rotated
  // pages as well as upright ones.
  const rx = -dy;
  const ry = dx;
  const color = hexToRgb(note.color);
  const maxWidth = note.w > 0 ? note.w : Infinity;
  const lines = wrapNoteRuns(noteRuns(note), fonts, note.size, maxWidth);
  for (let i = 0; i < lines.length; i++) {
    const customStep = Number.isFinite(note.lineStep) && note.lineStep >= 8 && note.lineStep <= 120 ? note.lineStep : NOTE_LINE_HEIGHT * note.size;
    const baseline = NOTE_BASELINE * note.size + (customStep - NOTE_LINE_HEIGHT * note.size) / 2;
    const d = baseline + i * customStep;
    const baseX = note.x + dx * d;
    const baseY = note.y + dy * d;
    // Merge neighbouring tokens of the same weight so each line costs one
    // drawText per weight change — pdf-lib adds a font resource entry per
    // call, so drawing token-by-token would bloat the page's resource dict.
    const chunks = [];
    for (const tok of lines[i]) {
      const last = chunks[chunks.length - 1];
      if (last && last.b === tok.b) last.t += tok.t;
      else chunks.push({ t: tok.t, b: tok.b });
    }

    let adv = 0; // distance along the line already consumed
    for (const chunk of chunks) {
      const font = chunk.b ? fonts.bold : fonts.regular;
      if (chunk.t.trim()) {
        try {
          page.drawText(chunk.t, {
            x: baseX + rx * adv,
            y: baseY + ry * adv,
            size: note.size,
            font,
            color,
            rotate: degrees(rot),
          });
        } catch {
          /* skip an unrenderable chunk rather than failing the export */
        }
      }
      adv += font.widthOfTextAtSize(chunk.t, note.size);
    }
  }
}

function normalizeRotation(angle) {
  return ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
}

/**
 * Grow the page along its VISUAL right edge. Viewers display the CropBox, so
 * that is what gets stretched; the MediaBox is then expanded to the union of
 * itself and the new CropBox (it must always contain it). Which user-space
 * direction "visual right" is depends on /Rotate:
 *   0 -> +x , 90 -> +y , 180 -> -x , 270 -> -y
 * (matching the PDF.js viewport transform the annotations were captured in).
 */
function expandBoxes(page, rot, mL, mR) {
  const cb = page.getCropBox();
  const mb = page.getMediaBox();
  const nc = { x: cb.x, y: cb.y, width: cb.width, height: cb.height };
  // Margins are given in page-width units on the *visual* left/right; which
  // user-space axis and direction that is depends on /Rotate. For 0 and 180
  // the page grows horizontally, for 90/270 vertically, and the box origin
  // moves whenever growth happens in the negative direction.
  const left = cb.width * mL;
  const right = cb.width * mR;
  const up = cb.height * mL;
  const down = cb.height * mR;
  if (rot === 0) {
    nc.x -= left;
    nc.width += left + right;
  } else if (rot === 90) {
    nc.y -= up;
    nc.height += up + down;
  } else if (rot === 180) {
    nc.x -= right;
    nc.width += left + right;
  } else {
    nc.y -= down;
    nc.height += up + down;
  }
  page.setCropBox(nc.x, nc.y, nc.width, nc.height);

  const x1 = Math.min(mb.x, nc.x);
  const y1 = Math.min(mb.y, nc.y);
  const x2 = Math.max(mb.x + mb.width, nc.x + nc.width);
  const y2 = Math.max(mb.y + mb.height, nc.y + nc.height);
  page.setMediaBox(x1, y1, x2 - x1, y2 - y1);
}

/**
 * Place an image so it appears upright and centered at (cx, cy) even on
 * rotated pages. /Rotate r turns the page r degrees clockwise at display
 * time, so the image is pre-rotated r degrees counter-clockwise in user
 * space. pdf-lib rotates around the (x, y) anchor (the image's bottom-left
 * corner before rotation), so the anchor is back-computed from the center:
 * A = C - R(theta) * (w/2, h/2).
 */
function drawImageUpright(page, embedded, im, rot) {
  const th = (rot * Math.PI) / 180;
  const cos = Math.cos(th);
  const sin = Math.sin(th);
  const x = im.cx - (im.w / 2) * cos + (im.h / 2) * sin;
  const y = im.cy - (im.w / 2) * sin - (im.h / 2) * cos;
  page.drawImage(embedded, {
    x,
    y,
    width: im.w,
    height: im.h,
    rotate: degrees(rot),
  });
}

function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
