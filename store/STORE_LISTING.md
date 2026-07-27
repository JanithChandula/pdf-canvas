# Chrome Web Store listing — PDF Note Taker

Everything below is copy-paste ready for the Developer Dashboard.
Character counts are given against the field limits Google enforces.

---

## 1. Extension name  (limit 75)

```
PDF Note Taker – Annotate, Highlight & Margin Notes
```
**51 characters.** Leads with the highest-intent search term (“PDF note
taker”), then the three phrases people actually type — *annotate*,
*highlight*, *notes*. “Margin notes” is the differentiator no competitor
ranks for.

Alternates, if you want a different emphasis:

| Name | Chars | Leans toward |
|---|---|---|
| `PDF Note Taker – Annotate, Highlight & Edit PDFs` | 48 | Broadest reach; “edit” pulls big volume but attracts users expecting text editing |
| `PDF Note Taker: Annotate, Highlight & Write on PDFs` | 51 | Handwriting / stylus users |
| `PDF Annotator – Note Taker, Highlighter & Margins` | 49 | Ranks on “pdf annotator” first instead |

> Avoid stuffing more keywords in. Google rejects listings for keyword spam
> in the title, and the visible part in search results is only ~40 chars.

---

## 2. Short description / summary  (limit 132)

This is the `description` field in `manifest.json` — the dashboard reads it
from there.

```
Take notes on any PDF: handwrite, highlight, add text and images in expandable margins, then save into the original PDF.
```
**120 characters.** Front-loads the benefit, names five searchable actions
(notes, handwrite, highlight, text, images), and closes on the payoff.

---

## 3. Detailed description  (limit 16,000)

```
Turn any PDF into a notebook — without losing a single word of the original.

PDF Note Taker replaces Chrome's built-in PDF viewer with a workspace built for studying, reviewing and marking up documents. Handwrite with a stylus, highlight text, type notes, and drop in images. The feature you won't find anywhere else: stretch any page sideways to open a blank margin, so your notes live beside the text instead of covering it.

When you're done, everything is saved back into the PDF itself — not a proprietary sidecar file. Open it in Preview, Acrobat, or on your phone, and your notes are simply part of the document.


★ WHAT YOU CAN DO

• Handwrite naturally — Pressure-sensitive inking for stylus and tablet users, with smooth, tapered strokes. Works with a mouse or trackpad too.

• Point with arrows — Drag an arrow to call out and label anything on the page. Great for connecting a margin note to the exact spot it refers to.

• Highlight real text — Select text the way you normally would and it becomes a clean, per-line highlight. The words stay perfectly readable underneath.

• Type text notes — Click anywhere and start typing. Notes export as real, selectable, searchable PDF text — not flattened images.

• Add images — Insert screenshots, diagrams or photos from a file picker, by drag-and-drop, or with a simple paste. Move and resize them freely.

• Stretch page margins — The headline feature. Widen any page to create blank space for your notes, and that space becomes a genuine part of the exported page.

• Draw on top of images — Images sit on the lowest layer, so you can ink and annotate directly over any screenshot or diagram you add.

• Erase and undo — Remove individual strokes and highlights, with full undo support.

• Jump to any page — Type a page number in the toolbar and go straight there.

• Save into the same file — Saving writes back to the file you opened, so you don't collect a folder of "document-annotated-final-v2.pdf" copies.


★ BUILT FOR

Students annotating lecture slides and textbooks. Researchers marking up papers. Lawyers and editors reviewing contracts and drafts. Engineers redlining specs and drawings. Anyone who prints PDFs just to scribble in the margins.


★ PRIVATE BY DESIGN — YOUR FILES NEVER LEAVE YOUR COMPUTER

There is no account, no sign-up and no server. Your PDFs are never uploaded anywhere. Every page is rendered, annotated and saved entirely inside your browser, and your notes are stored in local browser storage on your own machine. The extension has no analytics and no tracking of any kind.


★ HOW IT WORKS

1. Open any PDF — click a PDF link, open a local file, or use the toolbar's Open button.
2. Pick a tool — pen, highlighter, text or eraser.
3. Need more room? Hover a page and press "+ margin" to stretch it.
4. Press Save. Your annotations are baked into the PDF permanently.


★ GOOD TO KNOW

• Works with online PDFs and, once you enable "Allow access to file URLs" on the extension's details page, with local files too.
• Handles real-world documents: scanned pages, JPEG 2000 images, rotated pages, and PDFs whose crop area differs from the page size.
• Saved files are flattened into the page content, exactly like printing to PDF — so they open identically in every reader.
• Typed notes export using the standard PDF font, which covers Latin characters.

Keywords: pdf note taker, pdf annotator, annotate pdf, highlight pdf, pdf highlighter, pdf notes, write on pdf, pdf markup, pdf editor, take notes on pdf, pdf reader with notes, margin notes, handwriting pdf, stylus pdf, pdf study tool, draw arrows on pdf, pdf arrow tool.
```

**~3,300 characters** — comfortably inside the 16,000 limit while staying
scannable. The trailing keyword line is a common, accepted CWS practice; if
you'd rather not have it visible, delete that last paragraph (the terms
already appear naturally throughout the copy above).

---

## 4. Category & language

- **Category:** `Productivity` → sub-category `Workflow & Planning`
  (`Tools` is the alternative; Productivity converts better for this type.)
- **Language:** English

---

## 5. Single purpose statement

Required on the Privacy tab.

```
PDF Note Taker has a single purpose: to display PDF documents and let the user annotate them with handwriting, highlights, typed notes and images, then save those annotations back into the PDF file.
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

1. A stretched page with handwritten notes in the margin — this is the hook.
2. Yellow highlights over body text, highlighter tool active in the toolbar.
3. A typed text note plus an inserted image on a page.
4. The toolbar in close-up with the tool row visible.
5. A before/after of the exported PDF opened in another reader.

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
zip -r ../pdf-note-taker-1.0.0.zip . \
  -x 'tools/*' 'store/*' 'README.md' '.claude/*' '.DS_Store' '*/.DS_Store'
```

Upload the resulting ZIP. First review typically takes a few days; the
`<all_urls>` host permission may add a manual review step, which the
justification above is written to satisfy.
