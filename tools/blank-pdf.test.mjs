import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PDFDocument } from '../libs/pdf-lib.esm.min.js';
import { blankPdfFilename, blankPdfRequest, createBlankPdf, MAX_BLANK_PAGES } from '../viewer/blank-pdf.js';

test('new PDF routes accept only a valid ID and a supported page count', () => {
  const id = randomUUID();
  assert.equal(blankPdfRequest(new URLSearchParams()), null);
  for (const pages of ['', '0', '-1', '1.5', 'many', String(MAX_BLANK_PAGES + 1)]) {
    assert.throws(() => blankPdfRequest(new URLSearchParams({blankPdf: id, pages})), RangeError);
  }
  assert.throws(() => blankPdfRequest(new URLSearchParams({blankPdf: 'invalid', pages: '1'})), RangeError);
  assert.deepEqual(blankPdfRequest(new URLSearchParams({blankPdf: id, pages: '3'})), {id, pageCount:3, width:612, height:792});
  for (const dimensions of [{paper:'unknown'}, {paper:'custom', width:'20', height:'200'}, {paper:'custom', width:'200'}]) {
    assert.throws(() => blankPdfRequest(new URLSearchParams({blankPdf: id, pages: '1', ...dimensions})), RangeError);
  }
});

test('generated PDF pages are blank and identical-size drafts use separate PDF fingerprints', async () => {
  const id = randomUUID();
  const source = blankPdfRequest(new URLSearchParams({blankPdf:id, pages:'3'}));
  const pdf = await PDFDocument.load(await createBlankPdf(source));
  const reopened = await PDFDocument.load(await createBlankPdf(source));
  const another = await PDFDocument.load(await createBlankPdf({...source, id:randomUUID()}));
  const fingerprint = doc => doc.context.trailerInfo.ID.get(0).toString();
  assert.equal(pdf.getPageCount(), 3);
  for (const page of pdf.getPages()) {
    assert.deepEqual(page.getSize(), {width:612, height:792});
    assert.equal(page.node.Contents(), undefined);
  }
  assert.equal(fingerprint(reopened), fingerprint(pdf));
  assert.notEqual(fingerprint(another), fingerprint(pdf));
});

test('standard and landscape custom sizes reach every page of the generated PDF', async () => {
  for (const [values, expected] of [
    [{paper:'a4'}, [210, 297]],
    [{paper:'custom', width:'260.5', height:'165'}, [260.5, 165]],
  ]) {
    const params = new URLSearchParams({blankPdf:randomUUID(), pages:'2', ...values});
    const pdf = await PDFDocument.load(await createBlankPdf(blankPdfRequest(params)));
    for (const page of pdf.getPages()) {
      const {width,height} = page.getSize();
      [width,height].forEach((points, i) => assert.ok(Math.abs(points * 25.4 / 72 - expected[i]) < .001));
    }
  }
});

test('a new PDF uses the chosen name as its filename and metadata title', async () => {
  const name = blankPdfFilename('  Résumé notes.PDF  ');
  assert.equal(name, 'Résumé notes.pdf');
  assert.equal(blankPdfFilename(''), 'Untitled.pdf');
  assert.equal(blankPdfFilename('R:/Course'), 'R--Course.pdf');
  assert.equal(blankPdfFilename('CON.pdf'), '_CON.pdf');
  const request = blankPdfRequest(new URLSearchParams({blankPdf:randomUUID(), pages:'1'}));
  const pdf = await PDFDocument.load(await createBlankPdf({...request, filename:name}));
  assert.equal(pdf.getTitle(), 'Résumé notes');
});
