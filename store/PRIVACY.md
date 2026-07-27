# Privacy Policy — PDF Note Taker

**Last updated: 22 July 2026**

## Summary

PDF Note Taker does not collect, transmit, sell or share any user data. The
extension has no servers, no accounts and no analytics. Everything it does
happens locally inside your browser.

## What the extension accesses

**The PDF you open.** To display and annotate a document, the extension
reads the bytes of the PDF file you have navigated to or opened. This
happens entirely within your browser. The document is never uploaded to us
or to any third party, because the extension has no server to upload it to.

**Your annotations.** Ink strokes, highlights, typed notes and any images
you insert are saved in your browser's local IndexedDB storage on your own
device, so your work reappears when you reopen the same document. This data
never leaves your computer.

**The file you save to.** If you use the Save button, the extension writes
the annotated PDF back to a file you have explicitly chosen through Chrome's
own file picker. It cannot read or write any other file on your system.

## What the extension does NOT do

- No data of any kind is transmitted to the developer or to third parties.
- No analytics, telemetry, tracking pixels, advertising or fingerprinting.
- No user accounts, registration or sign-in.
- No browsing history collection. The extension inspects tab URLs only to
  detect that a tab is navigating to a PDF so it can open the viewer, and
  those URLs are never stored or transmitted.
- No remote code. All libraries are bundled inside the extension package.

## Permissions and why they exist

| Permission | Why it is needed |
|---|---|
| `declarativeNetRequest` | To redirect PDF links to the extension's viewer page. |
| `tabs` | To detect navigations to local `file://` PDFs (which the redirect API cannot match) and to open the viewer from the toolbar icon. |
| `unlimitedStorage` | So handwriting and inserted images can be stored locally beyond the default quota. |
| Access to all sites | So the viewer can read the PDF you open, whichever website hosts it. Used for nothing else. |

## Deleting your data

All data lives in your browser. Removing the extension, or clearing site data
for it via `chrome://settings/content/all`, permanently deletes every stored
annotation. There is nothing stored elsewhere for us to delete.

## Children's privacy

The extension collects no data from anyone, including children under 13.

## Changes to this policy

If this policy changes, the updated version will be published at this same
URL with a revised "last updated" date.

## Contact

Questions about this policy: **<your-contact-email@example.com>**

> Replace the address above with a real contact email before publishing —
> the Chrome Web Store requires a working contact for the listing.
