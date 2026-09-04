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
// Output:  { ok: true, bytes: Uint8Array } | { ok: false, error }

import {
  PDFDocument,
  PDFHexString,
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
  const { bytes, pages, blanks = [] } = e.data;
  try {
    // ignoreEncryption: tolerate the common owner-password-only PDFs that
    // PDF.js happily renders.
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });

    // Blank pages the user inserted, FIRST — `pages[].pageIndex` below is
    // each page's index in the finished document, so the blanks have to be
    // in place before anything is drawn. The indices arrive ascending, and
    // inserting in that order leaves every later index still correct.
    for (const b of blanks) {
      doc.insertPage(b.index, [b.w, b.h]);
    }

    for (const p of pages) {
      await processPage(doc, p);
    }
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
    const out = await doc.save();
    self.postMessage({ ok: true, bytes: out }, [out.buffer]);
  } catch (err) {
    self.postMessage({ ok: false, error: String((err && err.message) || err) });
  }
};

async function processPage(
  doc,
  {
    pageIndex,
    stretch,
    mL,
    mR,
    strokes,
    images,
    highlights = [],
    notes = [],
    arrows = [],
    boxes = [],
  }
) {
  const page = doc.getPage(pageIndex);
  const rot = normalizeRotation(page.getRotation().angle);

  // `stretch` is the legacy right-only field; mL/mR supersede it.
  const marginL = mL ?? 0;
  const marginR = mR ?? Math.max(0, (stretch || 1) - 1);
  if (marginL > 0 || marginR > 0) expandBoxes(page, rot, marginL, marginR);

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
    const d = (NOTE_BASELINE + i * NOTE_LINE_HEIGHT) * note.size;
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
