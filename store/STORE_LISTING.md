# Chrome Web Store listing — PDF Note Taker

Everything below is copy-paste ready for the Developer Dashboard.
Character counts are given against the field limits Google enforces.

---

## 1. Extension name

```
SidePDF - PDF Editor, Note Taker & Annotator
```
**44 characters.** Keeps the SidePDF brand and describes the two main uses.
This fits the project's 45-character cross-store name budget.

Keep additional feature terms in natural sentences in the detailed description. Search ranking improvements are not guaranteed.

---

## 2. Short description / summary (limit 132)

The manifest uses the localized `appDesc` message. English summary:

```
PDF editor for margin notes: add space beside pages, highlight text, write notes, draw and insert images. Save annotations to PDF.
```
**130 characters.** Describes editing through annotations and keeps margin
notes prominent. SidePDF does not rewrite existing document text.

---

## 3. Detailed description (limit 16,000)

```
SidePDF is a PDF editor for Chrome that gives you room to write beside the original page. Widen either margin to take study notes, review a draft or mark up a document. The free offline PDF tools also let you merge, split, compress and convert files in your browser.

Annotate and take notes
• Add space on the left, right or both sides of a page for handwriting and typed notes. Build a Cornell-style study page with cues on one side and notes on the other.
• Draw with a pressure-sensitive pen, highlight selectable text, or add arrows and boxes. Format typed notes with bold, size and colour. Long notes can continue onto the next page.
• Insert images from files, drag and drop them, or paste from the clipboard. Move, resize, crop and draw on them.
• Follow existing links or click to place a new link with your own label. Added links stay clickable after export.
• Mix your own pen colours, switch between recent colours and save favourites. Set stroke widths by tool and adjust the size of the drawing cursor. Free includes one custom colour favourite and one custom size favourite per drawing tool.

Create, read and organise documents
• Create a blank PDF with a name, page count and standard or custom paper size. Insert blank pages or remove pages and undo changes before saving.
• Switch between View and Edit, zoom in or use full screen. Search the document and your typed notes, jump to a page or navigate with the document outline.
• Bookmark and rename important pages. Personal bookmarks carry over when you save a PDF with annotations.
• Open files from your device or the web. Drafts save locally as you work, and exported files include your annotations and added margins.
• Choose a toolbar theme or customise the background, pattern, accent and button colours. Replay the guided tour or request a feature from Settings. The core editor supports 20 languages, including a right-to-left interface for Arabic.

Free offline PDF tools
• Merge PDFs in the order you choose.
• Split a PDF into page ranges or separate pages. Multiple outputs download together as a ZIP.
• Compress a PDF while keeping text and links, or choose image-based compression.
• Convert PDF to Word (.docx) as editable extracted text or page images. Convert Word documents to PDF.
• Convert PDF to PowerPoint (.pptx) as one page image per slide. Convert PowerPoint presentations to PDF.

Start with a file from your device or use the PDF you have open, including its annotations. Complex Word and PowerPoint layouts can change during conversion. These tools work without an account and process your files on your device.

SidePDF Pro
• Video Notes. Capture a frame from supported video and course sites such as YouTube and Udemy. Copy it to the clipboard or save it as a page with a clickable timestamp.
• Slide scanning. Scan a video for distinct slides, preview the results and choose the frames to keep. Save them as a PDF, open them for editing or add them to an existing notebook.
• Notebook Library. Keep video captures, imported PDF pages and notes together by course or project. Search, rename and reopen notebooks, import existing .sidepdf files, or try the free sample.
• Editable projects. Save a portable .sidepdf file so you can reopen and edit your notes, images, drawings and page layouts later.
• Reusable page layouts. Apply Cornell, lined or graph guides, or place a screenshot above lined notes. Adjust spacing, margins and colours, apply guides to selected pages and save your own layouts.
• Unlimited favourites. Save more drawing colours and sizes to switch between them in one click.

Files stay on your device
SidePDF processes documents, conversions and captured frames in your browser. It never uploads those files. The free editor works without signing in. SidePDF Pro uses Google sign-in and Paddle checkout.
```

**3,826 characters.**

Keep feature terms in context. A trailing keyword list was rejected on an earlier submission.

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
