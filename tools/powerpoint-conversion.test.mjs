import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openOfficeArchive } from '../viewer/office-archive.js';
import { pdfToPowerPoint } from '../viewer/powerpoint-conversion.js';

const pixel = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jhucAAAAASUVORK5CYII=', 'base64'));

test('PDF to PowerPoint generates ordered picture slides with complete relationships', async () => {
  const pages = [{width:612,height:792},{width:720,height:405}];
  const pdf = {numPages:pages.length, async getPage(number) { return pages[number-1]; }};
  const progress = [];
  const result = await pdfToPowerPoint(pdf, {
    title:'Research & Notes',
    renderPage:async page => ({...page,bytes:pixel}),
    onProgress:(done,total) => progress.push([done,total]),
  });
  const archive = openOfficeArchive(result);
  const presentation = archive.text('ppt/presentation.xml');
  assert.match(presentation, /<p:sldId id="256" r:id="rId3"\/><p:sldId id="257" r:id="rId4"\/>/);
  assert.match(presentation, /<p:sldSz cx="7772400" cy="10058400"\/>/);
  assert.match(archive.text('docProps/core.xml'), /Research &amp; Notes/);
  assert(archive.has('ppt/slideLayouts/slideLayout1.xml'));
  assert(archive.has('ppt/slideMasters/slideMaster1.xml'));
  assert(archive.has('ppt/theme/theme1.xml'));
  assert.match(archive.text('ppt/slides/_rels/slide2.xml.rels'), /\.\.\/media\/page2\.png/);
  assert.match(archive.text('ppt/slides/slide2.xml'), /<a:off x="0" y="2843213"\/><a:ext cx="7772400" cy="4371975"\/>/);
  assert.deepEqual(archive.read('ppt/media/page1.png'), pixel);
  assert.deepEqual(progress, [[1,2],[2,2]]);
});

test('PDF to PowerPoint rejects empty and invalid pages before creating an output', async () => {
  await assert.rejects(pdfToPowerPoint({numPages:0}, {renderPage:async()=>null}), /300 PDF pages/);
  const pdf = {numPages:1, async getPage() { return {}; }};
  await assert.rejects(pdfToPowerPoint(pdf, {renderPage:async()=>({bytes:pixel,width:0,height:720})}), /render PDF page 1/);
});
