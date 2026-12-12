import { PDFDocument, StandardFonts, degrees, rgb } from '../libs/pdf-lib.esm.min.js';
import fontkit from '../libs/fontkit.esm.js';
import { openOfficeArchive, resolveOfficePath } from './office-archive.js';

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const STRICT_R = 'http://purl.oclc.org/ooxml/officeDocument/relationships';
const child = (node, name) => Array.from(node?.children || []).find(element => element.localName === name);
const children = (node, name) => Array.from(node?.children || []).filter(element => element.localName === name);
const attr = (node, name) => node?.getAttributeNS(node.namespaceURI, name) ?? node?.getAttribute(name);
const val = (node, name) => attr(child(node, name), 'val');
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const twips = (value, fallback = 0) => value == null || !Number.isFinite(Number(value)) ? fallback : Number(value) / 20;
const defaultStyle = {size:11, color:'171717', bold:false, italic:false, underline:false};
const pdfColor = color => rgb(...[0,2,4].map(index => parseInt(color.slice(index,index+2),16) / 255));
const hex = (value, fallback) => /^[0-9a-f]{6}$/i.test(value || '') ? value : fallback;

let fontBytes;
async function wordFonts(pdf) {
  let regular, bold;
  try {
    fontBytes ??= Promise.all(['Regular','Bold'].map(weight => fetch(new URL(`../libs/fonts/NotoSans-${weight}.ttf`, import.meta.url)).then(response => response.arrayBuffer())));
    const bytes = await fontBytes;
    pdf.registerFontkit(fontkit);
    [regular,bold] = await Promise.all(bytes.map(data => pdf.embedFont(data,{subset:true})));
  } catch {
    [regular,bold] = await Promise.all([StandardFonts.Helvetica,StandardFonts.HelveticaBold].map(name => pdf.embedFont(name)));
  }
  return [regular,bold].map(font => ({font, characters:new Set(font.getCharacterSet())}));
}

function relsPath(part) {
  const slash = part.lastIndexOf('/') + 1;
  return part.slice(0,slash)+'_rels/'+part.slice(slash)+'.rels';
}

function wordParts(archive) {
  const packageRels = archive.xml('_rels/.rels');
  const relationship = children(packageRels?.documentElement,'Relationship').find(node => attr(node,'Type')?.endsWith('/officeDocument'));
  const main = relationship ? resolveOfficePath('',attr(relationship,'Target')) : 'word/document.xml';
  const body = child(main && archive.xml(main)?.documentElement,'body');
  if (!body) throw Error('This file does not contain a readable Word document.');
  const relationships = new Map();
  for (const rel of children(archive.xml(relsPath(main))?.documentElement,'Relationship')) {
    if (attr(rel,'TargetMode') === 'External') continue;
    const path = resolveOfficePath(main,attr(rel,'Target'));
    if (path) relationships.set(attr(rel,'Id'),{path,type:attr(rel,'Type')});
  }
  const related = type => [...relationships.values()].find(item => item.type?.endsWith('/'+type))?.path;
  const styles = related('styles');
  const numbering = related('numbering');
  return {body,relationships,styles:styles && archive.xml(styles)?.documentElement,numbering:numbering && archive.xml(numbering)?.documentElement};
}

function toggle(node, key, fallback) {
  return child(node,key) ? !/^(0|false|off)$/i.test(val(node,key) || '') : fallback;
}

function runStyle(props, base) {
  return {
    size:clamp((Number(val(props,'sz')) || base.size * 2) / 2,5,110),
    color:hex(val(props,'color'),base.color),
    bold:toggle(props,'b',base.bold),
    italic:toggle(props,'i',base.italic),
    underline:child(props,'u') ? val(props,'u') !== 'none' : base.underline,
  };
}

function styleMap(root) {
  const styles = new Map(children(root,'style').map(node => [attr(node,'styleId'),node]));
  const defaultProps = child(child(child(root,'docDefaults'),'rPrDefault'),'rPr');
  const paragraphDefault = children(root,'style').find(node => attr(node,'type') === 'paragraph' && attr(node,'default') === '1');
  const defaults = runStyle(defaultProps,defaultStyle);
  function chain(id) {
    const result = [];
    const visited = new Set();
    while (styles.has(id) && !visited.has(id) && result.length < 24) {
      visited.add(id);
      const node = styles.get(id);
      result.unshift(node);
      id = val(node,'basedOn');
    }
    return result;
  }
  return {chain, defaults, paragraphDefault:attr(paragraphDefault,'styleId')};
}

function sectionMetrics(section) {
  const size = child(section,'pgSz');
  const margin = child(section,'pgMar');
  const width = clamp(twips(attr(size,'w'),612),144,1584);
  const height = clamp(twips(attr(size,'h'),792),144,1584);
  const left = clamp(twips(attr(margin,'left'),72),0,width / 3);
  const right = clamp(twips(attr(margin,'right'),72),0,width / 3);
  const top = clamp(twips(attr(margin,'top'),72),0,height / 3);
  const bottom = clamp(twips(attr(margin,'bottom'),72),0,height / 3);
  return {width,height,left,right,top,bottom,contentWidth:width-left-right,contentHeight:height-top-bottom};
}

function documentSections(body) {
  const result = [];
  let blocks = [];
  function visit(node) {
    for (const block of node?.children || []) {
      switch (block.localName) {
        case 'p':
        case 'tbl': {
          blocks.push(block);
          const section = child(child(block,'pPr'),'sectPr');
          if (section) { result.push({blocks,metrics:sectionMetrics(section)}); blocks = []; }
          break;
        }
        case 'sdt': visit(child(block,'sdtContent')); break;
        case 'customXml': case 'ins': visit(block); break;
      }
    }
  }
  visit(body);
  if (blocks.length || !result.length) result.push({blocks,metrics:sectionMetrics(child(body,'sectPr'))});
  return result;
}

function listReader(numbering) {
  const lists = new Map(children(numbering,'num').map(node => [attr(node,'numId'),val(node,'abstractNumId')]));
  const levels = new Map(children(numbering,'abstractNum').map(node => [attr(node,'abstractNumId'),children(node,'lvl')]));
  const counters = new Map();
  return function prefix(props) {
    const num = child(props,'numPr');
    const id = val(num,'numId');
    if (!id || id === '0') return '';
    const depth = val(num,'ilvl') || '0';
    const level = levels.get(lists.get(id))?.find(node => attr(node,'ilvl') === depth);
    if (!level || val(level,'numFmt') === 'bullet') return '•  ';
    const key = `${id}:${depth}`;
    const count = (counters.get(key) ?? ((Number(val(level,'start')) || 1) - 1)) + 1;
    counters.set(key,count);
    return (val(level,'lvlText') || '%1.').replace(/%\d+/g,String(count))+'  ';
  };
}

function readDrawing(node, relationships) {
  const blip = node.getElementsByTagNameNS('*','blip')[0];
  const rel = relationships.get(blip?.getAttributeNS(R,'embed') || blip?.getAttributeNS(STRICT_R,'embed'));
  if (!rel?.type?.endsWith('/image')) return null;
  const extent = node.getElementsByTagNameNS('*','extent')[0];
  return {kind:'image',path:rel.path,width:Number(attr(extent,'cx')) / 12700,height:Number(attr(extent,'cy')) / 12700};
}

function readParagraph(node, styles, relationships, listPrefix) {
  const props = child(node,'pPr');
  const chain = styles.chain(val(props,'pStyle') || styles.paragraphDefault);
  const pProps = [...chain.map(style => child(style,'pPr')),props].filter(Boolean);
  const findProperty = key => pProps.map(style => child(style,key)).filter(Boolean).at(-1);
  const base = chain.reduce((format,style) => runStyle(child(style,'rPr'),format),styles.defaults);
  const indent = findProperty('ind');
  const spacing = findProperty('spacing');
  const align = attr(findProperty('jc'),'val') || 'left';
  const before = clamp(twips(attr(spacing,'before')),0,144);
  const after = clamp(twips(attr(spacing,'after'),6),0,144);
  const left = clamp(twips(attr(indent,'left') ?? attr(indent,'start')),0,144);
  const right = clamp(twips(attr(indent,'right') ?? attr(indent,'end')),0,144);
  const lineScale = attr(spacing,'lineRule') === 'auto' || !attr(spacing,'lineRule')
    ? clamp((Number(attr(spacing,'line')) || 240) / 240,.9,2.5) : 1;
  const tokens = [];
  const prefix = listPrefix(pProps.findLast(style => child(style,'numPr')));
  if (prefix) tokens.push({kind:'text',text:prefix,style:base});
  function readRuns(parent) {
    for (const item of parent?.children || []) {
      if (item.localName !== 'r') {
        if (['hyperlink','ins','sdt','sdtContent','smartTag','fldSimple'].includes(item.localName)) readRuns(item);
        continue;
      }
      const rPr = child(item,'rPr');
      const styled = styles.chain(val(rPr,'rStyle')).reduce((format,style) => runStyle(child(style,'rPr'),format),base);
      const style = runStyle(rPr,styled);
      for (const content of item.children) {
        if (content.localName === 't') tokens.push({kind:'text',text:content.textContent,style});
        else if (content.localName === 'tab') tokens.push({kind:'text',text:'    ',style});
        else if (content.localName === 'cr' || content.localName === 'br') tokens.push({kind:attr(content,'type') === 'page' ? 'page' : 'line'});
        else if (content.localName === 'drawing') {
          const image = readDrawing(content,relationships);
          if (image) tokens.push(image);
        }
      }
    }
  }
  readRuns(node);
  const pageBreak = toggle(findProperty('pageBreakBefore')?.parentElement,'pageBreakBefore',false);
  return {tokens,base,align,before,after,left,right,lineScale,pageBreak};
}

function textMeasurements(fonts) {
  const raster = globalThis.document?.createElement('canvas');
  const context = raster?.getContext('2d');
  function setCanvasFont(ctx, style) {
    ctx.font = `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${style.size}px sans-serif`;
  }
  return {raster,setCanvasFont,measure(text, style) {
    const {font,characters} = fonts[style.bold ? 1 : 0];
    const supported = Array.from(text).every(char => characters.has(char.codePointAt(0)));
    if (!supported && context) {
      setCanvasFont(context,style);
      return {text,style,width:context.measureText(text).width,raster:true};
    }
    if (!supported) text = Array.from(text,char => characters.has(char.codePointAt(0)) ? char : '?').join('');
    return {text,style,font,width:font.widthOfTextAtSize(text,style.size)};
  }};
}

function wrappedLines(paragraph, width, measure) {
  const {tokens,base,lineScale} = paragraph;
  const output = [];
  let runs = [], used = 0;
  function flush(force = false) {
    while (runs.length && /^\s+$/.test(runs.at(-1).text)) used -= runs.pop().width;
    if (runs.length || force) output.push({kind:'text',runs,width:used,height:Math.max(base.size, ...runs.map(run => run.style.size)) * 1.25 * lineScale});
    runs = []; used = 0;
  }
  function append(run) { runs.push(run); used += run.width; }
  for (const token of tokens) {
    if (token.kind === 'line') { flush(true); continue; }
    if (token.kind !== 'text') { flush(); output.push(token); continue; }
    for (const word of token.text.match(/\S+|\s+/g) || []) {
      const space = /^\s+$/.test(word);
      if (space && !runs.length) continue;
      const run = measure(word,token.style);
      if (used + run.width > width) flush();
      if (space && !runs.length) continue;
      if (run.width <= width) append(run);
      else {
        for (const letter of Array.from(word)) {
          const piece = measure(letter,token.style);
          if (used + piece.width > width) flush();
          append(piece);
        }
      }
    }
  }
  flush(!output.length);
  return output;
}

export async function wordToPdf(bytes, {onProgress = () => {}} = {}) {
  const archive = openOfficeArchive(bytes);
  const {body,relationships,styles,numbering} = wordParts(archive);
  const sections = documentSections(body);
  const style = styleMap(styles);
  const readListPrefix = listReader(numbering);
  const pdf = await PDFDocument.create();
  const measurements = textMeasurements(await wordFonts(pdf));
  const {measure,raster,setCanvasFont} = measurements;
  const images = new Map();
  const total = sections.reduce((count,section) => count+section.blocks.length,0);
  let page, metrics, y, completed = 0;

  function addPage() {
    if (pdf.getPageCount() >= 500) throw Error('The Word document exceeds the 500-page conversion limit.');
    page = pdf.addPage([metrics.width,metrics.height]);
    y = metrics.height-metrics.top;
  }

  async function loadImage(token, width) {
    if (!images.has(token.path)) {
      const data = archive.read(token.path);
      let image;
      if (data?.[0] === 255 && data[1] === 216) image = await pdf.embedJpg(data);
      else if (data?.length >= 24 && data[0] === 137 && data[1] === 80 && data[2] === 78 && data[3] === 71) {
        const header = new DataView(data.buffer,data.byteOffset,data.byteLength);
        if (header.getUint32(16) * header.getUint32(20) > 24_000_000) throw Error('The Word document contains a PNG larger than 24 megapixels.');
        image = await pdf.embedPng(data);
      }
      images.set(token.path,image);
    }
    const image = images.get(token.path);
    if (!image) return null;
    const w = token.width > 0 ? token.width : image.width * .75;
    const h = token.height > 0 ? token.height : image.height * .75;
    const factor = Math.min(1,width / w,(metrics.contentHeight - 12) / h);
    return {kind:'image',image,width:w * factor,height:h * factor};
  }

  async function linesFor(node, width) {
    const paragraph = readParagraph(node,style,relationships,readListPrefix);
    const available = Math.max(12,width-paragraph.left-paragraph.right);
    const lines = [];
    for (const item of wrappedLines(paragraph,available,measure)) {
      const line = item.kind === 'image' ? await loadImage(item,available) : item;
      if (line) lines.push(line);
    }
    return {...paragraph,available,lines};
  }

  async function paintLine(line, x, top, width, align) {
    const offset = align === 'center' ? (width-line.width)/2 : (align === 'right' || align === 'end') ? width-line.width : 0;
    x += Math.max(0,offset);
    if (line.kind === 'image') {
      page.drawImage(line.image,{x,y:top-line.height,width:line.width,height:line.height});
      return;
    }
    for (const run of line.runs) {
      const {size,color,italic,underline} = run.style;
      const ink = pdfColor(color);
      const baseline = top - (line.height-size)/2 - size*.85;
      if (run.raster) {
        const imageWidth = Math.max(1,Math.ceil(run.width+size*.3));
        const imageHeight = Math.ceil(size*1.5);
        raster.width=imageWidth*2; raster.height=imageHeight*2;
        const ctx = raster.getContext('2d');
        ctx.scale(2,2);
        setCanvasFont(ctx,run.style);
        ctx.textAlign='left';ctx.fillStyle='#'+color;
        ctx.fillText(run.text,0,size);
        const blob = await new Promise(resolve => raster.toBlob(resolve,'image/png'));
        if (blob) page.drawImage(await pdf.embedPng(await blob.arrayBuffer()),{x,y:baseline+size-imageHeight,width:imageWidth,height:imageHeight});
      } else page.drawText(run.text,{x,y:baseline,size,font:run.font,color:ink,ySkew:degrees(italic ? 12 : 0)});
      if (underline && run.width > 0) page.drawLine({start:{x,y:baseline-1},end:{x:x+run.width,y:baseline-1},thickness:.5,color:ink});
      x += run.width;
    }
  }

  async function paragraph(node) {
    const layout = await linesFor(node,metrics.contentWidth);
    if (layout.pageBreak && y < metrics.height-metrics.top) addPage();
    y -= layout.before;
    for (const line of layout.lines) {
      if (line.kind === 'page') { addPage(); continue; }
      if (y-line.height < metrics.bottom) addPage();
      await paintLine(line,metrics.left+layout.left,y,layout.available,layout.align);
      y -= line.height;
    }
    y -= layout.after;
  }

  async function table(node) {
    const rows = children(node,'tr');
    const grid = children(child(node,'tblGrid'),'gridCol').map(column => Math.max(1,twips(attr(column,'w'),1)));
    const span = cell => clamp(Number(val(child(cell,'tcPr'),'gridSpan')) || 1,1,50);
    const padding = 4;
    for (const row of rows) {
      const cells = children(row,'tc');
      const columns = cells.reduce((count,cell) => count+span(cell),0);
      const weights = grid.length >= columns ? grid : Array(columns).fill(1);
      const totalWeight = weights.reduce((sum,weight) => sum+weight,0);
      let column = 0;
      let x = metrics.left;
      const cellLayouts = [];
      for (const cell of cells) {
        const width = weights.slice(column,column+span(cell)).reduce((sum,weight) => sum+weight,0) / totalWeight * metrics.contentWidth;
        column += span(cell);
        const lines = [];
        for (const block of children(cell,'p')) {
          const layout = await linesFor(block,Math.max(12,width-2*padding));
          for (const line of layout.lines) if (line.kind !== 'page') lines.push({line,layout});
        }
        const fill = hex(attr(child(child(cell,'tcPr'),'shd'),'fill'),null);
        cellLayouts.push({x,width,lines,fill});
        x += width;
      }
      const lineCount = Math.max(1,...cellLayouts.map(cell => cell.lines.length));
      const heights = Array.from({length:lineCount},(_,index) => Math.max(12,...cellLayouts.map(cell => cell.lines[index]?.line.height || 0)));
      const rowHeight = heights.reduce((sum,height) => sum+height,2*padding);
      if (rowHeight <= metrics.contentHeight && y-rowHeight < metrics.bottom) addPage();
      let index = 0;
      while (index < lineCount) {
        if (y-heights[index]-2*padding < metrics.bottom) addPage();
        let height = 2*padding;
        let end = index;
        do { height += heights[end++]; } while (end < lineCount && y-height-heights[end] >= metrics.bottom);
        for (const cell of cellLayouts) {
          page.drawRectangle({x:cell.x,y:y-height,width:cell.width,height,borderColor:rgb(.77,.8,.84),borderWidth:.5,...(cell.fill && {color:pdfColor(cell.fill)})});
          let top = y-padding;
          for (let i=index;i<end;i++) {
            const item = cell.lines[i];
            if (item) await paintLine(item.line,cell.x+padding+item.layout.left,top,item.layout.available,item.layout.align);
            top -= heights[i];
          }
        }
        y -= height; index = end;
      }
    }
    y -= 6;
  }

  pdf.setCreator('SidePDF');
  for (const section of sections) {
    metrics = section.metrics;
    addPage();
    for (const block of section.blocks) {
      await (block.localName === 'p' ? paragraph(block) : table(block));
      onProgress(++completed,total);
    }
  }
  return pdf.save();
}
