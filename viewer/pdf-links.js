import {followVideoLink} from './video-navigation.js';
// PDF link annotations use PDF coordinates, independently of added note margins.
export function safePdfLinkUrl(value) {
  if(typeof value!=='string')return null;
  try{const url=new URL(value);return ['http:','https:','mailto:','tel:'].includes(url.protocol)?url.href:null;}catch{return null;}
}

export function pdfLinkBounds(rect,viewport) {
  if(!rect || rect.length!==4 || !Array.from(rect).every(Number.isFinite))return null;
  const corners=[[rect[0],rect[1]],[rect[2],rect[1]],[rect[0],rect[3]],[rect[2],rect[3]]].map(([x,y])=>viewport.convertToViewportPoint(x,y));
  const xs=corners.map(p=>p[0]),ys=corners.map(p=>p[1]);
  const left=Math.min(...xs),top=Math.min(...ys);
  const width=Math.max(...xs)-left,height=Math.max(...ys)-top;
  return [left,top,width,height].every(Number.isFinite) && width>0 && height>0 ? {left,top,width,height} : null;
}

export async function pdfLinkDestination(pdf,destination,pages) {
  let dest=destination;
  if(typeof dest==='string')dest=await pdf.getDestination(dest);
  if(!Array.isArray(dest) || !dest.length)return null;
  const ref=dest[0];
  const index=ref && typeof ref==='object' ? await pdf.getPageIndex(ref) : Number.isInteger(ref)?ref:null;
  if(index===null || index<0)return null;
  // Match source page identity, since inserted/removed pages change view numbers.
  const pv=pages.find(page=>page.page?.pageNumber===index+1);
  if(!pv)return null;
  const mode=dest[1]?.name;
  const top=mode==='XYZ'?dest[3]:mode==='FitH'||mode==='FitBH'?dest[2]:mode==='FitR'?dest[5]:null;
  const viewport=pv.pdfViewport||pv.viewport;
  const within=Number.isFinite(top) && viewport ? Math.max(0,viewport.convertToViewportPoint(0,top)[1]) : 0;
  return {page:pv.num,within};
}

export function clearPdfLinks(pv) {
  pv.linkRenderToken=(pv.linkRenderToken||0)+1;
  pv.linkLayer.replaceChildren();
}

export async function renderPdfLinks(pv,{isCurrent,navigate,action}) {
  clearPdfLinks(pv);
  const token=pv.linkRenderToken,viewport=pv.pdfViewport;
  try{
    const annotations=await pv.page.getAnnotations({intent:'display'});
    if(token!==pv.linkRenderToken || !isCurrent())return;
    for(const annotation of annotations){
      if(annotation.subtype!=='Link' || annotation.noView || annotation.annotationFlags & (2|32))continue;
      const bounds=pdfLinkBounds(annotation.rect,viewport);
      if(!bounds)continue;
      const url=safePdfLinkUrl(annotation.url),destination=annotation.dest;
      const named=['NextPage','PrevPage','FirstPage','LastPage'].includes(annotation.action)?annotation.action:null;
      if(!url && !destination && !named)continue;
      const link=document.createElement('a');link.className='pdf-link';
      Object.assign(link.style,{left:bounds.left+'px',top:bounds.top+'px',width:bounds.width+'px',height:bounds.height+'px'});
      if(url){link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.title=url;link.setAttribute('aria-label','Open '+url);link.addEventListener('click',event=>followVideoLink(event,url));}
      else{
        link.href='#';link.title=destination?'Go to linked page':named;link.setAttribute('aria-label',link.title);
        link.addEventListener('click',event=>{event.preventDefault();if(isCurrent()){if(destination)void navigate(destination);else action(named,pv);}});
      }
      // Avoid note creation or selection gestures when following a link.
      link.addEventListener('pointerdown',event=>event.stopPropagation());
      link.addEventListener('click',event=>event.stopPropagation());
      pv.linkLayer.append(link);
    }
  }catch{
    // A malformed link cannot prevent the page or its annotations from loading.
  }
}
