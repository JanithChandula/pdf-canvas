// Forgiving text matching shared by document search and bookmark search.
//
// Case- and accent-insensitive ("resume" finds "Résumé"), and NFKD folds
// ligatures and full-width forms (the "ﬁ" ligature matches "fi"). Runs of
// whitespace count as one space, so a phrase still matches across a PDF's
// line breaks. `fold` keeps a map back to the original string, so a match
// can be highlighted on the exact characters the reader sees.

/**
 * @returns {{ norm: string, map: number[] }} map[i] is the index in `s` of
 *   the character that produced norm[i]; map[norm.length] === s.length.
 */
export function fold(s) {
  let norm = '';
  const map = [];
  let prevSpace = true; // also trims leading whitespace
  for (let i = 0; i < s.length; ) {
    const cp = s.codePointAt(i);
    const ch = String.fromCodePoint(cp);
    let f;
    if (cp < 0x80) {
      // Plain ASCII: nothing to decompose. Most PDF text is, and search
      // folds every page of an 800-page book, so skip normalize() for it.
      f = cp <= 0x20 && /\s/.test(ch) ? ' ' : ch.toLowerCase();
    } else {
      f = ch.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase();
      if (/^\s+$/u.test(f)) f = ' ';
    }
    if (f === ' ') {
      if (prevSpace) {
        i += ch.length;
        continue;
      }
      prevSpace = true;
    } else if (f) {
      prevSpace = false;
    }
    for (let k = 0; k < f.length; k++) map.push(i);
    norm += f;
    i += ch.length;
  }
  map.push(s.length);
  return { norm, map };
}

/** A query folded the same way, without its surrounding spaces. */
export function foldQuery(q) {
  return fold(q).norm.trim();
}

/**
 * Every match of `needle` (already folded) in a folded text, as [start, end)
 * ranges in the ORIGINAL string. Non-overlapping, left to right.
 */
export function findAll(folded, needle, limit = Infinity) {
  const out = [];
  if (!needle) return out;
  const { norm, map } = folded;
  let from = 0;
  while (out.length < limit) {
    const at = norm.indexOf(needle, from);
    if (at < 0) break;
    const end = at + needle.length;
    out.push([map[at], map[end]]);
    from = end;
  }
  return out;
}

/**
 * Put `text` into `el`, wrapping each match of the folded `needle` in
 * <mark>. Uses text nodes only, never innerHTML: titles come from the PDF.
 */
export function markMatches(el, text, needle) {
  el.textContent = '';
  const hits = needle ? findAll(fold(text), needle) : [];
  let last = 0;
  for (const [a, b] of hits) {
    if (a > last) el.append(text.slice(last, a));
    const m = document.createElement('mark');
    m.textContent = text.slice(a, b);
    el.append(m);
    last = b;
  }
  if (last < text.length) el.append(text.slice(last));
  return hits.length > 0;
}
