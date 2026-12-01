import { parsePdfSource } from './pdf-source.js';

if (window.top === window) {
  const source = parsePdfSource(location.href, { remoteOnly: true });
  if (source) {
    const editor = new URL('viewer.html', location.href);
    editor.searchParams.set('file', source.href);
    location.replace(editor.href);
  } else {
    document.body.textContent = 'SidePDF could not open this PDF link.';
  }
}
