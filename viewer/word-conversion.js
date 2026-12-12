import { escapeXml, makeOfficeArchive } from './office-archive.js';
export { wordToPdf } from './word-pdf.js';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

function textLines(items) {
  const lines = [];
  let line;
  const flush = () => {
    if (line?.text.trim()) lines.push(line);
    line = null;
  };
  for (const item of items) {
    if (typeof item.str !== 'string') continue;
    if (item.str) {
      const [, , , , x, y] = item.transform;
      const size = Math.max(6, Math.min(36, item.height || Math.hypot(item.transform[2], item.transform[3]) || 11));
      if (line && Math.abs(line.y - y) > Math.max(2, size * .55)) flush();
      line ??= {text:'', y, size, right:x, rtl:item.dir === 'rtl'};
      if (!line.rtl && line.text && !/\s$/.test(line.text) && !/^\s/.test(item.str) && x - line.right > size * .18) line.text += ' ';
      line.text += item.str;
      line.right = x + item.width;
    }
    if (item.hasEOL) flush();
  }
  flush();
  return lines;
}

function sectionProperties(width, height, final) {
  return `<w:sectPr>${final ? '' : '<w:type w:val="nextPage"/>'}<w:pgSz w:w="${Math.round(width * 20)}" w:h="${Math.round(height * 20)}"${width > height ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr>`;
}

function imageRun(image, pageNumber, width, height) {
  const scale = Math.min((width - 72) / image.width, (height - 86) / image.height);
  const cx = Math.round(image.width * scale * 12700);
  const cy = Math.round(image.height * scale * 12700);
  const name = `Page ${pageNumber}`;
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${pageNumber}" name="${name}"/>
  <a:graphic><a:graphicData uri="${DRAWING}/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${pageNumber}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr>
  <pic:blipFill><a:blip r:embed="rId${pageNumber}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>
  </wp:inline></w:drawing></w:r>`;
}

function paragraph(run, section, {rtl = false, center = false} = {}) {
  const direction = rtl ? '<w:bidi/>' : '';
  const alignment = center ? '<w:jc w:val="center"/>' : '';
  return `<w:p><w:pPr>${direction}<w:spacing w:before="0" w:after="0"/>${alignment}${section}</w:pPr>${run}</w:p>`;
}

export async function pdfToWord(pdf, { mode = 'editable', renderPage, onProgress = () => {} } = {}) {
  if (pdf.numPages < 1 || pdf.numPages > 500) throw Error('Convert a PDF with 1 to 500 pages at a time.');
  const files = {};
  const blocks = [];
  const imageRelationships = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({scale:1});
    const scale = Math.min(1, 1584 / Math.max(viewport.width, viewport.height));
    const width = Math.max(144, viewport.width * scale);
    const height = Math.max(144, viewport.height * scale);
    const final = pageNumber === pdf.numPages;
    const section = sectionProperties(width, height, final);
    const lines = mode === 'appearance' ? [] : textLines((await page.getTextContent()).items);
    if (lines.length) {
      for (const [index, line] of lines.entries()) {
        const size = Math.round(line.size * 2);
        const text = escapeXml(line.text);
        const rtl = line.rtl ? '<w:rtl/>' : '';
        const run = `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>${rtl}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;
        blocks.push(paragraph(run, !final && index === lines.length - 1 ? section : '', {rtl:line.rtl}));
      }
    } else {
      if (typeof renderPage !== 'function') throw Error('This PDF page needs image rendering for Word export.');
      const image = await renderPage(page);
      const path = `media/page-${pageNumber}.jpg`;
      files[`word/${path}`] = image.bytes;
      imageRelationships.push(`<Relationship Id="rId${pageNumber}" Type="${R}/image" Target="${path}"/>`);
      blocks.push(paragraph(imageRun(image, pageNumber, width, height), final ? '' : section, {center:true}));
    }
    if (final) blocks.push(section);
    onProgress(pageNumber, pdf.numPages);
  }

  files['[Content_Types].xml'] = `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  files['_rels/.rels'] = `${XML}<Relationships xmlns="${PACKAGE_REL}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`;
  files['word/document.xml'] = `${XML}<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="${DRAWING}/wordprocessingDrawing" xmlns:a="${DRAWING}/main" xmlns:pic="${DRAWING}/picture"><w:body>${blocks.join('')}</w:body></w:document>`;
  if (imageRelationships.length) files['word/_rels/document.xml.rels'] = `${XML}<Relationships xmlns="${PACKAGE_REL}">${imageRelationships.join('')}</Relationships>`;
  return makeOfficeArchive(files);
}
