// Geometry is in visual PDF points (top-left origin). The viewer and export
// worker share this generator to keep printed guides aligned at every zoom.
export const LAYOUT_PRESETS = [
 {name:'Cornell notes',type:'cornell',spacing:20,color:'#b5c5df',lineWidth:.5,mL:.35,mR:.75},
 {name:'Lined margins',type:'lined',spacing:20,color:'#b5c5df',lineWidth:.5,mL:0,mR:1},
 {name:'Graph paper',type:'graph',spacing:16,color:'#c5d1e3',lineWidth:.4,mL:0,mR:1},
 {name:'Screenshot above notes',type:'screenshot',spacing:20,color:'#b5c5df',lineWidth:.5,mL:0,mR:0},
];
export const CORNELL_PAGE_LAYOUT = Object.freeze({...LAYOUT_PRESETS[0], placement:'page', mL:0, mR:0});

function cornellSheet(w, h) {
  return { inset: Math.min(w * .08, 24), top: h * .08, bottom: h * .94,
    split: w * .3, gap: Math.min(w * .035, 12), summary: h * .76 };
}

export function validateLayout(layout) {
 if(!layout || !['cornell','lined','graph','screenshot'].includes(layout.type) ||
 !Number.isFinite(layout.spacing) || layout.spacing<8 || layout.spacing>60 ||
 !Number.isFinite(layout.lineWidth) || layout.lineWidth<.2 || layout.lineWidth>2 ||
 !/^#[0-9a-f]{6}$/i.test(layout.color) || !Number.isFinite(layout.mL) || layout.mL<0 || layout.mL>3 ||
 (layout.placement!==undefined && (layout.type!=='cornell' || layout.placement!=='page')) ||
 !Number.isFinite(layout.mR) || layout.mR<0 || layout.mR>3) throw Error('Invalid page layout.');
 return layout;
}
export function layoutLines(layout,w,h,mL=0,mR=0) {
 if(!layout)return [];
 validateLayout(layout);
 const lines=[];
 const horizontal=(x1,x2,top,bottom,grid=false)=>{
  if(x2-x1<16 || bottom<=top)return;
  for(let y=top;y<=bottom;y+=layout.spacing)lines.push([x1,y,x2,y]);
  if(grid)for(let x=x1;x<=x2;x+=layout.spacing)lines.push([x,top,x,bottom]);
 };
 if(layout.placement==='page'){
  const {inset,top,bottom,split,gap,summary}=cornellSheet(w,h);
  lines.push([split,top,split,summary],[inset,summary,w-inset,summary]);
  horizontal(inset,split-gap,top+layout.spacing,summary-4);
  horizontal(split+gap,w-inset,top+layout.spacing,summary-4);
  horizontal(inset,w-inset,summary+layout.spacing,bottom);
 }
 else if(layout.type==='screenshot')horizontal(24,w-24,h*.62,h-64);
 else {
  horizontal(-w*mL+16,-16,32,h-32,layout.type==='graph');
  horizontal(w+16,w*(1+mR)-16,32,h-32,layout.type==='graph');
  if(layout.type==='cornell'){
   if(mL)lines.push([-12,24,-12,h-24]);
   if(mR)lines.push([w+12,24,w+12,h-24]);
  }
 }
 return lines;
}
export function visualPointToPdf(x,y,box,rotation) {
 const {x:bx,y:by,width:w,height:h}=box;
 switch(rotation){case 90:return [bx+y,by+x];case 180:return [bx+w-x,by+y];case 270:return [bx+w-y,by+h-x];default:return [bx+x,by+h-y];}
}
export function paintLayout(pv,pd,scale) {
 pv.container.querySelector('.page-layout-guides')?.remove();
 if(!pd?.layout)return;
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.classList.add('page-layout-guides'); svg.setAttribute('aria-hidden','true');
 const left=pv.baseW*(pd.mL || 0), width=pv.baseW*(1+(pd.mL || 0)+(pd.mR || 0));
 svg.setAttribute('viewBox',`0 0 ${width} ${pv.baseH}`);
 svg.style.width=width*scale+'px';svg.style.height=pv.baseH*scale+'px';
 const path=document.createElementNS(svg.namespaceURI,'path');
 path.setAttribute('d',layoutLines(pd.layout,pv.baseW,pv.baseH,pd.mL || 0,pd.mR || 0).map(([x1,y1,x2,y2])=>`M${x1+left} ${y1}L${x2+left} ${y2}`).join(''));
 path.setAttribute('stroke',pd.layout.color);path.setAttribute('stroke-width',pd.layout.lineWidth);path.setAttribute('fill','none');svg.append(path);
 pv.container.insertBefore(svg,pv.imageLayer);
}

// Return the writable horizontal run under a click, in visual PDF points.
export function ruledRegionAt(layout,w,h,mL,mR,x,y) {
 if(!layout)return null;
 const sheet=layout.placement==='page' ? cornellSheet(w,h) : null;
 const region=sheet ? (y>=sheet.summary?'summary':x<sheet.split?'cues':'notes') :
   layout.type==='screenshot'?'below':x<0?'left':x>w?'right':null;
 if(!region)return null;
 const lines=layoutLines(layout,w,h,mL,mR).filter(([x1,y1,x2,y2])=>{
  if(y1!==y2 || x1>=x2)return false;
  if(sheet){
   if(region==='summary')return y1>sheet.summary;
   return y1<sheet.summary && (region==='cues'?x2<sheet.split:x1>sheet.split);
  }
  return region==='left'?x2<0:region==='right'?x1>w:x1>=0 && x2<=w;
 });
 if(!lines.length)return null;
 const [left,top,right]=lines[0],bottom=lines[lines.length-1][1];
 if(x<left || x>right || y<top-layout.spacing || y>bottom+layout.spacing*.4)return null;
 const line=Math.max(0,Math.min(lines.length-1,Math.round((y-top)/layout.spacing)));
 return {region,x:left,y:top+line*layout.spacing,width:right-left,spacing:layout.spacing,line};
}
