// Which characters typed notes can carry into an exported PDF.
//
// The export embeds a subset of Noto Sans (libs/fonts/), which covers Latin
// including all its extensions, Greek, Cyrillic and Vietnamese. It does NOT
// cover CJK, Arabic, Hebrew, Devanagari or Thai — those need either a much
// larger font or, for Arabic and Indic scripts, text shaping that pdf-lib
// cannot do. Characters outside the ranges below become "?" in the saved
// file, so the viewer warns before writing rather than corrupting silently.
//
// The worker
// sanitises against the embedded font's REAL character set (authoritative);
// this list is the main thread's cheap mirror of it, and
// `node tools/check-font-coverage.mjs` asserts the two agree.

// GENERATED from libs/fonts/*.ttf — the intersection of what BOTH faces can
// draw. Do not hand-edit: `node tools/check-font-coverage.mjs` asserts this
// list and the shipped fonts agree exactly, so a stale range here would make
// the pre-save warning lie about what survives.
const RANGES = [
  [0x0020, 0x007e], // Basic Latin
  [0x00a0, 0x024f], // Latin-1 Supplement
  [0x0300, 0x0377], // Combining marks
  [0x037a, 0x037f], // Greek
  [0x0384, 0x038a], // Greek
  [0x038c, 0x038c], // Greek
  [0x038e, 0x03a1], // Greek
  [0x03a3, 0x03e1], // Greek
  [0x03f0, 0x052f], // Greek
  [0x1e00, 0x1eff], // Latin Extended Additional
  [0x2000, 0x2064], // General Punctuation
  [0x2066, 0x206f], // General Punctuation
  [0x20a0, 0x20bf], // Currency
  [0x2116, 0x2116], // Letterlike
  [0xfb00, 0xfb06], // Latin ligatures
];

/** True when this code point survives export as itself. */
export function isExportable(cp) {
  if (cp === 0x0a || cp === 0x09) return true; // newline / tab
  for (const [lo, hi] of RANGES) if (cp >= lo && cp <= hi) return true;
  return false;
}

/**
 * The distinct characters in `s` that the export cannot represent.
 * Returns [] for text that will survive intact.
 */
export function unsupportedChars(s) {
  const out = new Set();
  for (const ch of String(s)) {
    const cp = ch.codePointAt(0);
    if (!isExportable(cp)) out.add(ch);
  }
  return [...out];
}

/** A rough script name for a character, for the warning message. */
export function scriptOf(ch) {
  const cp = ch.codePointAt(0);
  if (cp >= 0x4e00 && cp <= 0x9fff) return 'Chinese/Japanese';
  if (cp >= 0x3040 && cp <= 0x30ff) return 'Japanese';
  if (cp >= 0xac00 && cp <= 0xd7af) return 'Korean';
  if (cp >= 0x1100 && cp <= 0x11ff) return 'Korean';
  if (cp >= 0x0600 && cp <= 0x06ff) return 'Arabic';
  if (cp >= 0x0590 && cp <= 0x05ff) return 'Hebrew';
  if (cp >= 0x0900 && cp <= 0x097f) return 'Hindi';
  if (cp >= 0x0e00 && cp <= 0x0e7f) return 'Thai';
  if (cp >= 0x1f000) return 'emoji';
  return 'unsupported';
}

/** Scan every note on every page. `{ chars, scripts, noteCount }` */
export function scanNotes(pages) {
  const chars = new Set();
  let noteCount = 0;
  for (const pd of Object.values(pages || {})) {
    for (const note of pd.notes || []) {
      const bad = unsupportedChars(note.text || '');
      if (bad.length) {
        noteCount++;
        bad.forEach((c) => chars.add(c));
      }
    }
  }
  const scripts = [...new Set([...chars].map(scriptOf))].sort();
  return { chars: [...chars], scripts, noteCount };
}
