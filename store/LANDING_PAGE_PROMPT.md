# Landing page prompt

Paste everything inside the fence below into Claude Code (ideally in a fresh
directory, e.g. `~/Projects/pdf-note-site`). Delete or edit the bracketed
`[…]` placeholders first — they're the only things it can't know.

---

```
Build a marketing landing page for a Chrome extension I've built. Single
static page, no backend, no framework, no build step — one self-contained
index.html with inline CSS and inline JS, plus an assets folder. It has to
work opened straight from the filesystem and deploy as static files to
[Netlify / Vercel / GitHub Pages / my own host at jotlayer.com].

=== THE PRODUCT ===

Name: PDF Note Taker & Annotator
Chrome Web Store URL: [paste your listing URL, or use # for now]
Price: free
Version: 1.0.0

One-line pitch: Write your notes NEXT TO the text, not on top of it.

What it is: a Chrome extension that replaces Chrome's built-in PDF viewer
with an annotation workspace.

=== THE ONE THING THAT MAKES IT DIFFERENT ===

This is the whole story and the page must lead with it.

Every other PDF annotator makes you scribble ON the document, cramming notes
into whatever white space happens to be left. This one widens the page
itself. Hover a page, press + on the left edge or the right edge, and blank
margin space opens up — up to three page-widths per side, independently, per
page.

That space is not an overlay or a sidebar. When you save, the PDF's actual
page geometry is expanded, so the margin becomes a real part of the page.
Open the file in Preview, Acrobat, or on a phone and the notes are simply
part of the document. Nothing is lost, nothing needs the extension to be
read.

The killer use case: Cornell notes on any PDF. A narrow cue column on the
left for questions and keywords, the original page in the middle, a wide
notes column on the right. No printing, no templates, no copying the reading
into a separate notebook — source and thinking on the same page. Call this
out as its own section; it's a taught study method people search for by name.

=== FEATURES (for the feature grid) ===

- Widen either margin — left, right or both, per page, up to 3 page-widths
  each. Becomes real page geometry in the saved file.
- Handwrite — pressure-sensitive inking for stylus and tablet, smooth
  tapered strokes. Works with mouse and trackpad too.
- Highlight real text — select text normally; it becomes a clean per-line
  highlight, multiply-blended so the words stay readable underneath.
- Type formatted notes — click anywhere and type. Fixed-width boxes that
  reflow, resizable, Ctrl+B to bold any range, adjustable size and colour.
  Exports as real selectable, searchable PDF text — not a flattened image.
- Notes flow across pages — when a note outgrows its page it continues into
  a linked note at the top of the next page, chaining as far as needed.
  Shorten the text and it pulls back up.
- Arrows — drag an arrow to tie a margin note to the exact line it refers to.
- Hollow boxes — outline a formula, diagram or clause; the middle stays
  transparent so what you boxed is still readable.
- Images — insert screenshots and diagrams via file picker, drag-and-drop or
  paste. Move and resize freely. They sit on the lowest layer, so you can
  ink and write directly on top of them.
- Erase and undo — remove individual strokes, arrows, boxes and highlights.
- Jump to any page — type a page number in the toolbar.
- Saves into the same file — writes back to the file you opened, so you
  don't end up with a folder of "document-annotated-final-v2.pdf".
- Drafts autosave locally as you work, keyed to the document, so reopening
  picks up exactly where you left off and stays editable.

=== PRIVACY (needs a prominent section — it's a real differentiator) ===

No account, no sign-up, no server, no analytics, no tracking of any kind.
PDFs are never uploaded anywhere. Every page is rendered, annotated and
saved entirely inside the browser; notes live in local browser storage on
the user's own machine. Every library ships inside the extension package —
no remote code. Privacy policy: https://jotlayer.com/sidepdf/privacy

=== AUDIENCE ===

Students annotating lecture slides and textbooks. Researchers marking up
papers. Lawyers and editors reviewing contracts. Engineers redlining specs.
Anyone who has ever printed a PDF just to scribble in the margins.

=== HOW IT WORKS (four steps, for a numbered section) ===

1. Open any PDF — click a PDF link, open a local file, or use the toolbar's
   Open button.
2. Hover a page and press + on the left or right edge to open margin space.
3. Pick a tool — pen, arrow, box, highlighter, text or eraser.
4. Press Save. Everything is baked into the PDF permanently.

=== PAGE STRUCTURE ===

1. Sticky slim header: product name/logo left, "Add to Chrome" button right.
2. Hero: the headline claim, one supporting sentence, "Add to Chrome —
   it's free" CTA, and a secondary "See how it works" anchor link. Include
   a hero visual (see below).
3. The problem/solution beat: one short section contrasting annotating ON
   the page vs BESIDE it. This is where the animated margin demo goes.
4. Cornell notes section — its own block, with a simple three-column
   diagram (cue column | page | notes column).
5. Feature grid — cards from the list above, margins first, then ink,
   highlight, text, then the rest.
6. "How it works" — the four numbered steps.
7. Privacy section — plain, confident, no fear-mongering.
8. FAQ (accordion, semantic <details>/<summary>):
   - Do my notes work in other PDF readers? Yes — they're baked into the
     page itself.
   - Does it upload my files? No. Nothing leaves your computer.
   - Does it work with local files? Yes, after enabling "Allow access to
     file URLs" on the extension's details page.
   - Can I still select and search the text? Yes, on the original page and
     on typed notes.
   - Is it free? Yes.
   - What about scanned PDFs, rotated pages, unusual crop boxes? All
     handled.
9. Final CTA band.
10. Footer: privacy policy link, support email support@jotlayer.com,
    copyright.

=== HERO VISUAL — already built, use it as-is ===

The hero is done. It lives at [path]/store/hero-demo.html — a complete,
self-contained, interactive MacBook mock. Lift its markup, CSS and script
into the page's hero section rather than rebuilding it. Do not replace it
with a screenshot or a static image.

What it does, so you don't break it while integrating:

- A MacBook (CSS-drawn lid, notch, chin and base) containing the extension's
  dark toolbar and a PDF page with a cream margin on each side.
- Red + and − controls at the page's top-left and top-right corners. They
  are REAL buttons: pressing + widens that margin by one step (max 3),
  pressing − closes it by one. The page visibly gets wider.
- Handwritten SVG notes draw themselves into a margin as it opens, and
  disappear as it closes — red cue marks and an arrow on the left, blue
  notes on the right, plus a yellow highlight on the page.
- On scroll into view it plays a short idle demo (right margin twice, then
  left once) that lands on the Cornell layout, then hands control to the
  visitor. First press on any button stops the demo permanently.
- `prefers-reduced-motion: reduce` shows the finished state with no motion.
- Scales by a single font-size knob; the buttons stop shrinking at a 24px
  tap target so they stay usable on a phone.

Keep the caption underneath ("Press + to open a margin, − to close it…") —
it tells visitors the thing is interactive.

=== DESIGN DIRECTION ===

Match the extension's own UI so the page and the product feel like one
thing. Its palette:

  --bg:          #4b4b53   (workspace grey)
  --toolbar-bg:  #1b1b1f   (near-black chrome)
  --toolbar-fg:  #ececf1
  --muted:       #9b9ba6
  --accent:      #3b82f6   (blue — CTAs and highlights)
  --margin-tint: #fbfbf6   (the warm off-white of the margin area)
  page:          #ffffff on a soft shadow

Direction: calm, focused, studious — a tool for reading and thinking, not a
loud SaaS page. Light background overall with the dark toolbar colour used
for the header and the final CTA band. Use --margin-tint as the section
background wherever you're talking about margins; it visually rhymes with
the product. Generous whitespace, a readable measure (~65ch) for body copy,
system font stack, no icon libraries or external fonts — inline SVG icons
only.

Hard requirements:
- Fully responsive; nothing scrolls horizontally on mobile.
- Light and dark mode via prefers-color-scheme.
- Accessible: real semantic landmarks, visible focus rings, alt text,
  WCAG AA contrast, keyboard-operable FAQ.
- Self-contained: no CDN scripts, no external stylesheets, no web fonts.
- Fast: no framework, minimal JS (smooth-scroll and the scroll-triggered
  animation only).
- SEO: <title>, meta description, canonical, Open Graph and Twitter card
  tags, JSON-LD SoftwareApplication schema, and one <h1>.

Write the copy so the phrases people actually search for fall out of it
naturally — taking notes on a PDF, annotating and highlighting, writing in
the margin, Cornell notes. Put them in real sentences in the headings and
body. Do not add a keyword list anywhere on the page, in meta keywords, or
in hidden text.

=== ASSETS I HAVE ===

Copy these in and use them (icon for the header/favicon, promo tiles for
Open Graph):
  [path]/icons/icon-128.png
  [path]/store/icon-512.png
  [path]/store/promo-1400x560.png
  [path]/store/promo-440x280.png

I do not have product screenshots yet. Leave clearly-marked, correctly-sized
placeholder slots in the feature grid where screenshots will go, so I can
drop them in later without touching the layout.

=== DELIVERABLE ===

index.html (self-contained), an assets/ folder with the icons copied in, and
a short README explaining how to deploy and where to drop screenshots later.
When you're done, serve it locally and show me a screenshot of the finished
page at both desktop and mobile widths.
```

---

## Notes on using this

- **Fill in the bracketed placeholders first**, especially the Chrome Web
  Store URL and the asset paths (`[path]` → this repo's absolute path).
- **The hero animation is the point.** If Claude Code stubs it with a static
  image, push back and ask for the animated version — a landing page for
  this product lives or dies on showing the margin opening up.
- **Screenshots.** You still need real ones (you need at least one 1280×800
  for the store anyway). Once you have them, a follow-up prompt of "drop
  these into the placeholder slots" is enough.
- **Don't let it invent features.** Everything in the prompt is true of the
  build as it stands. If the page comes back claiming OCR, cloud sync,
  collaboration or mobile apps, cut it.
