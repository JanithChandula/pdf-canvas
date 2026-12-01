import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fetchPdfSource, parsePdfSource } from '../viewer/pdf-source.js';

const editor = 'chrome-extension://test/viewer/viewer.html';
const handoff = 'chrome-extension://test/viewer/pdf-handoff.html';

test('remote PDF navigation preserves signed query parameters and page fragments', () => {
  const source = 'https://example.test/My%20notes.PDF?token=a%2Bb&size=large#page=2';
  const fromHandoff = parsePdfSource(handoff + '?file=' + source, { remoteOnly: true });
  assert.equal(fromHandoff.href, source);
  const target = new URL(editor);
  target.searchParams.set('file', fromHandoff.href);
  assert.equal(parsePdfSource(target.href).href, source);
});

test('handoff accepts HTTP PDFs, while local PDFs and fixtures use their own entry points', () => {
  const local = 'file:///tmp/My%20notes.pdf';
  assert.equal(parsePdfSource(editor + '?file=' + encodeURIComponent(local)).href, local);
  assert.equal(parsePdfSource(handoff + '?file=' + local, { remoteOnly: true }), null);
  assert.equal(parsePdfSource(handoff + '?file=https://example.test/notes', { remoteOnly: true }), null);
  assert.equal(parsePdfSource(handoff + '?file=ftp://example.test/notes.pdf', { remoteOnly: true }), null);
  assert.equal(parsePdfSource(editor + '?file=/tools/sample.pdf'), null);
  assert.equal(parsePdfSource('http://localhost:8321/viewer/viewer.html?file=/tools/sample.pdf').href,
    'http://localhost:8321/tools/sample.pdf');
});

test('only the PDF handoff is public', () => {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
  const exposed = manifest.web_accessible_resources.flatMap(entry => entry.resources);
  assert(exposed.includes('viewer/pdf-handoff.html'));
  assert(!exposed.includes('viewer/viewer.html'));
});

test('public downloads omit credentials and a signed-in retry stays on its original URL', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('%PDF-1.7'));
  const source = new URL('https://example.test/notes.pdf');
  await fetchPdfSource(source);
  await fetchPdfSource(source, true);
  assert.deepEqual(fetch.mock.calls.map(call => call.arguments), [
    [source, { credentials: 'omit', redirect: 'follow', referrerPolicy: 'no-referrer' }],
    [source, { credentials: 'include', redirect: 'error', referrerPolicy: 'no-referrer' }],
  ]);
});
