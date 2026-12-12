import { escapeXml, makeOfficeArchive } from './office-archive.js';

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const PRESENTATION = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const OFFICE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CONTENT_TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types';
const NS = `xmlns:a="${DRAWING}" xmlns:p="${PRESENTATION}" xmlns:r="${OFFICE_REL}"`;
const COLOR_MAP = 'bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"';
const COLOR_OVERRIDE = '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>';
const ROOT_GROUP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const BLANK_SLIDE = `<p:cSld><p:spTree>${ROOT_GROUP}</p:spTree></p:cSld>`;
export const EMU_PER_POINT = 12700;
export const MAX_POWERPOINT_SLIDES = 300;

export const DEFAULT_THEME_COLORS = {
  dk1:'000000', lt1:'FFFFFF', dk2:'0E2841', lt2:'E8E8E8',
  accent1:'156082', accent2:'E97132', accent3:'196B24', accent4:'0F9ED5',
  accent5:'A02B93', accent6:'4EA72E', hlink:'467886', folHlink:'96607D',
};

function relationships(items) {
  return XML + `<Relationships xmlns="${PACKAGE_REL}">` + items.map(([id, type, target]) =>
    `<Relationship Id="${id}" Type="${type.includes('://') ? type : OFFICE_REL+'/'+type}" Target="${target}"/>`
  ).join('') + '</Relationships>';
}

function blankTheme() {
  const colors = Object.entries(DEFAULT_THEME_COLORS).map(([name, color]) => `<a:${name}><a:srgbClr val="${color}"/></a:${name}>`).join('');
  const font = name => `<a:latin typeface="${name}"/><a:ea typeface=""/><a:cs typeface=""/>`;
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const lines = [6350, 12700, 19050].map(w =>
    `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr">${fill}<a:prstDash val="solid"/></a:ln>`
  ).join('');
  return XML + `<a:theme xmlns:a="${DRAWING}" name="SidePDF"><a:themeElements>
    <a:clrScheme name="SidePDF">${colors}</a:clrScheme>
    <a:fontScheme name="SidePDF"><a:majorFont>${font('Aptos Display')}</a:majorFont><a:minorFont>${font('Aptos')}</a:minorFont></a:fontScheme>
    <a:fmtScheme name="SidePDF"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${lines}</a:lnStyleLst>
      <a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst>
      <a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme>
  </a:themeElements></a:theme>`;
}

function contentTypes(slideCount) {
  const parts = [
    ['ppt/presentation.xml','presentation.main'],
    ['ppt/presProps.xml','presProps'],
    ['ppt/slideMasters/slideMaster1.xml','slideMaster'],
    ['ppt/slideLayouts/slideLayout1.xml','slideLayout'],
    ...Array.from({length:slideCount}, (_, index) => [`ppt/slides/slide${index+1}.xml`,'slide']),
  ].map(([part, type]) => `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.${type}+xml"/>`);
  return XML + `<Types xmlns="${CONTENT_TYPES}">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    <Default Extension="jpeg" ContentType="image/jpeg"/>
    <Default Extension="png" ContentType="image/png"/>
    <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
    <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
    ${parts.join('')}</Types>`;
}

export function powerpointImageType(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  return null;
}

function slidePicture(index, image, size) {
  const ratio = Math.min(size.width / image.width, size.height / image.height);
  const width = Math.round(ratio * image.width);
  const height = Math.round(ratio * image.height);
  const x = Math.round((size.width - width) / 2);
  const y = Math.round((size.height - height) / 2);
  return XML + `<p:sld ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree>${ROOT_GROUP}<p:pic>
      <p:nvPicPr><p:cNvPr id="2" name="PDF page ${index}" descr="PDF page ${index}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>
      <p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
      <p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${width}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
    </p:pic></p:spTree></p:cSld>${COLOR_OVERRIDE}</p:sld>`;
}

export function buildPicturePowerPoint(images, title = 'Converted PDF') {
  if (!images.length || images.length > MAX_POWERPOINT_SLIDES) throw Error('Convert between 1 and 300 PDF pages at a time.');
  const first = images[0];
  // PresentationML slides share a single size. Keep the first page aspect
  // ratio whenever it fits PowerPoint's 1 to 56 inch limits.
  const scale = Math.min(
    4032 / Math.max(first.width, first.height),
    Math.max(1, 72 / Math.min(first.width, first.height)),
  );
  const pointsToSlideSize = points => Math.round(Math.max(72, Math.min(4032, points * scale)) * EMU_PER_POINT);
  const size = {width:pointsToSlideSize(first.width), height:pointsToSlideSize(first.height)};
  const slideIDs = images.map((_, index) => `<p:sldId id="${256+index}" r:id="rId${index+3}"/>`).join('');
  const slides = images.map((_, index) => [`rId${index+3}`, 'slide', `slides/slide${index+1}.xml`]);
  const parts = {
    '[Content_Types].xml': contentTypes(images.length),
    '_rels/.rels': relationships([
      ['rId1','officeDocument','ppt/presentation.xml'],
      ['rId2',PACKAGE_REL+'/metadata/core-properties','docProps/core.xml'],
    ]),
    'docProps/core.xml': XML + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(title)}</dc:title><dc:creator>SidePDF</dc:creator></cp:coreProperties>`,
    'ppt/presentation.xml': XML + `<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slideIDs}</p:sldIdLst><p:sldSz cx="${size.width}" cy="${size.height}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': relationships([
      ['rId1','slideMaster','slideMasters/slideMaster1.xml'],
      ['rId2','presProps','presProps.xml'], ...slides,
    ]),
    'ppt/presProps.xml': XML + `<p:presentationPr ${NS}/>`,
    'ppt/slideMasters/slideMaster1.xml': XML + `<p:sldMaster ${NS}>${BLANK_SLIDE}<p:clrMap ${COLOR_MAP}/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': relationships([
      ['rId1','slideLayout','../slideLayouts/slideLayout1.xml'], ['rId2','theme','../theme/theme1.xml'],
    ]),
    'ppt/slideLayouts/slideLayout1.xml': XML + `<p:sldLayout ${NS} type="blank" preserve="1">${BLANK_SLIDE}${COLOR_OVERRIDE}</p:sldLayout>`,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': relationships([['rId1','slideMaster','../slideMasters/slideMaster1.xml']]),
    'ppt/theme/theme1.xml': blankTheme(),
  };
  for (const [index, image] of images.entries()) {
    const number = index+1;
    const type = powerpointImageType(image.bytes);
    if (!type) throw Error(`Could not render PDF page ${number} as an image.`);
    parts[`ppt/slides/slide${number}.xml`] = slidePicture(number, image, size);
    parts[`ppt/slides/_rels/slide${number}.xml.rels`] = relationships([
      ['rId1','slideLayout','../slideLayouts/slideLayout1.xml'],
      ['rId2','image',`../media/page${number}.${type}`],
    ]);
    parts[`ppt/media/page${number}.${type}`] = image.bytes;
  }
  return makeOfficeArchive(parts);
}
