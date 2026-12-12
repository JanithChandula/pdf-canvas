import assert from 'node:assert/strict';
import { test } from 'node:test';
import { escapeXml, makeOfficeArchive, openOfficeArchive, resolveOfficePath } from '../viewer/office-archive.js';

test('Office archive round-trips document parts and embedded pictures', () => {
  const image = Uint8Array.of(0x89, 0x50, 0x4e, 0x47);
  const archive = openOfficeArchive(makeOfficeArchive({
    '[Content_Types].xml':'<Types/>',
    'word/document.xml':'<document>Notes</document>',
    'word/media/page.png':image,
    'word/embeddings/other.bin':Uint8Array.of(1, 2, 3),
  }));
  assert.equal(archive.text('word/document.xml'), '<document>Notes</document>');
  assert.deepEqual(archive.read('word/media/page.png'), image);
  assert.equal(archive.has('word/embeddings/other.bin'), false);
});

test('Office relationships resolve within the package and XML text is escaped', () => {
  assert.equal(resolveOfficePath('', 'word/document.xml'), 'word/document.xml');
  assert.equal(resolveOfficePath('ppt/slides/slide1.xml', '../media/cover%20photo.png'), 'ppt/media/cover photo.png');
  assert.equal(resolveOfficePath('word/document.xml', 'https://example.test/image.png'), null);
  assert.equal(resolveOfficePath('', '../outside.xml'), null);
  assert.equal(escapeXml('A < B & "C"\u0000'), 'A &lt; B &amp; &quot;C&quot;');
});
