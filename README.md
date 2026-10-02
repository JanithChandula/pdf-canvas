# PDF Note Taker

*(working title during development: “Infinite Margin PDF Viewer”)*

A zero-cost, fully client-side Chrome extension (Manifest V3) that replaces
Chrome's PDF viewer with a workspace where individual pages can be **stretched
horizontally** to create blank margins. You can handwrite in the margins
(stylus pressure supported), drop or paste images, and **export a real PDF**
with everything baked into the pages — the page boxes are physically expanded,
so the notes survive in any PDF reader.

Everything runs locally: PDF.js renders, pdf-lib rewrites the binary in a Web
Worker, annotations persist in IndexedDB. No servers, no accounts.

## Install (unpacked)

1. Open `chrome://extensions`, enable **Developer mode**.
2. **Load unpacked** → select this folder.
3. Optional, for local files: open the extension's details page and enable
   **Allow access to file URLs**.

Then navigate to any `.pdf` URL — the viewer takes over. The toolbar icon
opens an empty viewer with an *Open PDF…* picker, which works without any
interception. That opening screen carries the **sidepdf** brand lockup —
the icon artwork redrawn as inline SVG so it stays crisp at logo size, the
wordmark, and *PDF Note Taker & Editor* underneath. Load failures get their
own `#empty-error` element rather than overwriting the tagline.

## Using it

- **First-run tour**: a short guided tour spotlights the tools, page
  stretching, inserting a blank page, images, bookmarks (the toolbar panel,
  then the marker on the page itself — hover-only, so the step reveals it),
  search (with its Ctrl/Cmd+F shortcut), and Save. The opening step is a
  wide two-column modal (illustration drawn inline as SVG, `welcomeArt()`);
  every later step is a compact coachmark with a pointer aimed at whatever it
  describes. Opening straight into a PDF runs the full
  tour continuously; launching the empty viewer (toolbar icon, no PDF) starts
  the tour too but with an extra **“Open a PDF”** gate step — it pauses there
  and auto-continues into the rest once you open a file. It shows once
  (remembered in `localStorage`); replay it anytime from the console with
  `pdfNoteTaker.startTour()`.
- Hover a page → **+** on either side widens that side's margin (up to 3 page
  widths each, independently). The **left** margin gives you a Cornell-style
  cue column, the **right** a wide notes column; dashed rules mark where the
  original page starts and ends. Margins are per page.
- The toolbar page number is editable: type a page and press Enter (or just
  click away) to jump straight to it; it keeps tracking as you scroll.
- Pages are **centred** in the workspace rather than pinned left. The stack is
  `max-content` wide, so a page stretched past the viewport still scrolls
  horizontally to both edges; narrower pages centre within it.
- **Full screen** (toolbar button or `F`, `Esc` to leave) hands the browser
  chrome's height back to the page. It fullscreens the whole viewer rather
  than just the page stack, so the toolbar comes along and you can still
  annotate what you're reading. The button's icon and label follow
  `fullscreenchange`, not the click, so pressing `Esc` or `F11` leaves it
  showing the truth; where the API is unavailable the button is hidden
  rather than offered and broken.
- Tools live in a segmented control in the toolbar: **pan**, **pen**
  (pressure-sensitive with a stylus), **arrow** (drag tail→head to point at
  something), **box** (drag a hollow rectangle; hold Shift for a square),
  **highlighter**, **text**, and **eraser** (removes strokes, arrows, boxes
  and highlights). `V` / `P` / `A` / `R` / `H` / `T` / `E` switch tools,
  `Ctrl/Cmd+Z` undoes. The colour swatch and pen-size slider are
  **contextual** — only the controls the active tool actually uses are shown
  (pen, arrow & box → colour + size, text → colour, highlighter → its own
  colour), so the toolbar stays uncluttered. Narrow windows progressively
  drop the size slider and the Save label rather than wrapping.
- **Boxes** are outline-only — the middle stays transparent so the page
  shows through. pdf-lib only falls back to a black fill when *neither*
  `color` nor `borderColor` is given, so the export passes `borderColor`
  alone. They're stored axis-aligned in PDF space, which stays correct on
  rotated pages, and only the outline is erasable (not the hollow middle).
- **Arrows** share the ink layer and the pen's colour/size. On export the
  shaft is drawn as a stroked line and the head as a filled triangle, both
  baked into the page (verified in the exported content stream).
- **Highlighter**: select text on the page like normal text selection —
  releasing the mouse turns the selection into a tight per-line highlight
  (its own color swatch in the toolbar; multiply-blended so text stays
  legible).
- **Text**: click anywhere (page or margin) and type; Enter adds lines,
  Escape finishes. Each note has a **fixed box width** — text wraps within it
  and the box grows downward, so a pasted paragraph stays inside the page
  instead of running off the edge. The right-edge handle **resizes the box
  width** (text reflows; the font is unchanged), and the **left-edge grip**
  moves the whole box (with its text) in any tool, even while typing. A
  floating toolbar over the selected note has a colour swatch, **A− / A+
  font-size buttons**, a **B (bold)** button, and delete. Select any part of
  the text and hit **B** (or `Ctrl/Cmd+B`) to bold just that range; with
  nothing selected it bolds the whole note. Bold survives export — the
  baked PDF uses embedded Noto Sans Bold for those runs. Double-click to
  re-edit. Exported notes are real selectable PDF text, wrapped to the box
  width using the embedded font's own metrics.
- **Scripts in exported notes.** You can *type* anything — the note editor is
  a plain contenteditable, so IME composition (Japanese, Korean, Chinese),
  Arabic, Hindi and Thai all work, display correctly and persist. What Save
  can bake is narrower: the export embeds a subset of Noto Sans covering
  Latin (all extensions), Greek, Cyrillic and Vietnamese, so **en, es, fr, de,
  pt, it, nl, id, pl, tr, vi, ru, uk** survive intact. CJK needs a much larger
  font; Arabic and Devanagari additionally need text *shaping* (joining forms,
  conjuncts) that pdf-lib cannot do. Those characters are written as `?`, and
  the viewer **asks for confirmation before saving** rather than corrupting
  silently — ink, highlights, images and Latin text are never affected.
  `viewer/text-coverage.js` holds the range list (generated from the shipped
  fonts); `node tools/check-font-coverage.mjs` asserts the two agree, so the
  warning can never drift from what the font really contains.
- **Insert blank pages.** Hover a page and press the **+** on its bottom edge
  to add a blank page below it (the first page also gets one above). Inserted
  pages are ordinary pages — margins, ink, highlights, text and images all
  work — and a **×** removes one again, with undo. They inherit the size of
  the page they follow, and the export physically inserts them into the saved
  PDF, so the page count and order in the file match what you see.

  Inserting never renumbers stored work. Annotations are keyed by a *stable*
  key — the original PDF page number for real pages, `b<id>` for an inserted
  blank — while `pv.num` is only the on-screen position. Adding a page in
  front of your notes shifts the badges, not the data. Undo records carry the
  same key, so an undo can never be redirected to a different page by an
  insert that happened after it.
- **Bookmarks.** The toolbar's ribbon button opens a side panel with two
  lists. **Document outline** is the PDF's own table of contents — nested,
  collapsible, and it jumps to the heading itself when the entry says where
  on the page it is, not just to the top of the page. Chrome's built-in viewer
  shows this outline; without the panel, replacing that viewer lost it.
  **Your bookmarks** are pages you mark yourself: with the ribbon at the
  bottom-right of any page (opposite the page number), or **Bookmark this
  page** in the panel, which opens the name field straight away. Rename,
  remove and undo all work. One bookmark per page, and an unnamed one shows as
  "Page N", renumbering itself if pages are inserted in front of it.

  Like annotations, your bookmarks are keyed by the page's stable key, so
  inserting a page never moves one to a different page. A bookmark on an
  inserted blank disappears with it and returns if the delete is undone.

  **Save writes them into the PDF's real outline**, after the document's own
  entries, which are never rewritten (a rebuild would drop whatever we do not
  model: nesting depth, colours, non-page actions). So they work in Acrobat,
  Preview and Chrome, not only here. It also has to happen: Save reloads the
  baked file under a new fingerprint, so a bookmark kept only in IndexedDB
  would vanish on the first save.

  **They stay editable after saving** — unlike annotations, which Save
  flattens. Save records which outline entries are ours in a private Info
  key, `/SidePDFBookmarks` (their titles, in order, plus which were unnamed);
  other readers ignore it, and pdf.js exposes it as `info.Custom`. Reopening
  the saved file reclaims those entries as *Your bookmarks* instead of listing
  them under *Document outline*, and the next Save removes them and writes the
  current set, so renames and removals land in the file and nothing stacks up.
  An unnamed bookmark is written as "Page N" for other readers but reclaimed
  as unnamed, so it keeps renumbering.

  The record is trusted only while the outline still **ends with exactly
  those titles**, none of them with children. If another app has renamed,
  reordered or added bookmarks since, nothing is claimed: those entries show
  as read-only document entries, and Save neither deletes nor duplicates
  them. The viewer (`matchOwn`) and the worker (`removeOwnBookmarks`) apply
  the same rule, and must keep doing so — if they disagreed, a save could
  write a second copy of bookmarks the viewer never reclaimed. Reclaiming
  happens once per document record; after that the draft is the truth, so a
  bookmark removed but not yet saved does not come back from the file.
- **Search** (toolbar magnifier or `Ctrl`/`Cmd`+`F`, which is taken over
  from the browser) finds text in the PDF **and** in your typed notes. A
  find bar shows "3 of 27"; `Enter` / `Shift`+`Enter` step through results,
  `Esc` closes. Every match on a visible page is marked, the current one
  more strongly, and a result inside a note says *In your notes*. Matching
  is case- and accent-insensitive, folds ligatures, and treats a line break
  in the PDF as a space, so a phrase still matches across lines
  (`text-match.js`).

  The browser's own find only sees the handful of pages that are rendered,
  which is why search is ours. Each page's text is read once with
  `getTextContent()` and kept for the document's lifetime, so only the first
  search of a long book waits (with a live "Searching… 40%"). That pass
  starts at the page being read and wraps, so the nearest result comes
  first. Highlights are measured with a DOM `Range` over the text layer's own
  spans; pdf.js builds that layer from the same `getTextContent()` call, so
  span *i* is item *i*, and a layer that ever fails to line up is skipped
  rather than highlighted in the wrong place. They are repainted whenever a
  page's text layer is rebuilt (first render, zoom, scrolling back).

  The **bookmarks panel** has its own search box. It filters your bookmarks
  and the document outline together; a matching outline entry keeps the
  chapters above it, expanded. An unnamed bookmark matches as it is shown
  ("Page 12").

  Single-letter shortcuts now fire only for the bare key. Before, `Cmd`+`F`
  also toggled full screen, and `Cmd`+`R`/`P`/`A` switched tools on the
  way to reloading, printing or selecting all.
- **Notes flow across pages.** Text that no longer fits above the bottom of
  its page continues into a note at the top of the next page, chaining as far
  as it needs to. Shortening the text pulls it back up again. Continuations
  are ordinary notes on ordinary pages, so they persist and export with no
  special handling. Re-flow happens on paste, on font-size or width changes,
  and when you stop editing — never mid-keystroke, so the caret is never
  yanked out from under you.
- Images can be added three ways: the **Add image…** toolbar picker (inserts
  onto the visible part of the current page), **drag-and-drop** onto any
  page, or **paste** — both copied image data and image files copied in the
  OS file manager. Drag to move, corner handle to resize, × to delete.
  Non-PNG/JPEG formats are converted to PNG on insert so export always works.
- Images are the **lowest annotation layer**: ink strokes and typed notes go
  on top of them (in text mode, clicking an image places a note right on
  it), and the export bakes the same order.
- Inserting an image **switches to the pan tool and selects it**, whichever
  tool was active. Every other tool swallows the pointer before it reaches
  an image — pen/arrow/box/eraser sit under the live canvas, and text turns
  a click into a new note — so a freshly pasted image would otherwise have
  an unreachable drag and resize handle.
- **Rating ask.** A wide two-column modal in the same language as the tour's
  opening step: navy illustration panel, azure copy, white pill for the
  primary action. Title, a line explaining that the extension is free and a
  review is how people find it, five stars pre-filled at **4.5**, and Submit.

  **Three automatic triggers feed one state machine** (`pdfnt.rating.v1`), so
  nobody is ever asked twice:
  - **Three distinct days of use** — the widest reach and the main one.
    Annotations draft-autosave, so Save is optional and plenty of happy users
    never press it. Distinct *days*, not sessions: three visits in one evening
    is one evening, not a habit. It waits 45 s into the session rather than
    firing on load.
  - **5 s after the first successful save** — the strongest moment, but it
    only reaches people who actually export.
  - **Five distinct documents** — heavy readers who do neither of the above.
    Distinct documents, not loads: every Save reloads the baked file, so
    counting opens would ask someone who has read one PDF.

  Nothing ever interrupts the first-run tour. There is no visible decline
  button — **Escape or a click on the backdrop** dismisses it, each counting
  as one ask, and it gives up permanently after three. Submit opens the
  store's review page in a new tab and never asks again; *any* score goes to
  the store, so this is not review gating.

  A **★ in the toolbar** opens the same modal at any time. That route always
  works regardless of state, and dismissing it spends none of the automatic
  budget — declining something you asked for isn't a rejection. Reset
  everything with `pdfNoteTaker.rating.reset()`.

  **Submit goes to the right store.** Chrome, Edge and Opera are all Chromium
  and take the same package, so `storeFlavour()` picks the review URL from the
  user-agent at runtime (`Edg/` → Edge, `OPR/` → Opera, otherwise Chrome) —
  both tested before the generic `Chrome/` token they all carry.
  `chrome.runtime.id` already returns the id issued by whichever store the
  copy came from, so the same zip is correct everywhere and there is no
  per-browser branch, build flag or variant. Inspect with
  `pdfNoteTaker.rating.storeFlavour()` / `.reviewUrl()`.
- Annotations **draft-autosave** to this browser (the "Draft saved"
  indicator), keyed by the PDF's content fingerprint, so they reattach and
  stay editable on reopen. This is separate from the Save button and never
  touches the file on disk.
- **Save** bakes stretched pages and all annotations into the PDF and writes
  it **back to the same file** (File System Access API). After an in-place
  save the viewer reloads the baked file, so what you saved becomes
  **flattened page content — no longer editable** in the session (reopening
  it is already non-editable since the fingerprint changes). Opening via *Open
  PDF…* saves straight back to the opened file; for intercepted URLs the
  first save asks where once, then every save silently overwrites that same
  file. The chosen destination is remembered across reloads (the handle is
  persisted with the document record). Browsers without the API get the old
  `<name>-annotated.pdf` download. Unannotated pages are untouched.
  Every save stamps a fresh trailer `/ID`: PDF.js fingerprints documents by
  their `/ID` (falling back to hashing the first bytes, which appended
  content doesn't change), so without this a saved file would inherit the
  original's fingerprint, re-attach the stored annotations on reopen, and
  bake them in twice on the next save.

  **PDFs with editing restrictions cannot be saved into, and Save says so.**
  These carry an owner password but open without one — common on papers,
  statements and forms. pdf.js decrypts them to render, so they view,
  annotate and autosave normally; pdf-lib cannot decrypt at all. Before this
  was caught, both outcomes were broken. With compressed object streams the
  page tree was unreadable, and Save failed with *"Expected instance of n,
  but got instance of undefined"* — a real user report. Without them the
  save "succeeded" and wrote a file **no reader could open**, over the
  original on an in-place save. Now `openPdf` records `app.restricted` (from
  pdf.js `getPermissions()`), Save refuses before the file picker, and the
  worker independently refuses any `/Encrypt`ed input with
  `code: 'encrypted'` so nothing unreadable can reach disk. The draft is
  untouched.

  Workaround for a user who needs one: `qpdf --decrypt in.pdf out.pdf`
  keeps the document's `/ID[0]`, which is what the draft is keyed by, so
  opening `out.pdf` brings the markup straight back and Save works. Tools
  that re-mint the ID ("Print to PDF", most online unlockers) produce a
  file the draft will not find.

  A failed save logs the step that broke (`at: page 3`, `at: write`, …) and
  the worker's stack to the console. The alert alone can't show where it
  failed, which is what made the original report hard to diagnose.

## Architecture

```
manifest.json            MV3; DNR + tabs + unlimitedStorage, <all_urls>.
                         Name is <=45 ASCII chars and carries no
                         Chrome-only keys (no minimum_chrome_version), so the
                         one package is accepted by Chrome, Edge and Opera —
                         Opera rejects both.
background.js            declarativeNetRequest redirect for http(s) *.pdf
                         main-frame navigations; tabs.onUpdated rewrite for
                         file:// PDFs (DNR cannot match the file: scheme)
viewer/
  viewer.html/.css       toolbar + vertical page stack
  viewer.js              PDF.js orchestration; view order (original pages +
                         inserted blanks, see viewOrder/layoutPages);
                         IntersectionObserver-based
                         virtualization (visible page ± 1 viewport rendered,
                         the rest torn down); zoom, stretch, undo, autosave,
                         export driver; pdf.js TextLayer per page (selectable
                         text — sized to the page area only, since pdf.js
                         positions spans in % of its container, and fed the
                         --total-scale-factor/--scale-round-* CSS vars its
                         v6 sizing math expects)
  coords.js              the ONLY place CSS px <-> PDF user-space conversion
                         happens (via the PDF.js viewport transform, which
                         also handles /Rotate and CropBox offsets)
  annotations.js         pointer-event ink capture (pressure + coalesced
                         events), segment-hit-test eraser, image drop/paste/
                         drag/resize, selection->highlight capture (client
                         rects merged per line), text-note create/edit/move
  ink.js                 shared perfect-freehand stroke outlining, used by
                         BOTH the live canvas and the export worker so
                         on-screen and exported ink match exactly
  store.js               IndexedDB (docs + image blobs), keyed by PDF.js
                         fingerprint
  bookmarks.js           bookmarks panel: the PDF's outline (pdf.js
                         getOutline, children rendered on first expand) and
                         the user's page bookmarks (app.doc.bookmarks, keyed by
                         stable page key); per-page ribbon; Save payload
  search.js              find bar: per-document text index (getTextContent,
                         cached), notes searched live, results streamed from
                         the current page outward, Range-measured highlights
  text-match.js          case/accent-insensitive folding with a map back to
                         the original characters; shared with bookmark search
  confetti.js            one-shot celebration on the first successful save
  onboarding.js          first-run guided tour (dependency-free coachmarks:
                         dimmed backdrop + spotlight + popover), shown once
                         per localStorage flag
  i18n.js                chrome.i18n resolver + [data-i18n*] DOM pass; falls
                         back to locale-fallback.js off the dev server, where
                         chrome.i18n does not exist
  locale-fallback.js     GENERATED English strings (tools/make-locales.mjs)
  rating.js              store-rating prompt after five distinct documents
_locales/<20 locales>/   messages.json per language; en is the source of truth
  export-worker.js       module Web Worker: pdf-lib expands MediaBox+CropBox
                         (rotation-aware), draws stroke outlines via
                         drawSvgPath, multiply-blended highlight rectangles,
                         typed notes as real text (embedded Helvetica), and
                         embeds images/notes upright on rotated pages;
                         replaces the user's bookmarks in the document outline
                         (its own entries untouched) and records them in the
                         /SidePDFBookmarks Info key
libs/                    pdf.js, pdf.js worker, pdf-lib (ESM), perfect-freehand,
                         @pdf-lib/fontkit (bundled with pako) — all packaged
                         locally (MV3 forbids remote code)
  fonts/                 Noto Sans Regular/Bold, subset to Latin+Greek+
                         Cyrillic+Vietnamese (~100 KB each); embedded into
                         exported PDFs for typed notes
  wasm/                  pdf.js on-demand decoders: OpenJPEG (JPEG2000),
                         JBIG2, QCMS (ICC color), + their nowasm JS fallbacks
  standard_fonts/        the 14 standard PDF fonts (pdf.js standardFontDataUrl)
  cmaps/                 CJK character maps, packed .bcmap (pdf.js cMapUrl)
  iccs/                  ICC profile for QCMS color management
tools/                   dev-only: static dev server + PDF fixture generator
```

Key invariants:

- **All annotation geometry is stored in PDF user-space points** (y-up,
  including CropBox offset) from the moment of capture. Rendering converts
  back through the current viewport, so data is zoom-independent and the
  export needs no CSS math.
- Export runs in a Web Worker inside the viewer page (not an MV3 offscreen
  document) so the original PDF bytes transfer zero-copy.
- Margins are created by growing the **CropBox** (what viewers display) on the
  page's *visual* left/right, then expanding the MediaBox to the union. Which
  user-space axis and sign that is depends on `/Rotate`: visual right is
  `+x`, `+y`, `-x`, `-y` for 0/90/180/270, and visual left is the opposite.
  Growing leftward moves the box origin negative, so left-margin annotations
  simply have coordinates left of the page origin.
- Because a left margin shifts the page within its container, `pv.viewport`
  is a **shifted wrapper** around the real pdf.js viewport that offsets CSS
  coordinates by the left margin. `coords.js` and all of `annotations.js` use
  it unchanged; only the pdf.js `TextLayer` gets the unshifted
  `pv.pdfViewport`, since it needs a genuine `PageViewport`.
- `getDocument` is passed `wasmUrl` / `standardFontDataUrl` / `cMapUrl` /
  `iccUrl` (all pointing into `libs/`, all requiring a trailing slash). Miss
  `wasmUrl` and JPEG2000/JBIG2 images fail to decode ("OpenJPEG failed to
  initialize"). The manifest grants `'wasm-unsafe-eval'` so those decoders'
  WASM runs under the MV3 extension CSP.

## Localisation

The UI ships in 20 languages: `en`, `es`, `pt_BR`, `fr`, `de`, `it`, `nl`,
`pl`, `tr`, `ru`, `uk`, `ja`, `ko`, `zh_CN`, `zh_TW`, `hi`, `ar`, `id`, `vi`,
`th`. Chrome picks the locale from the browser's UI language; `en` is the
`default_locale` fallback.

- Markup opts in per attribute: `data-i18n` (textContent), `data-i18n-title`,
  `data-i18n-label` (aria-label). JS uses `t('key')`, with `$1`/`$2`
  substitution matching `chrome.i18n` semantics exactly.
- `_locales/en/messages.json` is the **source of truth**.
  `node tools/make-locales.mjs` validates every locale against it — key
  parity, no unknown keys, no empty strings, and identical `$n` placeholders
  (a translation that drops `$1` would silently swallow a filename at
  runtime) — then regenerates `viewer/locale-fallback.js`.
- `appDesc` doubles as the Chrome Web Store short description per language and
  must stay under **132 characters** in every locale.
- **RTL** (`ar`): the toolbar, banners and prose mirror, but `#pages` and
  `.page-container` are pinned back to `direction: ltr`. A page's left and
  right margins are *physical* PDF geometry and the canvas is positioned with
  a physical `left`, so mirroring the workspace would put a "left margin" on
  the wrong side of the paper and break every conversion in `coords.js`.
- The extension **name is deliberately not localised** — it is a brand, and
  translating it across 20 locales risks tripping the store's keyword-spam
  review a second time.

> Translations were produced by the author (machine-quality, not agency
> reviewed). They are idiomatic but should get a native-speaker pass before
> being treated as final, especially the store description in each locale.

### Testing a locale

Three levels, fastest first. Open the viewer's DevTools console for the first
two.

```js
pdfNoteTaker.locales            // the 20 codes that ship
pdfNoteTaker.locale('de')       // render in German (reloads)
pdfNoteTaker.locale('ar')       // RTL
pdfNoteTaker.locale(null)       // back to the browser's own language
pdfNoteTaker.localeAudit()      // layout damage in the current locale
```

`locale()` stashes the whole message table in `localStorage` and reloads, so
the override is readable *synchronously* at module load — that is what lets it
cover the tour, whose strings are built at import time. It overrides only what
the viewer renders.

`localeAudit()` catches the failure mode that actually bites: translated UI
breaks through **length**, not wrong words. German and Russian labels run ~40%
past English. It reports any element overflowing its box, whether the toolbar
has wrapped to a second row, and whether the document scrolls horizontally.
A clean result is `toolbarRows: 1`, `clipped: []`, `documentScrollsX: false`.

Finally, verify **one** locale for real, because the override does not
exercise Chrome's own locale negotiation (`pt_BR` vs `pt`, region fallback,
and whether `default_locale` resolves when a language is missing):

```sh
# macOS — a throwaway profile in German, leaving your main profile alone
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
  --lang=de --user-data-dir=/tmp/chrome-de
```

Then load the unpacked extension there and confirm the toolbar, the tour and
the store description all come up in German. `chrome://settings/languages`
(move a language to the top, then restart Chrome) does the same thing to your
main profile.

## Publishing

Store copy, permission justifications and the privacy policy live in
[`store/STORE_LISTING.md`](store/STORE_LISTING.md). Icons and promo tiles are
generated by opening `tools/make-icons.html` while the dev server runs.
`tools/` and `store/` are development-only and never reach the published ZIP.

**One branch, one tag per version — not a branch per browser.** Chrome, Edge
and Opera are all Chromium and run the same MV3 code; the review URL is picked
from the user agent at runtime (see the rating ask above). Only the packaging
of pdf.js's on-demand assets differs, and `package.sh` handles that.

### Building the store ZIPs

There is nothing to install and no compile step — just `bash`, `node` and
`zip`. From the repo root:

```sh
./tools/package.sh            # Chrome Web Store + Microsoft Edge Add-ons
./tools/package.sh --opera    # Opera addons
```

| Command | Upload to | Artefact | Size |
|---|---|---|---|
| `./tools/package.sh` | Chrome, Edge | `pdf-note-taker-<version>.zip` | 3.3 MB, 273 files |
| `./tools/package.sh --opera` | Opera | `pdf-note-taker-<version>-opera.zip` | 3.4 MB, 92 files |

Both land in `../pdf-note-taker-build/` — a **sibling of the repo**, never
inside it, so a previous build can never be swept into the next one. The
version number comes from `manifest.json`, so bump it there first: every store
rejects a re-upload of a version it already has.

Each run does four things, and stops at the first failure rather than
producing a ZIP you would find out about only after uploading:

1. **Validates** — the 20 locales are in sync, the export fonts still cover
   their declared ranges, every JS file parses, and `manifest.json` obeys the
   strictest store's rules (name ≤ 45 ASCII chars, no Chrome-only keys). It
   also rebuilds `libs/bundles/` from `libs/`, so the Opera asset bundles
   cannot drift from the files they are generated out of.
2. **Stages** a copy outside the repo using named exclusions, never a
   wildcard, so a new stray top-level folder cannot silently ship. It then
   stamps `ASSET_MODE` into that copy — never into your working tree.
3. **Zips** the staged copy.
4. **Verifies the archive itself**, by reading the ZIP back rather than
   trusting the staging directory: `manifest.json` at the root, `_locales`
   present, no `tools/`/`store/`/`Images/`/`README`, and the per-store asset
   rules below.

The asset rules run in both directions, so neither package can quietly lose
what it needs:

- **Chrome/Edge** fails if the `.icc`, any of the 10 `.pfb`, or any of the
  168 `.bcmap` files are missing — or if the Opera bundles were shipped
  needlessly, which would waste 2.5 MB.
- **Opera** fails if any extension it rejects is present, if either bundle is
  missing, if the asset licences were dropped along with the assets, or if
  `ASSET_MODE` was not stamped.

A clean run ends with the path, size and file count:

```
✓ .icc profile, 10 .pfb fonts and 168 .bcmap CMaps present
✓ no redundant asset bundles
✓ viewer stamped ASSET_MODE=files

../pdf-note-taker-build/pdf-note-taker-1.2.0.zip
size: 3.3M
files: 273
```

### Why the Opera package differs

Both zips are built from the same code. Opera's uploader validates a package
by **file extension**, not by content ("Invalid type on file: ..."), and
rejects all three extensions pdf.js uses for its on-demand assets. It accepts
`.wasm` — it walked past all four WASM decoders to flag the `.pfb` that
follows them in zip order — and extensionless files, so the vendored licences
still ship.

| Extension Opera rejects | What pdf.js uses it for | Cost of simply dropping it |
|---|---|---|
| `libs/cmaps/*.bcmap` (168) | CJK CMaps | **cannot be dropped** — a CJK PDF using a predefined CMap with a non-embedded font renders as a completely blank page: 0 ink pixels, no text, and no error |
| `libs/standard_fonts/*.pfb` (10) | Type-1 faces for the standard 14 | Times and Courier **identical** (system faces substitute); only Symbol and ZapfDingbats change |
| `libs/iccs/*.icc` | DeviceCMYK colour conversion | slight shift; magenta `#ea028c` → `#fb3199` |

Because the CMaps are not optional, the Opera package carries the CMaps and
standard fonts base64-encoded in `libs/bundles/*.json` and feeds them to
pdf.js through a `BinaryDataFactory` (`viewer/asset-bundle.js`), selected by
the `ASSET_MODE` constant in `viewer/build-config.js` that `package.sh` stamps
into the copy it zips. Rendering is then **pixel-identical** to the Chrome
build on every fixture except CMYK:

| Fixture | Chrome (loose files) | Opera (bundles) |
|---|---|---|
| `cjk.pdf` | `26324c9b` | `26324c9b` |
| `ding.pdf` (Symbol + ZapfDingbats) | `e7d1353c` | `e7d1353c` |
| `sample.pdf` | `93499e9` | `93499e9` |
| `cmyk.pdf` | `19f52555` | `4d6a7555` |

That one difference is unavoidable: supplying a factory forces pdf.js to
fetch assets off the worker, and it hard-disables QCMS — and therefore ICC
colour management — in that mode. Verified directly: `useWorkerFetch: false`
*with* `iccUrl` produces exactly the same pixels as omitting `iccUrl`
altogether. So the loss stays confined to the one store that forces it, which
was already paying it. Opera does gain Symbol and ZapfDingbats back.

The Chrome/Edge zip is the cheaper of the two: it omits the 2.5 MB of bundles,
and the loose files render better.

`libs/bundles/` is gitignored — it duplicates files already tracked here, so
`package.sh` rebuilds it every run and it cannot go stale. After upgrading
pdf.js, re-run the parity check by hand: a new version may ask a factory for
different filenames, and nothing else would catch that.

```sh
node tools/make-asset-bundles.mjs    # build libs/bundles/*.json
node tools/make-asset-fixtures.mjs   # cjk / cmyk / ding fixtures
node tools/dev-server.mjs            # then open /tools/asset-parity.html
```

## Development

```sh
node tools/dev-server.mjs
# open http://localhost:8321/viewer/viewer.html?file=/tools/fixtures/sample.pdf
```

There is no compile step — plain ES modules with vendored libraries, so
editing a file and reloading is the whole loop.

Checks that run on their own, and inside the packaging script:

```sh
node tools/make-locales.mjs          # validate 20 locales, regenerate the fallback
node tools/check-font-coverage.mjs   # export fonts vs declared ranges
```

The viewer is plain web tech, so everything except URL interception can be
exercised without loading the extension. Generate test PDFs (plain,
CropBox≠MediaBox, rotated pages) with `tools/make-fixtures.mjs` (needs
`pdf-lib` available to Node), and the three asset fixtures with
`tools/make-asset-fixtures.mjs` (no dependencies — see
[Why the Opera package differs](#why-the-opera-package-differs)), which also
builds `outline.pdf`, a nested outline for the bookmarks panel.
`tools/bookmark-test.html` drives the export worker directly and reads the
saved outline back the way any other reader would.
