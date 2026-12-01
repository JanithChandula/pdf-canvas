import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CORNELL_PAGE_LAYOUT,LAYOUT_PRESETS,layoutLines,visualPointToPdf,validateLayout } from '../viewer/page-layouts.js';
import { PDFDocument,degrees } from '../libs/pdf-lib.esm.min.js';

test('margin guides stay outside source content; graph adds vertical guides',()=>{
 for(const preset of LAYOUT_PRESETS.filter(p=>p.type!=='screenshot')){
  const lines=layoutLines(preset,720,450,preset.mL,preset.mR);
  assert(lines.length>0);
  for(const [x1,y1,x2,y2] of lines){assert(y1>=0 && y2<=450);assert((x1<0 && x2<0)||(x1>720 && x2>720));}
  if(preset.type==='graph')assert(lines.some(([x1,,x2])=>x1===x2));
 }
});
test('screenshot layout rules occupy lower notes area only',()=>{
 const p=LAYOUT_PRESETS.find(p=>p.type==='screenshot');
 for(const [x1,y1,x2,y2] of layoutLines(p,720,450)){
  assert(x1>=24 && x2<=696);assert(y1>=450*.62 && y2<=386);
 }
});
test('layout validation rejects invalid spacing, colours and margin sizes',()=>{
 for(const fields of [{spacing:0},{color:'red'},{mL:-1},{type:'unknown'},{lineWidth:100}])assert.throws(()=>validateLayout({...LAYOUT_PRESETS[0],...fields}));
});
test('visual coordinates map correctly on rotated cropped pages',()=>{
 const b={x:10,y:20,width:180,height:260};
 assert.deepEqual(visualPointToPdf(0,0,b,0),[10,280]);
 assert.deepEqual(visualPointToPdf(0,0,b,90),[10,20]);
 assert.deepEqual(visualPointToPdf(0,0,b,180),[190,20]);
 assert.deepEqual(visualPointToPdf(0,0,b,270),[190,280]);
});
test('real export worker bakes guides into rotated PDFs within expanded crop boxes',async()=>{
 const input=await PDFDocument.create();
 for(const rot of [0,90,180,270]){const page=input.addPage([200,300]);page.setCropBox(10,20,180,260);page.setRotation(degrees(rot));}
 const oldSelf=globalThis.self;let output;
 globalThis.self={postMessage:r=>output=r};
 try{
  await import('../viewer/export-worker.js');
  const layout=LAYOUT_PRESETS[0];
  const pages=[0,1,2,3].map(pageIndex=>({pageIndex,layout,mL:layout.mL,mR:layout.mR,strokes:[],images:[],notes:[]}));
  await self.onmessage({data:{bytes:(await input.save()).buffer,pages}});
  assert.equal(output.ok,true,output.error);
  const saved=await PDFDocument.load(output.bytes);
  for(let i=0;i<4;i++){
   const page=saved.getPage(i),rot=i*90,cb=page.getCropBox();
   assert(Math.abs((rot%180?cb.height:cb.width)-(rot%180?260:180)*2.1)<.001);
   const lines=layoutLines(layout,rot%180?260:180,rot%180?180:260,layout.mL,layout.mR);
   for(const [x1,y1,x2,y2] of lines)for(const [x,y] of [visualPointToPdf(x1,y1,{x:10,y:20,width:180,height:260},rot),visualPointToPdf(x2,y2,{x:10,y:20,width:180,height:260},rot)]){
    assert(x>=cb.x-.001 && x<=cb.x+cb.width+.001);assert(y>=cb.y-.001 && y<=cb.y+cb.height+.001);
   }
   assert(page.node.Contents().size()>0);
  }
  const notebook=await PDFDocument.create();
  notebook.addPage([595,842]);
  await self.onmessage({data:{bytes:(await notebook.save()).buffer,pages:[{
   pageIndex:0,layout:CORNELL_PAGE_LAYOUT,mL:0,mR:0,strokes:[],images:[],notes:[],
  }]}});
  assert.equal(output.ok,true,output.error);
  const sheet=(await PDFDocument.load(output.bytes)).getPage(0);
  assert.deepEqual(sheet.getSize(),{width:595,height:842});
  assert(sheet.node.Contents().size()>0);
 }finally{globalThis.self=oldSelf;}
});

test('ruled click targets identify left/right/below lines and reject original document content',async()=>{
 const {ruledRegionAt}=await import('../viewer/page-layouts.js');
 const cornell=LAYOUT_PRESETS[0];
 const left=ruledRegionAt(cornell,720,450,.35,.75,-80,72);
 assert.equal(left.region,'left');assert.equal(left.line,2);assert.equal(left.y,72);
 assert.equal(left.spacing,20);assert(left.width>0);
 assert.equal(ruledRegionAt(cornell,720,450,.35,.75,400,72),null);
 const right=ruledRegionAt(cornell,720,450,.35,.75,800,92);
 assert.equal(right.region,'right');assert.equal(right.line,3);
 const screenshot=LAYOUT_PRESETS.find(p=>p.type==='screenshot');
 assert.equal(ruledRegionAt(screenshot,720,450,0,0,100,300).region,'below');
 assert.equal(ruledRegionAt(screenshot,720,450,0,0,100,100),null);
});

test('Cornell sheets keep guides on paper and distinguish cues, notes, and summary',async()=>{
 const {ruledRegionAt}=await import('../viewer/page-layouts.js');
 const layout=CORNELL_PAGE_LAYOUT;
 for(const [x1,y1,x2,y2] of layoutLines(layout,595,842)){
  assert(x1>=0 && x2<=595 && y1>=0 && y2<=842);
 }
 assert.equal(ruledRegionAt(layout,595,842,0,0,100,200).region,'cues');
 assert.equal(ruledRegionAt(layout,595,842,0,0,380,200).region,'notes');
 assert.equal(ruledRegionAt(layout,595,842,0,0,280,700).region,'summary');
 assert.equal(ruledRegionAt(layout,595,842,0,0,595*.30,200),null);
});
