import {PDFDocument,StandardFonts,rgb,PDFString} from '../libs/pdf-lib.esm.min.js';
import '../video/video-links.js';
export function slideFilename(title) {
  return (String(title||'Video slides').replace(/[/\\:*?"<>|\u0000-\u001f]/g,'-').trim().replace(/\.pdf$/i,'').slice(0,180)||'Video slides')+'.pdf';
}
export async function buildSlidesPdf(captures,title,onProgress=()=>{}) {
  if(!Array.isArray(captures) || !captures.length)throw Error('Select at least one slide.');
  if(captures.length>300)throw Error('Export at most 300 slides at once.');
  const pdf=await PDFDocument.create();pdf.setTitle(String(title||'Video slides'));pdf.setCreator('SidePDF');
  const font=await pdf.embedFont(StandardFonts.Helvetica);
  for(let i=0;i<captures.length;i++) {
    const capture=captures[i],bytes=new Uint8Array(await capture.blob.arrayBuffer());
    const image=capture.blob.type==='image/jpeg'?await pdf.embedJpg(bytes):await pdf.embedPng(bytes);
    const page=pdf.addPage([720,450]),scale=Math.min(672/image.width,350/image.height);
    const w=image.width*scale,h=image.height*scale;
    page.drawImage(image,{x:(720-w)/2,y:248-h/2,width:w,height:h});
    const label=globalThis.sidePDFVideoLinks.timestamp(capture.time);
    const prefix=`Slide ${i+1}  |  `,x=24+font.widthOfTextAtSize(prefix,10);
    page.drawText(prefix,{x:24,y:26,size:10,font,color:rgb(.28,.33,.41)});
    let target;try{target=globalThis.sidePDFVideoLinks.target(globalThis.sidePDFVideoLinks.sourceAt(capture.url,capture.time));}catch{}
    page.drawText(label,{x,y:26,size:10,font,color:target?rgb(.145,.388,.922):rgb(.28,.33,.41)});
    if(target){
      const width=font.widthOfTextAtSize(label,10);
      page.drawLine({start:{x,y:24.5},end:{x:x+width,y:24.5},thickness:.6,color:rgb(.145,.388,.922)});
      page.node.addAnnot(pdf.context.register(pdf.context.obj({Type:'Annot',Subtype:'Link',Rect:[x,23,x+width,35],Border:[0,0,0],A:{S:'URI',URI:PDFString.of(target.url)}})));
    }
    onProgress(i+1,captures.length);
  }
  return pdf.save();
}
