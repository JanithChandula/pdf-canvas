import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openOfficeArchive } from '../viewer/office-archive.js';
import { pdfToWord } from '../viewer/word-conversion.js';

const makePage = items => ({
  getViewport: () => ({width:612,height:792}),
  async getTextContent() { return {items}; },
});

test('PDF to Word packages escaped editable text and image-only pages', async () => {
  const text = makePage([
    {str:'Review & approve',height:14,width:114,transform:[14,0,0,14,72,704],hasEOL:true},
    {str:'Résumé café',height:11,width:72,transform:[11,0,0,11,72,676]},
  ]);
  const scan = makePage([]);
  const jpeg = new Uint8Array([255,216,255,217]);
  const progress = [];
  const docx = await pdfToWord({numPages:2, getPage:pageNumber => [text,scan][pageNumber-1]}, {
    async renderPage(page) {
      assert.equal(page,scan);
      return {bytes:jpeg,width:612,height:792};
    },
    onProgress:(...args) => progress.push(args),
  });
  const archive = openOfficeArchive(docx);
  const document = archive.text('word/document.xml');
  assert.match(document, /<w:t xml:space="preserve">Review &amp; approve<\/w:t>/);
  assert.match(document, /<w:t xml:space="preserve">Résumé café<\/w:t>/);
  assert.match(document, /<w:type w:val="nextPage"\/>/);
  assert.match(document, /<a:blip r:embed="rId2"\/>/);
  assert.match(archive.text('word/_rels/document.xml.rels'), /Target="media\/page-2\.jpg"/);
  assert.deepEqual(archive.read('word/media/page-2.jpg'),jpeg);
  assert.deepEqual(progress,[[1,2],[2,2]]);
});
