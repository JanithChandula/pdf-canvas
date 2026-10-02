# Chrome Web Store listing — PDF Note Taker

Everything below is copy-paste ready for the Developer Dashboard.
Character counts are given against the field limits Google enforces.

---

## 1. Extension name

```
SidePDF - PDF Note Taker & Annotator
```
**36 characters, ASCII only.**

Length is set by the *strictest* store, not Chrome:

| Store | Name limit |
|---|---|
| Chrome Web Store | 75 |
| Edge Add-ons | 45 |
| **Opera addons** | **45** |

An earlier 62-character name (`SidePDF - PDF Note Taker & Annotator – Margin
Notes, Highlight`) was rejected by Opera. It also contained an en dash
(U+2013); the name is now plain ASCII, since validators differ on non-ASCII
and it buys nothing.

Almost nothing was lost. Chrome only shows about 40 characters in search
results, so everything past `…Annotator` was already invisible there. What
survives is the brand plus **both query families** — people search either
"pdf note taker" *or* "pdf annotator", and these are largely separate
audiences.

Alternates, all ASCII and under 45:

| Name | Chars | Leans toward |
|---|---|---|
| `SidePDF - PDF Note Taker, Margin Notes` | 38 | The differentiator, at the cost of "annotator" |
| `SidePDF - PDF Annotator & Margin Notes` | 38 | Higher-volume "annotator" first |
| `SidePDF - PDF Notes, Annotate & Highlight` | 41 | Three verbs, no brand-category anchor |

> Don't stuff more keywords in. Google rejects listings for keyword spam in
> the title, and every extra word shrinks what is visible in results.

---

## 2. Short description / summary  (limit 132)

This is the `description` field in `manifest.json` — the dashboard reads it
from there.

```
Take notes beside any PDF. Widen the left or right margin, then handwrite, highlight, type and draw — all saved into the PDF.
```
**125 characters.** The old version said “expandable margins,” which was
vague. This one *shows the mechanic* in the first eight words — the thing
no other extension does — then names four searchable actions and closes on
the payoff that answers “will my notes survive?”

---

## 3. Detailed description  (limit 16,000)

```
Write your notes NEXT TO the text, not on top of it.

Every other PDF annotator makes you scribble over the document, cramming notes into whatever white space happens to be left. PDF Note Taker does something no other extension does: it widens the page itself. Add a margin to the left, the right, or both — and that blank space becomes a real part of the page, with room to actually think.

Then handwrite, highlight, type, draw arrows and drop in images. When you're done, everything is saved back into the PDF file itself — not a proprietary sidecar. Open it in Preview, Acrobat, or on your phone, and your notes are simply part of the document.


★ CORNELL NOTES ON ANY PDF

Because margins are independent on each side, you can build a proper Cornell layout on any document: a narrow cue column on the left for questions and keywords, the original page in the middle, and a wide notes column on the right.

No printing. No templates. No copying the reading into a separate notebook — the source and your thinking finally live on the same page.


★ WHAT YOU CAN DO

• Widen either margin — The headline feature. Add blank space to the left, right or both sides of any page, one page at a time. It becomes genuine page geometry in the exported file.

• Handwrite naturally — Pressure-sensitive inking for stylus and tablet users, with smooth, tapered strokes. Works with a mouse or trackpad too.

• Highlight real text — Select text the way you normally would and it becomes a clean, per-line highlight. The words stay perfectly readable underneath.

• Type formatted notes — Click anywhere and start typing. Resize the text box and text reflows; bold any word with Ctrl+B; change size and colour. Notes export as real, selectable, searchable PDF text — not flattened images.

• Point with arrows — Drag an arrow to call out anything on the page. Perfect for tying a margin note to the exact line it refers to.

• Box anything — Draw a hollow rectangle around a formula, diagram or clause. The middle stays transparent, so whatever you box is still fully readable.

• Add images — Insert screenshots, diagrams or photos from a file picker, by drag-and-drop, or with a simple paste. Move and resize them freely.

• Draw on top of images — Images sit on the lowest layer, so you can ink and annotate directly over any screenshot or diagram you add.

• Erase and undo — Remove individual strokes, arrows and highlights, with full undo support.

• Jump to any page — Type a page number in the toolbar and go straight there.

• Insert a blank page — Need more space than a margin gives you? Add a whole blank page anywhere in the document: between any two pages, or ahead of the first. Write, draw, highlight and paste images on it exactly like a printed page, and it becomes a real page in the saved PDF, so the page count and page order in the file match what you see on screen.

• Notes that flow onto the next page — Keep typing past the bottom of the page and your note continues at the top of the following one, chaining as far as your writing needs. Shorten it and the text pulls back up on its own. No more squeezing a long thought into a text box that ran out of room.

• Distraction-free full screen — Press F and the document takes over the whole screen, with the browser's tabs and address bar out of the way. The toolbar comes along, so you can keep highlighting and writing while you read.

• Write notes in your own alphabet — Typed notes cover Latin, Greek, Cyrillic and Vietnamese, so Polish, Czech, Turkish, Russian, Ukrainian and Vietnamese text is embedded in the saved PDF exactly as you typed it, accents and all.

• Save into the same file — Saving writes back to the file you opened, so you don't collect a folder of "document-annotated-final-v2.pdf" copies.


★ USE IT IN YOUR OWN LANGUAGE

Every tool, tooltip and the guided tour are translated into 20 languages, and Chrome picks yours automatically. Spanish, Portuguese, French, German, Italian and Dutch are covered, along with Polish, Turkish, Russian and Ukrainian. So are Japanese, Korean and both Chinese scripts, plus Hindi, Arabic, Indonesian, Vietnamese and Thai. Arabic reads right-to-left throughout, while the document itself stays the way the page was written.


★ BUILT FOR

Students annotating lecture slides and textbooks. Researchers marking up papers. Lawyers and editors reviewing contracts and drafts. Engineers redlining specs and drawings. Anyone who has ever printed a PDF just to scribble in the margins.


★ PRIVATE BY DESIGN — YOUR FILES NEVER LEAVE YOUR COMPUTER

There is no account, no sign-up and no server. Your PDFs are never uploaded anywhere. Every page is rendered, annotated and saved entirely inside your browser, and your notes are stored in local browser storage on your own machine. The extension has no analytics and no tracking of any kind.


★ HOW IT WORKS

1. Open any PDF — click a PDF link, open a local file, or use the toolbar's Open button.
2. Hover a page and press + on the left or right edge to open up margin space.
3. Pick a tool — pen, arrow, box, highlighter, text or eraser.
4. Press Save. Your annotations are baked into the PDF permanently.

A short guided tour walks you through it the first time you open the extension.


★ GOOD TO KNOW

• Works with online PDFs and, once you enable "Allow access to file URLs" on the extension's details page, with local files too.
• Handles real-world documents: scanned pages, JPEG 2000 images, rotated pages, and PDFs whose crop area differs from the page size.
• Saved files are flattened into the page content, exactly like printing to PDF — so they open identically in every reader.
• Typed notes are embedded with a real Unicode font covering Latin, Greek, Cyrillic and Vietnamese. Chinese, Japanese, Korean, Arabic, Hindi and Thai are not yet embeddable — you can type and keep them, but the extension tells you plainly before saving rather than silently changing them.
• Inserted blank pages, page margins and every annotation become genuine page content in the saved file — nothing depends on the extension being installed to read it back.
```

**4,161 characters** — comfortably inside the 16,000 limit while staying
scannable.

> ### ⚠️ Never add a trailing keyword list
>
> An earlier version of this file ended the description with a
> `Keywords: pdf note taker, pdf annotator, …` line, on the reasoning that
> it's common practice on the store. **That got the submission rejected**
> (violation "Keyword spam" / reference *Yellow Argon*, item
> `hjkcjckbfhnmanmlepghgpgcnnnblofl`). Google's spam policy treats a bare
> list of search terms as excessive metadata no matter how many other
> listings do it, and it's caught by internal review, not just on appeal.
>
> The terms are not lost. Every one that actually describes this extension
> already appears naturally in the copy above — "note", "annotate",
> "highlight", "handwrite", "margin", "Cornell notes", "stylus", "draw",
> "arrow", "lecture slides", "research papers". Prose placement is what the
> store's search indexes anyway; the appended list added nothing but risk.
>
> If a term you want to rank for isn't in the copy, earn it with a real
> sentence that a user would recognise — never with a comma-separated tail.

Why this version converts better than the old one:

- **The first line is now a claim, not a category.** “Write your notes NEXT
  TO the text, not on top of it” states the benefit in words a user would
  use themselves. The old opener (“Turn any PDF into a notebook”) could
  describe any of a dozen competitors.
- **Paragraph two names the enemy.** Saying what every *other* annotator
  forces you to do makes the differentiator land in one read.
- **Cornell notes gets its own section.** It's a formally taught method
  people actively search for, it has effectively no competition in the
  store, and — now that margins work on both sides — it's genuinely true.
  It also turns an abstract feature (“wider pages”) into a concrete
  workflow a student instantly recognises.
- **Feature order follows value, not history.** Margins moved to the top of
  the list; ink, highlight and text follow.

---

## 4. Category & language

- **Category:** `Productivity` → sub-category `Workflow & Planning`
  (`Tools` is the alternative; Productivity converts better for this type.)
- **Language:** English

---

## 5. Single purpose statement

Required on the Privacy tab.

```
PDF Note Taker has a single purpose: to display PDF documents and let the user annotate them with handwriting, highlights, typed notes, arrows and images — including in margin space added to either side of a page — then save those annotations back into the PDF file.
```

---

## 6. Permission justifications

The dashboard asks for one per permission. These match what the code
actually does.

**`declarativeNetRequest`**
```
Used to redirect navigations to PDF files to the extension's own viewer page, which is the core function of the extension. A single static redirect rule is registered; the extension does not block, monitor or modify any other network traffic.
```

**`tabs`**
```
Chrome's declarativeNetRequest API cannot match the file:// scheme, so the extension uses a tabs.onUpdated listener to detect navigations to local PDF files and redirect that tab to the viewer. The tabs API is also used to open the viewer when the toolbar icon is clicked, and to open the extension's own settings page from the "allow file access" help banner. No browsing history is read, stored or transmitted.
```

**`unlimitedStorage`**
```
Annotations (ink strokes, highlights, typed notes and embedded images) are stored locally in IndexedDB so a user's work on a document is restored when they reopen it. Image attachments and dense handwriting easily exceed the default 5MB quota. All data stays on the user's device.
```

**`host_permissions: <all_urls>`**
```
The viewer must read the bytes of whichever PDF the user opens in order to render and annotate it. PDFs can be hosted on any domain, so the extension cannot predict the hosts in advance. The permission is used solely to fetch the PDF document the user has explicitly navigated to; no other page content is accessed, and nothing is sent to any external server.
```

**Remote code:** answer **No** — all libraries (PDF.js, pdf-lib,
perfect-freehand) are bundled in the package; nothing is fetched or eval'd
at runtime.

---

## 7. Data usage disclosures

On the Privacy tab, tick **none** of the data collection categories and
certify all three statements:

- ✅ I do not sell or transfer user data to third parties, outside of the approved use cases
- ✅ I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- ✅ I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** required. Publish `store/PRIVACY.md` somewhere with a
stable URL (a GitHub repo file, GitHub Pages, or a public Gist all work) and
paste that link.

---

## 8. Graphics checklist

| Asset | Size | Status |
|---|---|---|
| Store icon | 128×128 | ✅ `icons/icon-128.png` (512 master at `store/icon-512.png`) |
| Screenshot | 1280×800 | ⬜ **You must supply at least one** — see below |
| Small promo tile | 440×280 | ✅ `store/promo-440x280.png` |
| Marquee promo tile | 1400×560 | ✅ `store/promo-1400x560.png` |

### Screenshots to capture (1280×800, PNG)

At least one is mandatory; five is the maximum and using all five helps
conversion. Suggested set, in order:

1. **The Cornell layout** — one page with BOTH margins open: cue words on
   the left, the document in the middle, notes on the right. This is the
   hook and the thumbnail; it shows in one glance what nothing else does.
   Caption: *“Write your notes next to the text, not on top of it.”*
2. A single wide right margin with handwriting and an arrow pointing from a
   margin note to the line it refers to.
3. Yellow highlights over body text, highlighter active in the toolbar.
4. A typed note (with a bold word) plus an inserted image on a page.
5. The exported PDF open in Preview/Acrobat, notes baked in — proof the
   work survives outside the extension.

Quickest way to shoot them: run `node tools/dev-server.mjs`, open the viewer
at exactly 1280×800, annotate a page, and take a full-window screenshot
(macOS: `Cmd+Shift+4`, then Space, then click the window).

---

## 9. Pre-submission checklist

- [x] `manifest.json` name / short_name / description within limits
- [x] Icons declared at 16, 32, 48, 128 and present in the package
- [x] Version set to `1.0.0`
- [x] No remote code — all libraries vendored under `libs/`
- [x] CSP declares `wasm-unsafe-eval` for PDF.js image decoders
- [ ] Privacy policy hosted at a public URL
- [ ] At least one 1280×800 screenshot uploaded
- [ ] ZIP the extension **without** `tools/`, `store/`, `README.md` (see below)
- [ ] Register the developer account (one-time $5 fee) and submit

### Packaging

`tools/` and `store/` are development-only and should not ship. From the
project root:

```sh
./tools/package.sh            # Chrome Web Store + Edge Add-ons
./tools/package.sh --opera    # Opera addons
```

It validates first (locale parity, font coverage, JS syntax), copies only the
files that ship into `../pdf-note-taker-build/`, zips them, and then checks
the archive itself: manifest at the root, `_locales/` present, and no
development files. It refuses to produce a zip that would fail at upload.

The two artefacts are `pdf-note-taker-<version>.zip` (Chrome + Edge) and
`pdf-note-taker-<version>-opera.zip`. They are built from the same code and
differ only in how pdf.js's on-demand assets are packaged, because Opera
rejects `.bcmap`, `.pfb` and `.icc` by file extension — see
[Why the Opera package differs](../README.md#why-the-opera-package-differs)
in the README before changing anything under `libs/`.

Exclusions are named individually rather than globbed, so a new stray
top-level folder can't silently ride along — `Images/` (20 MB of store
screenshots) was doing exactly that.

`_locales/` **must** be included — `manifest.json` declares
`"default_locale": "en"` and `"description": "__MSG_appDesc__"`, so a package
missing it is rejected at upload with an unresolved-message error. Run
`node tools/make-locales.mjs --check` first: it fails loudly if any locale has
gone out of sync with the English source.

The store reads each locale's `appDesc` as that language's short description,
so all 20 must stay within the 132-character limit. The check script reports
key parity; verify lengths with:

```sh
node -e "const f=require('fs');f.readdirSync('_locales').forEach(l=>{const n=JSON.parse(f.readFileSync('_locales/'+l+'/messages.json')).appDesc.message.length;if(n>132)console.log(l,n)})"
```

Upload the resulting ZIP. First review typically takes a few days; the
`<all_urls>` host permission may add a manual review step, which the
justification above is written to satisfy.

---

## 10. Image generation prompts (ChatGPT / DALL·E)

> **Read this first.** Chrome Web Store *screenshots* must honestly show the
> real product — Google's policies require the listing to represent what the
> extension actually does, and a reviewer comparing an AI-invented UI against
> the real one is a rejection risk. AI image tools also cannot render
> readable UI text. So:
>
> - **Screenshots (required)** → real captures of the extension. AI is used
>   only for the *backdrop* behind the capture.
> - **Promo tiles** → pure marketing art. AI is genuinely useful here.
>
> DALL·E cannot spell. Every prompt below forbids text on purpose — add all
> wording yourself afterwards in Figma / Canva / Keynote, where it will be
> crisp and correctly kerned.

### A. Marquee promo tile background — 1400×560

```
A wide, premium, minimal abstract background for a software marketing banner.
Deep charcoal base (#17171b). A soft radial glow of vivid blue (#3b82f6)
blooming from the left third and fading to darkness on the right. Floating
softly in space: a few thin rounded-rectangle shapes suggesting sheets of
paper, tilted a few degrees, with gentle drop shadows. One sheet has a warm
cream-coloured band (#fdf3dc) running down one edge, as if the page has been
extended. Very subtle fine grid texture in the shadows. Cinematic soft
lighting, clean flat vector style, generous empty negative space across the
right two-thirds so text can be placed there later.
ABSOLUTELY NO text, letters, numbers, words, logos, or user-interface
elements of any kind. Wide 5:2 aspect ratio.
```

### B. Small promo tile background — 440×280

```
A compact, premium abstract background for a small app tile. Deep charcoal
(#17171b) with a soft blue (#3b82f6) radial glow in the left half. A single
minimal white rounded-rectangle sheet floating at a slight tilt with a soft
shadow, and a warm cream (#fdf3dc) strip along its right edge. Clean flat
vector, subtle depth, uncluttered, with clear empty space on the right side
for text to be added later.
ABSOLUTELY NO text, letters, numbers, words, or logos. Aspect ratio 11:7.
```

### C. Backdrop to composite real screenshots onto — 1280×800

```
A very soft, clean, out-of-focus background for a product screenshot mockup.
Smooth mesh gradient blending deep slate grey into muted indigo, with a
gentle blue (#3b82f6) light bloom in the upper left corner. Extremely subtle
paper-grain texture. Calm, professional, understated — this is only a
backdrop and must not compete for attention. Even lighting, no harsh
contrast, no vignetting.
ABSOLUTELY NO text, no objects, no UI, no devices, no logos. 16:10 ratio.
```

### D. Concept illustration — "notes beside the text" (optional hero art)

```
An elegant flat-vector editorial illustration, straight-on view. A single
sheet of white paper with faint grey horizontal lines representing body text
(abstract lines only, not real words). Attached seamlessly to its right edge
is a wider warm cream (#fdf3dc) panel, as though the page itself has been
extended sideways. A thin dashed vertical rule marks where the original page
ends. In the cream panel: loose handwritten-looking red (#d22f2f) squiggles
and a small circled shape — purely abstract marks, not letters. A soft drop
shadow under the whole sheet. Minimal, generous white space, muted
professional palette, one accent blue. Modern SaaS illustration style.
ABSOLUTELY NO readable text, no real letters or numbers, no logos.
```

### E. Cornell-layout concept illustration (optional)

```
A clean minimal flat-vector illustration of a three-column document layout,
straight-on. Left: a narrow warm cream column with a few short abstract red
handwritten marks. Centre: a white page filled with faint grey horizontal
lines suggesting printed body text (abstract lines, not real words). Right:
a wider cream column with looser abstract handwritten marks and a small
hand-drawn box outline. Thin dashed rules separate the three columns. Soft
drop shadow, lots of breathing room, muted professional palette with a blue
(#3b82f6) accent. Modern editorial illustration style.
ABSOLUTELY NO readable text, no real letters or numbers, no logos.
```

### Compositing recipe

1. Generate the backdrop (prompt C) and export at 1280×800.
2. Capture the real extension at exactly 1280×800 (see §8), then place that
   capture on the backdrop at ~88% scale with a soft shadow and rounded
   corners.
3. Add a caption band across the top ~130px in brand blue, caption in bold
   white, one line, ≤7 words, ~44px — legible at thumbnail size.
4. Keep the band, frame, shadow and type identical across all five images.
   Consistency reads as product quality more than any single image does.
