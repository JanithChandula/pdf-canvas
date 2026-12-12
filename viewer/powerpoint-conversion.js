import {
  PDFDocument, StandardFonts, rgb, clip, endPath, rectangle,
  pushGraphicsState, popGraphicsState, rotateDegrees, scale, translate,
} from '../libs/pdf-lib.esm.min.js';
import fontkit from '../libs/fontkit.esm.js';
import { openOfficeArchive, resolveOfficePath } from './office-archive.js';
import {
  buildPicturePowerPoint, DEFAULT_THEME_COLORS, EMU_PER_POINT,
  MAX_POWERPOINT_SLIDES, powerpointImageType,
} from './powerpoint-package.js';

const MAX_RENDER_BYTES = 95 * 1024 * 1024;
const SCHEME = {bg1:'lt1', tx1:'dk1', bg2:'lt2', tx2:'dk2'};
const PRESET_COLORS = {black:'000000', white:'FFFFFF', red:'FF0000', green:'008000', blue:'0000FF', yellow:'FFFF00', gray:'808080'};
const ROOT_TRANSFORM = {x:0, y:0, sx:1, sy:1};
const child = (element, name) => Array.from(element?.children ?? []).find(node => node.localName === name);
const children = (element, name) => Array.from(element?.children ?? []).filter(node => node.localName === name);
const attr = (element, name) => element?.getAttribute(name) ?? null;
const enabled = value => value === '1' || value === 'true';
const disabled = value => value === '0' || value === 'false';

function numeric(element, name, fallback = 0) {
  const raw = attr(element, name);
  if (raw === null) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && Math.abs(value) <= 2147483647 ? value : fallback;
}

function points(element, name, fallback = 0) {
  return numeric(element, name, fallback * EMU_PER_POINT) / EMU_PER_POINT;
}

function relationId(element, key = 'id') {
  return Array.from(element?.attributes ?? []).find(attribute =>
    attribute.localName === key && /\/relationships$/.test(attribute.namespaceURI ?? '')
  )?.value;
}

function relations(archive, part = '') {
  const lastSlash = part.lastIndexOf('/') + 1;
  const path = part.slice(0, lastSlash) + '_rels/' + part.slice(lastSlash) + '.rels';
  const result = new Map();
  for (const link of children(archive.xml(path)?.documentElement, 'Relationship')) {
    if (attr(link, 'TargetMode')?.toLowerCase() === 'external') continue;
    const target = resolveOfficePath(part, attr(link, 'Target'));
    if (target) result.set(attr(link, 'Id'), {target, type:attr(link, 'Type')?.split('/').at(-1)});
  }
  return result;
}

function related(map, type) {
  return Array.from(map.values()).find(relation => relation.type === type)?.target;
}

function colorChannels(hex) {
  return hex.match(/../g).map(value => parseInt(value, 16) / 255);
}

function color(node, theme) {
  for (const entry of node?.children ?? []) {
    let hex;
    if (entry.localName === 'srgbClr') hex = attr(entry, 'val');
    if (entry.localName === 'sysClr') hex = attr(entry, 'lastClr');
    if (entry.localName === 'prstClr') hex = PRESET_COLORS[attr(entry, 'val')];
    if (entry.localName === 'schemeClr') {
      const key = attr(entry, 'val');
      hex = theme.colors[theme.map[key] ?? key] ?? theme.colors[SCHEME[key]];
    }
    if (!/^[\da-f]{6}$/i.test(hex ?? '')) continue;
    let channels = colorChannels(hex);
    for (const adjustment of entry.children) {
      const amount = Math.max(0, Math.min(1, numeric(adjustment, 'val', 100000)/100000));
      if (adjustment.localName === 'tint') channels = channels.map(channel => channel + (1-channel)*amount);
      if (adjustment.localName === 'shade') channels = channels.map(channel => channel*amount);
    }
    return rgb(...channels);
  }
  return undefined;
}

function solid(properties, theme) {
  return color(child(properties, 'solidFill'), theme) ??
    color(child(child(child(properties, 'gradFill'), 'gsLst'), 'gs'), theme);
}

function themeFor(themePart, master, layout, slide) {
  const colors = {...DEFAULT_THEME_COLORS};
  for (const entry of child(child(themePart, 'themeElements'), 'clrScheme')?.children ?? []) {
    const value = child(entry, 'srgbClr')?.getAttribute('val') ?? child(entry, 'sysClr')?.getAttribute('lastClr');
    if (/^[a-f\d]{6}$/i.test(value ?? '')) colors[entry.localName] = value;
  }
  const map = {...SCHEME};
  for (const element of [child(master, 'clrMap'), child(child(layout, 'clrMapOvr'), 'overrideClrMapping'), child(child(slide, 'clrMapOvr'), 'overrideClrMapping')]) {
    for (const entry of element?.attributes ?? []) {
      if (Object.hasOwn(colors, entry.value)) map[entry.localName] = entry.value;
    }
  }
  return {colors, map};
}

function frame(transform, parent = ROOT_TRANSFORM) {
  const offset = child(transform, 'off');
  const extent = child(transform, 'ext');
  if (!offset || !extent) return null;
  const w = points(extent, 'cx') * parent.sx;
  const h = points(extent, 'cy') * parent.sy;
  if (w < 0 || h < 0 || Math.max(w,h) > 100000) return null;
  return {x:parent.x + points(offset, 'x')*parent.sx, y:parent.y + points(offset, 'y')*parent.sy, w, h};
}

async function withinTransform(page, box, transform, paint) {
  const rotation = numeric(transform, 'rot') / 60000;
  const flipH = enabled(attr(transform, 'flipH'));
  const flipV = enabled(attr(transform, 'flipV'));
  if (!rotation && !flipH && !flipV) return paint();
  const x = box.x + box.w/2;
  const y = page.getHeight() - box.y - box.h/2;
  page.pushOperators(pushGraphicsState(), translate(x,y), rotateDegrees(-rotation), scale(flipH?-1:1,flipV?-1:1), translate(-x,-y));
  try { return await paint(); }
  finally { page.pushOperators(popGraphicsState()); }
}

function strokeOptions(style, properties, theme) {
  const line = child(properties, 'ln');
  const ref = child(style, 'lnRef');
  const refVisible = ref && numeric(ref, 'idx') > 0;
  if (child(line, 'noFill') || (!line && !refVisible)) return {};
  const borderWidth = Math.max(0, points(line, 'w', .75));
  return {borderWidth, borderColor:solid(line,theme) ?? color(ref,theme) ?? rgb(0,0,0)};
}

function drawGeometry(page, shape, properties, box, theme) {
  const style = child(shape, 'style');
  const preset = attr(child(properties, 'prstGeom'), 'prst');
  const border = strokeOptions(style, properties, theme);
  const fillRef = child(style, 'fillRef');
  const fill = child(properties,'noFill') ? undefined :
    solid(properties,theme) ?? (numeric(fillRef,'idx') > 0 ? color(fillRef, theme) : undefined);
  if (!fill && !border.borderWidth) return;
  const y = page.getHeight() - box.y;
  const {x,w,h} = box;
  if (preset === 'line' || shape.localName === 'cxnSp') {
    if (border.borderWidth) page.drawLine({
      start:{x,y}, end:{x:x+w,y:y-h}, thickness:border.borderWidth, color:border.borderColor,
    });
    return;
  }
  if (w <= 0 || h <= 0) return;
  if (preset === 'ellipse') {
    page.drawEllipse({x:x+w/2, y:y-h/2, xScale:w/2, yScale:h/2, color:fill, ...border});
    return;
  }
  if (!preset || preset === 'rect') {
    if (preset || !child(properties,'custGeom')) page.drawRectangle({x,y:y-h,width:w,height:h,color:fill,...border});
    return;
  }
  const corners = {
    diamond:[[w/2,0],[w,h/2],[w/2,h],[0,h/2]],
    triangle:[[w/2,0],[w,h],[0,h]],
    rtTriangle:[[0,0],[w,h],[0,h]],
    parallelogram:[[w*.2,0],[w,0],[w*.8,h],[0,h]],
    chevron:[[0,0],[w*.75,0],[w,h/2],[w*.75,h],[0,h],[w*.25,h/2]],
  }[preset];
  if (corners) {
    const path = corners.map(([px,py],index) => `${index?'L':'M'}${px} ${py}`).join(' ') + ' Z';
    page.drawSvgPath(path,{x,y,color:fill,...border});
  } else if (preset === 'roundRect') {
    const r = Math.min(w,h)/6;
    const path = `M${r} 0 H${w-r} Q${w} 0 ${w} ${r} V${h-r} Q${w} ${h} ${w-r} ${h} H${r} Q0 ${h} 0 ${h-r} V${r} Q0 0 ${r} 0 Z`;
    page.drawSvgPath(path,{x,y,color:fill,...border});
  }
}

async function fontsFor(pdf) {
  const fallback = () => Promise.all([pdf.embedFont(StandardFonts.Helvetica), pdf.embedFont(StandardFonts.HelveticaBold)]);
  let fonts;
  try {
    pdf.registerFontkit(fontkit);
    fonts = await Promise.all(['Regular','Bold'].map(async weight => {
      const response = await fetch(new URL(`../libs/fonts/NotoSans-${weight}.ttf`, import.meta.url));
      return pdf.embedFont(await response.arrayBuffer(), {subset:true});
    }));
  } catch { fonts = await fallback(); }
  return fonts.map(font => ({font, glyphs:new Set(font.getCharacterSet())}));
}

function textStyle(sources, defaultSize, fonts, theme) {
  const bold = sources.map(node => attr(node,'b')).find(value => value !== null);
  const size = sources.find(node => numeric(node,'sz') > 0);
  return {
    ...fonts[enabled(bold)?1:0], size:Math.min(400, Math.max(1, numeric(size,'sz',defaultSize*100)/100)), bold:enabled(bold),
    color:sources.map(node => node?.localName==='fontRef'?color(node,theme):solid(node,theme)).find(Boolean) ??
      rgb(...colorChannels(theme.colors[theme.map.tx1] ?? '000000')),
  };
}

let measurement;
function canvasFont(style, size = style.size) {
  return `${style.bold?'bold ':''}${size}px sans-serif`;
}

function measureText(value, style) {
  let text = value.replaceAll('\t','    ');
  const supported = character => style.glyphs.has(character.codePointAt(0));
  if (!Array.from(text).every(supported)) {
    if (typeof OffscreenCanvas === 'function') {
      measurement ??= new OffscreenCanvas(1,1).getContext('2d');
      if (measurement) {
        measurement.font = canvasFont(style);
        return {text, width:measurement.measureText(text).width, raster:true};
      }
    }
    text = Array.from(text, character => supported(character)?character:'?').join('');
  }
  return {text, width:style.font.widthOfTextAtSize(text,style.size)};
}

function paragraphRows(paragraph, width, wrap, defaults, fonts, theme) {
  const pPr = child(paragraph,'pPr');
  const textProperties = [child(pPr,'defRPr'),child(defaults.localParagraph,'defRPr'),defaults.fontRef,child(defaults.paragraph,'defRPr')];
  const margin = points(pPr,'marL',points(defaults.paragraph,'marL'));
  const right = points(pPr,'marR',points(defaults.paragraph,'marR'));
  const indent = points(pPr,'indent',points(defaults.paragraph,'indent'));
  const paragraphWidth = Math.max(1,width-margin-right);
  const baseStyle = textStyle(textProperties,defaults.size,fonts,theme);
  const rows = [];
  let pieces = [], rowWidth = 0;
  const firstWidth = () => Math.max(1,paragraphWidth-(rows.length===0 ? indent : 0));
  function finishLine() {
    while (pieces.at(-1)?.text.trim()==='') rowWidth-=pieces.pop().width;
    const tail = pieces.at(-1);
    if (tail && !tail.raster && tail.text !== tail.text.trimEnd()) {
      rowWidth -= tail.width;
      tail.text = tail.text.trimEnd();
      tail.width = tail.font.widthOfTextAtSize(tail.text,tail.size);
      rowWidth += tail.width;
    }
    let maxSize = baseStyle.size;
    for (const piece of pieces) maxSize = Math.max(maxSize,piece.size);
    const alignment = attr(pPr,'algn') ?? attr(defaults.paragraph,'algn') ?? 'l';
    const lineSpacing = child(pPr,'lnSpc');
    const absolute = numeric(child(lineSpacing,'spcPts'),'val')/100;
    const multiplier = numeric(child(lineSpacing,'spcPct'),'val',100000)/100000;
    rows.push({
      pieces, size:maxSize, width:rowWidth, available:firstWidth(), left:margin+(rows.length===0?indent:0),
      alignment, height:absolute>0?absolute:maxSize*1.15*multiplier,
    });
    pieces=[];rowWidth=0;
  }
  function append(text, style) {
    const measured = measureText(text,style);
    if (wrap && rowWidth+measured.width > firstWidth() && pieces.length>0 && measured.text.trim()) finishLine();
    if (!pieces.length && !measured.text.trim()) return;
    const tail = pieces.at(-1);
    if (tail?.source === style && !tail.raster && !measured.raster) {
      tail.text += measured.text;
      tail.width += measured.width;
    } else {
      pieces.push({...style,...measured,source:style});
    }
    rowWidth += measured.width;
  }
  const bullet = child(pPr,'buChar') ??
    (!child(pPr,'buNone') ? child(defaults.paragraph,'buChar') : undefined);
  if (bullet) append((attr(bullet,'char') || '•')+' ',baseStyle);
  for (const run of paragraph.children) {
    if (run.localName === 'br') finishLine();
    if (run.localName !== 'r' && run.localName !== 'fld') continue;
    const text = child(run,'t')?.textContent;
    if (!text) continue;
    if (text.length > 100000) throw Error('The PowerPoint file contains a text block that is too large to convert.');
    const style = textStyle([child(run,'rPr'),...textProperties],defaults.size,fonts,theme);
    for (const part of text.match(/[^\s]+|\s+/g) ?? []) {
      if (part.includes('\n')) {
        for (let i=0, lines=part.split('\n'); i<lines.length; i++) {
          if (i>0) finishLine();
          if (lines[i]) append(lines[i],style);
        }
      } else append(part,style);
    }
  }
  finishLine();
  rows[0].before = numeric(child(child(pPr,'spcBef'),'spcPts'),'val')/100;
  rows.at(-1).after = numeric(child(child(pPr,'spcAft'),'spcPts'),'val')/100;
  return rows;
}

async function drawTextPiece(page, piece, x, y) {
  if (!piece.raster) {
    page.drawText(piece.text,{x,y,size:piece.size,font:piece.font,color:piece.color});
    return;
  }
  const resolution = 2;
  const width = Math.ceil((piece.width + 2) * resolution);
  const height = Math.ceil(piece.size * 1.65 * resolution);
  if (width > 8192 || height > 2048) return;
  const canvas = new OffscreenCanvas(width,height);
  const context = canvas.getContext('2d');
  context.font = canvasFont(piece, piece.size * resolution);
  const channels = [piece.color.red,piece.color.green,piece.color.blue].map(value => Math.round(value*255));
  context.fillStyle = `rgb(${channels.join(',')})`;
  const baseline = piece.size * resolution;
  context.fillText(piece.text,resolution,baseline);
  const blob = await canvas.convertToBlob({type:'image/png'});
  const image = await page.doc.embedPng(await blob.arrayBuffer());
  page.drawImage(image,{x:x-1,y:y-(height-baseline)/resolution,width:width/resolution,height:height/resolution});
}

async function drawTextBody(page, body, box, inherited, fonts, theme) {
  const properties = child(body,'bodyPr');
  const inheritedProperties = child(child(inherited.shape,'txBody'),'bodyPr');
  const left = points(properties,'lIns',points(inheritedProperties,'lIns',7.2));
  const right = points(properties,'rIns',points(inheritedProperties,'rIns',7.2));
  const top = points(properties,'tIns',points(inheritedProperties,'tIns',3.6));
  const bottom = points(properties,'bIns',points(inheritedProperties,'bIns',3.6));
  const width = box.w-left-right;
  const height = box.h-top-bottom;
  if (width <= 0 || height <= 0) return;
  const wrap = (attr(properties,'wrap') ?? attr(inheritedProperties,'wrap')) !== 'none';
  const rows = children(body,'p').flatMap(paragraph => {
    const level = Math.min(9,Math.max(1,numeric(child(paragraph,'pPr'),'lvl')+1));
    const tag = `lvl${level}pPr`;
    const defaults = {
      size:inherited.size, fontRef:inherited.fontRef, localParagraph:child(child(body,'lstStyle'),tag),
      paragraph:child(child(body,'lstStyle'),tag) ??
        child(child(child(inherited.shape,'txBody'),'lstStyle'),tag) ??
        child(inherited.style,tag),
    };
    return paragraphRows(paragraph,width,wrap,defaults,fonts,theme);
  });
  if (!rows.length) return;
  const contentHeight = rows.reduce((sum,row) => sum+row.height+(row.before??0)+(row.after??0),0);
  const anchor = attr(properties,'anchor') ?? attr(inheritedProperties,'anchor');
  const slack = Math.max(0,height-contentHeight);
  let topEdge = box.y+top+(anchor==='ctr'?slack/2:anchor==='b'?slack:0);
  for (const row of rows) {
    topEdge += row.before??0;
    const lineY = page.getHeight()-topEdge-row.size*.84;
    if (lineY < page.getHeight()-box.y-box.h) break;
    const available = Math.max(0,row.available-row.width);
    let x = box.x+left+row.left+(row.alignment==='ctr'?available/2:row.alignment==='r'?available:0);
    for (const piece of row.pieces) {
      if (piece.text.trim()) await drawTextPiece(page,piece,x,lineY);
      x+=piece.width;
    }
    topEdge+=row.height+(row.after??0);
  }
}

function placeholder(shape) {
  const metadata = child(shape,'nvSpPr') ?? child(shape,'nvPicPr') ?? child(shape,'nvGraphicFramePr');
  const node = child(child(metadata,'nvPr'),'ph');
  return node && {index:attr(node,'idx'),type:attr(node,'type') ?? 'obj'};
}

function findPlaceholder(tree, match) {
  if (!match) return undefined;
  const options = Array.from(tree?.children ?? []).filter(node => placeholder(node));
  return (match.index !== null && options.find(node => placeholder(node).index===match.index)) ||
    options.find(node => placeholder(node).type===match.type);
}

function inheritedShape(shape, context) {
  const match = placeholder(shape);
  const layout = findPlaceholder(context.layoutTree,match);
  const master = findPlaceholder(context.masterTree,layout?placeholder(layout):match);
  const title = ['title','ctrTitle'].includes(placeholder(layout)?.type ?? match?.type);
  const style = child(context.masterTextStyle,title?'titleStyle':match?'bodyStyle':'otherStyle');
  return {layout,master,title,style};
}

function imagePixels(bytes, type) {
  if (bytes.byteLength > 40*1024*1024) return 0;
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const allowed = (w,h) => w*h <= 24_000_000 ? w*h : 0;
  if (type === 'png') return bytes.length>=24 ? allowed(view.getUint32(16),view.getUint32(20)) : 0;
  let offset=2;
  while (offset+4<=bytes.length && bytes[offset]===0xff) {
    const marker=bytes[offset+1];
    if (marker===0xff){offset++;continue;}
    if (marker===0xd9 || marker===0xda) break;
    const length=view.getUint16(offset+2);
    if (length<2 || offset+length+2>bytes.length) break;
    if (marker>=0xc0 && marker<=0xcf && ![0xc4,0xc8,0xcc].includes(marker)) {
      return length>=7 ? allowed(view.getUint16(offset+7),view.getUint16(offset+5)) : 0;
    }
    offset+=length+2;
  }
  return 0;
}

async function getImage(context, file) {
  if (!context.imageCache.has(file)) {
    const bytes = context.archive.read(file);
    const type = bytes && powerpointImageType(bytes);
    let image = null;
    if (type) {
      const pixels = imagePixels(bytes,type);
      context.budget.imagePixels += pixels;
      if (!pixels || context.budget.imagePixels>100_000_000) {
        throw Error('The PowerPoint file contains images that are too large or damaged.');
      }
      try { image = type==='png'?await context.pdf.embedPng(bytes):await context.pdf.embedJpg(bytes); }
      catch { /* The remaining slide content is still usable. */ }
    }
    context.imageCache.set(file,image);
  }
  return context.imageCache.get(file);
}

async function preparePicture(fill, context) {
  const source = context.links.get(relationId(child(fill,'blip'),'embed'))?.target;
  return source ? getImage(context,source) : null;
}

function drawPicture(page, fill, image, box) {
  const source = child(fill,'srcRect');
  const fraction = name => Math.max(0,numeric(source,name)/100000);
  const left = fraction('l'), right = fraction('r'), top = fraction('t'), bottom = fraction('b');
  const horizontal = 1-left-right, vertical = 1-top-bottom;
  if (horizontal <= 0 || vertical <= 0 || box.w <= 0 || box.h <= 0) return;
  const y = page.getHeight()-box.y-box.h;
  if (!left && !right && !top && !bottom) {
    page.drawImage(image,{x:box.x,y,width:box.w,height:box.h});
    return;
  }
  const width = box.w/horizontal, height = box.h/vertical;
  page.pushOperators(pushGraphicsState(),rectangle(box.x,y,box.w,box.h),clip(),endPath());
  try { page.drawImage(image,{x:box.x-left*width,y:y-bottom*height,width,height}); }
  finally { page.pushOperators(popGraphicsState()); }
}

async function drawShapes(tree, context, parent = ROOT_TRANSFORM, depth = 0) {
  if (depth>16) return;
  const {page, theme, fonts} = context;
  for (const shape of tree?.children ?? []) {
    if (context.skipPlaceholders && placeholder(shape)) continue;
    if (shape.localName === 'grpSp') {
      const transform = child(child(shape,'grpSpPr'),'xfrm');
      const box = frame(transform,parent);
      const childOffset = child(transform,'chOff'), childExtent = child(transform,'chExt');
      const width = points(childExtent,'cx'), height = points(childExtent,'cy');
      if (box && width>0 && height>0) {
        const sx=box.w/width, sy=box.h/height;
        await withinTransform(page,box,transform,() => drawShapes(shape,context,{
          x:box.x-points(childOffset,'x')*sx, y:box.y-points(childOffset,'y')*sy, sx,sy,
        },depth+1));
      }
      continue;
    }
    if (!['sp','cxnSp','pic','graphicFrame'].includes(shape.localName)) continue;
    const inherited = inheritedShape(shape,context);
    const properties = child(shape,'spPr');
    const transform = child(properties,'xfrm') ?? child(shape,'xfrm') ??
      child(child(inherited.layout,'spPr'),'xfrm') ?? child(child(inherited.master,'spPr'),'xfrm');
    const box = frame(transform,parent);
    if (!box) continue;
    if (shape.localName === 'graphicFrame') {
      await withinTransform(page,box,transform,async () => {
        const table = child(child(child(shape,'graphic'),'graphicData'),'tbl');
        if (table) await drawTable(page,table,box,fonts,theme);
      });
      continue;
    }
    const fill = child(shape,'blipFill') ?? child(properties,'blipFill');
    const image = fill && await preparePicture(fill,context);
    await withinTransform(page,box,transform,async () => {
      if (image) drawPicture(page,fill,image,box);
      else if (shape.localName !== 'pic') drawGeometry(page,shape,properties,box,theme);
      const body = child(shape,'txBody');
      if (body) await drawTextBody(page,body,box,{
        shape:inherited.layout ?? inherited.master,
        size:inherited.title?32:18, style:inherited.style, fontRef:child(child(shape,'style'),'fontRef'),
      },fonts,theme);
    });
  }
}

async function drawTable(page, table, box, fonts, theme) {
  const columns = children(child(table,'tblGrid'),'gridCol').map(col => points(col,'w'));
  const rows = children(table,'tr');
  const width = columns.reduce((sum,value) => sum+value,0);
  const height = rows.reduce((sum,row) => sum+points(row,'h'),0);
  if (width<=0 || height<=0) return;
  const sx=box.w/width, sy=box.h/height;
  let y=box.y;
  for (const row of rows) {
    let column=0,x=box.x;
    const h=points(row,'h')*sy;
    for (const cell of children(row,'tc')) {
      const span=Math.max(1,numeric(cell,'gridSpan',1));
      const w=columns.slice(column,column+span).reduce((sum,value)=>sum+value,0)*sx;
      if (w>0 && h>0) {
        page.drawRectangle({x,y:page.getHeight()-y-h,width:w,height:h,
          color:solid(child(cell,'tcPr'),theme),borderColor:rgb(.7,.73,.77),borderWidth:.45});
        await drawTextBody(page,child(cell,'txBody'),{x,y,w,h},{size:14},fonts,theme);
      }
      x+=w;column+=span;
    }
    y+=h;
  }
}

function packagePart(archive, path, name) {
  const node = archive.xml(path)?.documentElement;
  if (node?.localName !== name) throw Error('The PowerPoint file is missing required presentation content.');
  return node;
}

function slideTemplate(archive, path) {
  const slide = packagePart(archive,path,'sld');
  const slideLinks = relations(archive,path);
  const layoutFile = related(slideLinks,'slideLayout');
  const layout = layoutFile && archive.xml(layoutFile)?.documentElement;
  const layoutLinks = layoutFile ? relations(archive,layoutFile) : new Map();
  const masterFile = related(layoutLinks,'slideMaster');
  const master = masterFile && archive.xml(masterFile)?.documentElement;
  const masterLinks = masterFile ? relations(archive,masterFile) : new Map();
  const themeFile = related(masterLinks,'theme');
  return {slide,slideLinks,layout,layoutLinks,master,masterLinks,
    theme:themeFor(themeFile && archive.xml(themeFile)?.documentElement,master,layout,slide)};
}

async function drawSlide(context, template) {
  const {page}=context;
  const {theme}=template;
  const slideData = child(template.slide,'cSld');
  const layoutData = child(template.layout,'cSld');
  const masterData = child(template.master,'cSld');
  const masterTree = child(masterData,'spTree');
  const layoutTree = child(layoutData,'spTree');
  const levels = [
    [slideData,template.slideLinks],
    [layoutData,template.layoutLinks],
    [masterData,template.masterLinks],
  ];
  for (const [data,links] of levels) {
    const background = child(data,'bg');
    if (!background) continue;
    const properties = child(background,'bgPr');
    const fill = child(properties,'blipFill');
    const image = fill && await preparePicture(fill,{...context,links});
    const box = {x:0,y:0,w:page.getWidth(),h:page.getHeight()};
    if (image) drawPicture(page,fill,image,box);
    else {
      const backgroundColor = solid(properties,theme) ?? color(child(background,'bgRef'),theme);
      if (backgroundColor) page.drawRectangle({x:0,y:0,width:box.w,height:box.h,color:backgroundColor});
    }
    break;
  }
  const paint = {...context,theme,masterTree,layoutTree,masterTextStyle:child(template.master,'txStyles')};
  if (!disabled(attr(template.slide,'showMasterSp'))) {
    if (!disabled(attr(template.layout,'showMasterSp'))) await drawShapes(masterTree,{...paint,links:template.masterLinks,skipPlaceholders:true});
    await drawShapes(layoutTree,{...paint,links:template.layoutLinks,skipPlaceholders:true});
  }
  await drawShapes(child(slideData,'spTree'),{...paint,links:template.slideLinks});
}

/** One PDF page per slide, with its appearance retained as a picture. */
export async function pdfToPowerPoint(pdf, {renderPage, title, onProgress=()=>{}} = {}) {
  if (typeof renderPage !== 'function') throw Error('PDF page rendering is unavailable.');
  const count = pdf.numPages;
  if (!Number.isInteger(count) || count < 1 || count > MAX_POWERPOINT_SLIDES) {
    throw Error('Convert between 1 and 300 PDF pages at a time.');
  }
  const images = [];
  let totalSize = 0;
  for (let number=1;number<=count;number++) {
    const page = await pdf.getPage(number);
    const picture = await renderPage(page);
    if (!(picture?.bytes instanceof Uint8Array) || ![picture.width,picture.height].every(value => Number.isFinite(value) && value>0)) {
      throw Error(`Could not render PDF page ${number}.`);
    }
    totalSize += picture.bytes.byteLength;
    if (totalSize>MAX_RENDER_BYTES) throw Error('The converted slides are too large. Split the PDF into smaller files first.');
    images.push(picture);
    onProgress(number,count);
  }
  return buildPicturePowerPoint(images,title);
}

/** Local .pptx import with slide text, common shapes and stored JPEG/PNG images. */
export async function powerPointToPdf(bytes, {title='Converted presentation', onProgress=()=>{}} = {}) {
  const archive = openOfficeArchive(bytes);
  const path = related(relations(archive),'officeDocument') ?? 'ppt/presentation.xml';
  const presentation = packagePart(archive,path,'presentation');
  const links = relations(archive,path);
  const slideIds = children(child(presentation,'sldIdLst'),'sldId');
  if (!slideIds.length || slideIds.length>MAX_POWERPOINT_SLIDES) throw Error('Convert between 1 and 300 PowerPoint slides at a time.');
  const dimensions = child(presentation,'sldSz');
  const size = [points(dimensions,'cx',720),points(dimensions,'cy',540)];
  if (!size.every(value => value>=1 && value<=4032)) throw Error('The PowerPoint file has an unsupported slide size.');
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setCreator('SidePDF');
  const fonts = await fontsFor(pdf);
  const imageCache = new Map();
  const budget = {imagePixels:0};
  for (const [index,id] of slideIds.entries()) {
    const slide = links.get(relationId(id));
    if (slide?.type !== 'slide') throw Error(`Could not find slide ${index+1} in the presentation.`);
    const page = pdf.addPage(size);
    await drawSlide({pdf,page,archive,fonts,imageCache,budget},slideTemplate(archive,slide.target));
    onProgress(index+1,slideIds.length);
  }
  return pdf.save({useObjectStreams:true});
}
