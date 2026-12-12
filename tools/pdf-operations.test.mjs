import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PDFDocument, PDFName, decodePDFRawStream, degrees } from '../libs/pdf-lib.esm.min.js';
import { compressPdf, mergePdfs, parsePageGroups, splitPdf } from '../viewer/pdf-operations.js';

async function makePdf(widths) {
  const pdf = await PDFDocument.create();
  for (const width of widths) pdf.addPage([width, 400]);
  pdf.getPage(0).setRotation(degrees(90));
  return pdf.save();
}

async function pageWidths(bytes) {
  return (await PDFDocument.load(bytes)).getPages().map(page => page.getWidth());
}

test('merging retains input order, page dimensions and page rotation', async () => {
  const output = await mergePdfs([await makePdf([310, 420]), await makePdf([225])]);
  const pdf = await PDFDocument.load(output);
  assert.deepEqual(pdf.getPages().map(page => page.getSize()), [
    {width: 310, height: 400}, {width: 420, height: 400}, {width: 225, height: 400},
  ]);
  assert.deepEqual(pdf.getPages().map(page => page.getRotation().angle), [90, 0, 90]);
});

test('splitting writes each requested group in order and supports one file per page', async () => {
  const source = await makePdf([100, 200, 300, 400]);
  const groups = parsePageGroups('3–4, 1, 2-3', 4);
  assert.deepEqual(groups, [[2, 3], [0], [1, 2]]);
  const selected = await splitPdf(source, groups);
  assert.deepEqual(await Promise.all(selected.map(pageWidths)), [[300, 400], [100], [200, 300]]);
  assert.deepEqual(await Promise.all((await splitPdf(source)).map(pageWidths)), [[100], [200], [300], [400]]);
  for (const range of ['', '0', '7', '4-2', '1,', '1.5', '1-9007199254740993']) {
    assert.throws(() => parsePageGroups(range, 4));
  }
  await assert.rejects(splitPdf(source, [[4]]), /pages 1–4/);
});

test('lossless compression reduces raw stream size and preserves its decoded contents', async () => {
  const pdf = await PDFDocument.create();
  pdf.setTitle('Preserve this title');
  const page = pdf.addPage([612, 792]);
  const text = new TextEncoder().encode('q\nQ\n'.repeat(2000));
  page.node.addContentStream(pdf.context.register(pdf.context.stream(text)));
  const source = await pdf.save({ useObjectStreams: false });
  const compressed = await compressPdf(source);
  assert.ok(compressed.length < source.length);
  const result = await PDFDocument.load(compressed);
  const contents = result.getPage(0).node.Contents();
  const stream = result.context.lookup(contents.get(0));
  assert.equal(stream.dict.get(PDFName.of('Filter')).asString(), '/FlateDecode');
  assert.deepEqual(decodePDFRawStream(stream).decode(), text);
  assert.equal(result.getTitle(), 'Preserve this title');
  assert.deepEqual(await compressPdf(compressed), compressed);
});

test('tools reject invalid PDFs and compression protects byte-range signatures', async () => {
  await assert.rejects(mergePdfs([await makePdf([100]), new Uint8Array(20)]), /valid PDF/);
  await assert.rejects(splitPdf(new Uint8Array(20)), /valid PDF/);
  const pdf = await PDFDocument.create();
  pdf.addPage();
  pdf.context.register(pdf.context.obj({ Type: 'Sig', ByteRange: [0, 1, 2, 3], Contents: 'Marker' }));
  await assert.rejects(compressPdf(await pdf.save()), /digital signature/);
});
