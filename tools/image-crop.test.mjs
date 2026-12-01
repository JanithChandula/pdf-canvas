import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {normalizeCrop,resizeCrop,pixelCrop,croppedImagePlacement,cropImageBlob} from '../viewer/image-crop.js';
import {encodeProject,decodeProject} from '../viewer/project-file.js';
import {PDFDocument,PDFName} from '../libs/pdf-lib.esm.min.js';

test('crop bounds become whole pixels and always retain at least one in-bounds pixel',()=>{
 assert.deepEqual(pixelCrop({x:.15,y:.25,w:.5,h:.5},200,100),{x:30,y:25,w:100,h:50});
 assert.deepEqual(pixelCrop({x:1,y:1,w:0,h:0},200,100),{x:199,y:99,w:1,h:1});
 assert.deepEqual(pixelCrop({x:-5,y:-2,w:2,h:3},200,100),{x:0,y:0,w:200,h:100});
 assert.throws(()=>normalizeCrop({x:NaN,y:0,w:1,h:1}),/Invalid crop/);
 assert.throws(()=>pixelCrop({x:0,y:0,w:1,h:1},0,20),/dimensions/);
});
test('resizing every crop edge stays inside the source and cannot flip the selection',()=>{
 const r={x:.2,y:.2,w:.6,h:.6};
 for(const edge of ['n','ne','e','se','s','sw','w','nw','move']){
  const cropped=resizeCrop(r,edge,5,-5,.1,.1);
  assert(cropped.x>=0 && cropped.y>=0 && cropped.x+cropped.w<=1+1e-12 && cropped.y+cropped.h<=1+1e-12,edge);
  assert(cropped.w>=.1-1e-12 && cropped.h>=.1-1e-12,edge);
 }
 const moved=resizeCrop(r,'move',10,-10,.1,.1);
 assert.equal(moved.x,.4);assert.equal(moved.y,0);assert.equal(moved.w,.6);
 const west=resizeCrop(r,'w',1,0,.1,.1);assert(Math.abs(west.w-.1)<1e-12);
 assert.throws(()=>resizeCrop(r,'bad',0,0),/edge/);
});
function viewport(rotation,scale=2){
 const [a,b,c,d]=({0:[1,0,0,-1],90:[0,1,1,0],180:[-1,0,0,1],270:[0,-1,-1,0]})[rotation].map(v=>v*scale);
 const e=31,f=47,det=a*d-b*c;
 return {scale,convertToViewportPoint:(x,y)=>[a*x+c*y+e,b*x+d*y+f],convertToPdfPoint:(x,y)=>[(d*(x-e)-c*(y-f))/det,(-b*(x-e)+a*(y-f))/det]};
}
test('cropping keeps the same visible pixels in place at every PDF rotation and zoom',()=>{
 const image={cx:150,cy:200,w:200,h:100};
 for(const rotation of [0,90,180,270])for(const scale of [.5,2,3]){
  const view=viewport(rotation,scale),before=view.convertToViewportPoint(image.cx,image.cy);
  const next=croppedImagePlacement(view,image,{x:0,y:0,w:100,h:60},{width:200,height:100});
  const after=view.convertToViewportPoint(next.cx,next.cy);
  assert(Math.abs(after[0]-(before[0]-50*scale))<1e-9);
  assert(Math.abs(after[1]-(before[1]-20*scale))<1e-9);
  assert.equal(next.w,100);assert.equal(next.h,60);
 }
});
test('raster cropping samples only the selected source pixels into a matching PNG canvas',async()=>{
 const previous=globalThis.OffscreenCanvas;let size,args,mime;
 globalThis.OffscreenCanvas=class{
  constructor(w,h){size=[w,h];}getContext(){return {drawImage(...values){args=values;}};}
  async convertToBlob(options){mime=options.type;return new Blob(['crop'],options);}
 };
 try{
  const bitmap={width:200,height:100};
  const blob=await cropImageBlob(bitmap,{x:30,y:20,w:120,h:50});
  assert.deepEqual(size,[120,50]);assert.equal(args[0],bitmap);assert.deepEqual(args.slice(1),[30,20,120,50,0,0,120,50]);
  assert.equal(mime,'image/png');assert.equal(blob.type,'image/png');
 }finally{globalThis.OffscreenCanvas=previous;}
});

const annotations=await readFile(new URL('../viewer/annotations.js',import.meta.url),'utf8');
const cropCode=annotations.slice(annotations.indexOf('async function cropPageImage('),annotations.indexOf('// ----------------------------------------------------------- text notes'));
function cropHarness(){
 const original={id:'original',cx:150,cy:200,w:200,h:100},pd={images:[original]},assets=new Map([['original',new Blob(['original'])]]),ops=[];
 let apply,draws=0,saves=0;
 const app={fingerprint:'test',doc:{pages:{bpage:pd}},pushUndo:op=>ops.push(op),scheduleSave:()=>saves++},pv={key:'bpage',viewport:viewport(0)};
 const context=vm.createContext({app,pv,original,store:{getImageBlob:async(_f,id)=>assets.get(id),saveImageBlob:async(_f,id,blob)=>assets.set(id,blob)},
  openImageCrop:async(_blob,callback)=>{apply=callback;},croppedImagePlacement,uid:()=> 'cropped',r2:n=>Math.round(n*100)/100,
  objectUrls:new Map(),URL,rebuildImages:()=>draws++,armInsertedImage(){},});
 vm.runInContext(cropCode,context);
 return {app,pv,pd,original,ops,assets,context,get apply(){return apply;},get saves(){return saves;},get draws(){return draws;},open:()=>context.cropPageImage(pv,app,original)};
}
test('opening or canceling Crop leaves the image untouched; applying preserves the original asset for Undo',async()=>{
 const h=cropHarness();await h.open();
 assert.equal(h.pd.images[0],h.original);assert.equal(h.assets.size,1);assert.equal(h.ops.length,0);assert.equal(h.saves,0);
 const cropped=new Blob(['cropped'],{type:'image/png'});
 await h.apply(cropped,{x:0,y:0,w:100,h:60},{width:200,height:100});
 assert.equal(h.assets.get('cropped'),cropped);assert.equal(await h.assets.get('original').text(),'original');
 assert.equal(h.pd.images[0].id,'cropped');assert.equal(h.pd.images[0].cx,100);assert.equal(h.pd.images[0].cy,220);
 assert.equal(h.pd.images[0].w,100);assert.equal(h.pd.images[0].h,60);assert.equal(h.ops[0].type,'image-crop');
 assert.equal(h.ops[0].key,'bpage');assert.deepEqual({...h.ops[0].image},h.original);assert.equal(h.draws,1);assert.equal(h.saves,1);
});
test('failed storage or a changed document cannot partially commit a crop',async()=>{
 const h=cropHarness();await h.open();h.context.store.saveImageBlob=async()=>{throw Error('Storage failed');};
 await assert.rejects(h.apply(new Blob(['crop']),{x:0,y:0,w:100,h:60},{width:200,height:100}),/Storage failed/);
 assert.equal(h.pd.images[0],h.original);assert.equal(h.ops.length,0);assert.equal(h.saves,0);
 h.app.fingerprint='different';
 await assert.rejects(h.apply(new Blob(['crop']),{x:0,y:0,w:100,h:60},{width:200,height:100}),/no longer available/);
});
test('Undo restores the original image and geometry on the stable page key',async()=>{
 const source=await readFile(new URL('../viewer/viewer.js',import.meta.url),'utf8');
 const original={id:'original',cx:150,cy:200,w:200,h:100},pd={images:[{id:'other'},{id:'cropped'}]};let saved=0;
 const app={pdf:{},pages:[],undoStack:[{type:'image-crop',key:'bpage',imageId:'cropped',image:original}],pageData:key=>{assert.equal(key,'bpage');return pd;}};
 const ctx=vm.createContext({app,setMode(){},undoBookmarkOp:()=>false,scheduleSave:()=>saved++});
 vm.runInContext(source.slice(source.indexOf('function undo()'),source.indexOf('// ------------------------------------------------------------- autosave')),ctx);
 ctx.undo();assert.equal(pd.images[0].id,'other');assert.equal(pd.images[1],original);assert.equal(saved,1);
});
test('cropped pixels and placement survive project reopening and real PDF export',async()=>{
 const imageBytes=await readFile(new URL('../icons/icon-16.png',import.meta.url)),blob=new Blob([imageBytes],{type:'image/png'});
 const pdf=await PDFDocument.create();pdf.addPage([200,200]);const bytes=await pdf.save();
 const image={id:'cropped',cx:50,cy:60,w:40,h:40},doc={pages:{'1':{images:[image],notes:[]}}};
 const encoded=await encodeProject({pdf:bytes,doc,name:'Cropped image.pdf',imageBlob:async id=>id==='cropped'?blob:null});
 const restored=await decodeProject(encoded);
 assert.deepEqual(restored.doc.pages['1'].images,[image]);assert.deepEqual(new Uint8Array(await restored.images.get('cropped').arrayBuffer()),new Uint8Array(imageBytes));
 const previous=globalThis.self;let result;
 try{
  globalThis.self={postMessage:r=>{if('ok' in r)result=r;}};
  await import('../viewer/export-worker.js?crop-export-test');
  await self.onmessage({data:{bytes:restored.pdf.slice().buffer,pages:[{pageIndex:0,mL:0,mR:0,strokes:[],arrows:[],boxes:[],highlights:[],notes:[],images:[{...image,mime:'image/png',bytes:imageBytes}]}]}});
  assert.equal(result.ok,true,result.error);
  const output=await PDFDocument.load(result.bytes),objects=output.getPage(0).node.Resources().lookup(PDFName.of('XObject'));
  const embedded=output.context.lookup(objects.values()[0]);
  assert.equal(embedded.dict.get(PDFName.of('Width')).asNumber(),16);assert.equal(embedded.dict.get(PDFName.of('Height')).asNumber(),16);
 }finally{globalThis.self=previous;}
});
