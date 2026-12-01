import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from '../libs/pdf-lib.esm.min.js';
import { SAMPLE_NOTEBOOK, createSampleNotebook } from '../viewer/notebook-sample.js';
import { encodeProject, decodeProject } from '../viewer/project-file.js';
import { layoutLines } from '../viewer/page-layouts.js';

test('bundled example includes three video guide pages, PDF reading and editable study notes', async () => {
  const sample = await createSampleNotebook();
  const pdf = await PDFDocument.load(sample.bytes);
  assert.equal(pdf.getPageCount(), SAMPLE_NOTEBOOK.pages);
  assert.equal(pdf.getTitle(), SAMPLE_NOTEBOOK.title);
  assert.equal(sample.images.size, 0); // Every illustrative source is local PDF content.
  assert.equal(SAMPLE_NOTEBOOK.pages,5);
  assert.equal(sample.doc.sourcePages['4'].page, 1);
  assert.ok(sample.doc.pages['4'].highlights.length);
  assert.ok(sample.doc.pages['5'].strokes.length);
  for (const [key, page] of Object.entries(sample.doc.pages)) {
    assert.ok(page.notes.length, 'Each page offers editable notes');
    assert.ok(sample.doc.bookmarks.some(bookmark => bookmark.key === key && bookmark.id));
    if (page.layout) {
      const source = pdf.getPage(Number(key) - 1);
      assert.ok(layoutLines(page.layout, source.getWidth(), source.getHeight(), page.mL, page.mR).length);
    }
  }
  const encoded = await encodeProject({ pdf: sample.bytes, doc: sample.doc, name: 'Learning lab.pdf', imageBlob: id => sample.images.get(id) });
  const restored = await decodeProject(encoded);
  assert.deepEqual(restored.doc, sample.doc);
  assert.deepEqual(restored.pdf, sample.bytes);
});

test('each opening restores a fresh example without carrying over edited annotations', async () => {
  const first = await createSampleNotebook();
  first.doc.pages['1'].notes[0].text = 'My experiment';
  first.doc.pages['5'].strokes.length = 0;
  first.doc.bookmarks.length = 0;
  const reopened = await createSampleNotebook();
  assert.match(reopened.doc.pages['1'].notes[0].text, /My first capture/);
  assert.ok(reopened.doc.pages['5'].strokes.length);
  assert.equal(reopened.doc.bookmarks.length, SAMPLE_NOTEBOOK.pages);
  assert.equal(SAMPLE_NOTEBOOK.id, 'sample');
});
