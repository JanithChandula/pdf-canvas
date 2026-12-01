import {cssToPdf,pdfToCss,pdfLenToCss} from './coords.js';

const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const finite=value=>typeof value==='number' && Number.isFinite(value);

export function normalizeCrop(rect,minW=0,minH=0) {
 if(!rect || !['x','y','w','h'].every(key=>finite(rect[key])))throw Error('Invalid crop area.');
 const w=clamp(rect.w,Math.max(minW,Number.EPSILON),1),h=clamp(rect.h,Math.max(minH,Number.EPSILON),1);
 return {x:clamp(rect.x,0,1-w),y:clamp(rect.y,0,1-h),w,h};
}

export function resizeCrop(rect,edge,dx,dy,minW=0,minH=0) {
 if(!finite(dx) || !finite(dy))throw Error('Invalid crop movement.');
 const r=normalizeCrop(rect,minW,minH);
 if(edge==='move')return normalizeCrop({...r,x:r.x+dx,y:r.y+dy},minW,minH);
 if(!['n','ne','e','se','s','sw','w','nw'].includes(edge))throw Error('Invalid crop edge.');
 let left=r.x,right=r.x+r.w,top=r.y,bottom=r.y+r.h;
 if(edge.includes('w'))left=clamp(left+dx,0,right-Math.max(minW,Number.EPSILON));
 if(edge.includes('e'))right=clamp(right+dx,left+Math.max(minW,Number.EPSILON),1);
 if(edge.includes('n'))top=clamp(top+dy,0,bottom-Math.max(minH,Number.EPSILON));
 if(edge.includes('s'))bottom=clamp(bottom+dy,top+Math.max(minH,Number.EPSILON),1);
 return {x:left,y:top,w:right-left,h:bottom-top};
}

export function pixelCrop(rect,width,height) {
 if(!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width<1 || height<1)throw Error('Invalid image dimensions.');
 const r=normalizeCrop(rect,1/width,1/height);
 const x=clamp(Math.round(r.x*width),0,width-1),y=clamp(Math.round(r.y*height),0,height-1);
 const right=clamp(Math.round((r.x+r.w)*width),x+1,width),bottom=clamp(Math.round((r.y+r.h)*height),y+1,height);
 return {x,y,w:right-x,h:bottom-y};
}

// Images are upright in visual space even on rotated PDF pages. Map the crop
// centre through the page viewport rather than assuming a PDF axis direction.
export function croppedImagePlacement(viewport,image,crop,source) {
 const [x,y]=pdfToCss(viewport,image.cx,image.cy);
 const dx=(crop.x+crop.w/2)/source.width-.5,dy=(crop.y+crop.h/2)/source.height-.5;
 const [cx,cy]=cssToPdf(viewport,x+pdfLenToCss(viewport,image.w)*dx,y+pdfLenToCss(viewport,image.h)*dy);
 return {cx,cy,w:image.w*crop.w/source.width,h:image.h*crop.h/source.height};
}

export async function cropImageBlob(bitmap,crop) {
 const box=pixelCrop({x:crop.x/bitmap.width,y:crop.y/bitmap.height,w:crop.w/bitmap.width,h:crop.h/bitmap.height},bitmap.width,bitmap.height);
 const canvas=new OffscreenCanvas(box.w,box.h),ctx=canvas.getContext('2d');
 if(!ctx)throw Error('Could not prepare the cropped image.');
 ctx.drawImage(bitmap,box.x,box.y,box.w,box.h,0,0,box.w,box.h);
 return canvas.convertToBlob({type:'image/png'});
}
