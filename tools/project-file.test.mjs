import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeProject, decodeProject } from '../viewer/project-file.js';
import { PDFDocument } from '../libs/pdf-lib.esm.min.js';

async function fixture() {
  const pdf = await PDFDocument.create(); pdf.addPage([720,450]);
  const bytes = await pdf.save();
  const image = new Blob([Uint8Array.from([137,80,78,71,13,10,26,10])],{type:'image/png'});
  const doc = { fingerprint:'original', fileHandle:{name:'private-handle'}, pages:{
    '1':{layout:{type:'lined',spacing:20,color:'#b5c5df',lineWidth:.5,mL:0,mR:1},mL:1,mR:2,strokes:[{points:[[4,5,.8]],size:3,color:'#000000'}],arrows:[{x1:2,y1:3,x2:4,y2:5}],boxes:[],highlights:[],
      images:[{id:'img-one',cx:100,cy:200,w:40,h:30}], notes:[{id:'note',ruled:{region:'right',line:0},lineStep:20,color:'#000000',text:'Hello bold',runs:[{t:'Hello ',b:false},{t:'bold',b:true}],x:5,y:20,w:80,size:12}]},
    btest:{images:[],notes:[]}}, inserts:[{id:'test',after:1,w:720,h:450}],bookmarks:[{key:'1',title:'Start'}] };
  return {pdf:bytes,doc,name:'Lecture.pdf',imageBlob:async()=>image};
}
test('portable project round-trips source PDF, images, margins, rich text, ink, blanks and bookmarks',async()=>{
  const input=await fixture();const file=await encodeProject(input);const restored=await decodeProject(file);
  assert.deepEqual(restored.pdf,input.pdf);
  assert.equal((await PDFDocument.load(restored.pdf)).getPageCount(),1);
  assert.deepEqual(restored.doc.pages,input.doc.pages);
  assert.deepEqual(restored.doc.inserts,input.doc.inserts);
  assert.deepEqual(restored.doc.bookmarks,input.doc.bookmarks);
  assert.equal(restored.doc.fileHandle,undefined);assert.equal(restored.doc.fingerprint,undefined);
  assert.equal(restored.doc.editableProject,true);
  assert.equal(restored.images.get('img-one').type,'image/png');
  assert.deepEqual(new Uint8Array(await restored.images.get('img-one').arrayBuffer()),new Uint8Array(await (await input.imageBlob()).arrayBuffer()));
  assert.equal(input.doc.editableProject,undefined); // snapshot never mutates working record
});
test('missing images fail saving rather than producing an incomplete project',async()=>{
  const input=await fixture();input.imageBlob=async()=>null;
  await assert.rejects(encodeProject(input),/Missing image/);
});
test('rejects truncated, unrelated and future-version project files',async()=>{
  const file=await encodeProject(await fixture());
  await assert.rejects(decodeProject(file.slice(0,file.size-1)),/Truncated/);
  await assert.rejects(decodeProject(new Blob(['not a project'])),/not a SidePDF/);
  const bytes=new Uint8Array(await file.arrayBuffer());
  const length=new DataView(bytes.buffer).getUint32(9);
  const header=new TextDecoder().decode(bytes.slice(13,13+length)).replace('"version":1','"version":9');
  bytes.set(new TextEncoder().encode(header),13);
  await assert.rejects(decodeProject(new Blob([bytes])),/Unsupported/);
});
test('rejects tampered asset ranges',async()=>{
  const file=await encodeProject(await fixture());const bytes=new Uint8Array(await file.arrayBuffer());
  const length=new DataView(bytes.buffer).getUint32(9);
  let header=new TextDecoder().decode(bytes.slice(13,13+length));
  header=header.replace(/"offset":(\d)/,'"offset":9');
  bytes.set(new TextEncoder().encode(header),13);
  await assert.rejects(decodeProject(new Blob([bytes])),/Invalid project image/);
});
test('repeated PDF exports preserve editable source and do not accumulate margins or text streams',async()=>{
  const { readFile } = await import('node:fs/promises');
  const originalFetch = globalThis.fetch, originalSelf = globalThis.self;
  let result;
  globalThis.fetch = async url => new Response(await readFile(url));
  globalThis.self = {postMessage:value=>{result=value;}};
  try {
    await import('../viewer/export-worker.js');
    const input=await fixture();
    // Use the same unflattened source and note snapshot for every export.
    const page={pageIndex:0,mL:1,mR:2,strokes:[],arrows:[],boxes:[],images:[],highlights:[],notes:input.doc.pages['1'].notes};
    const run=async()=>{
      await self.onmessage({data:{bytes:input.pdf.slice().buffer,pages:[page]}});
      assert.equal(result.ok,true,result.error);
      return PDFDocument.load(result.bytes);
    };
    const a=await run(),b=await run();
    assert.equal(a.getPage(0).getWidth(),2880);assert.equal(b.getPage(0).getWidth(),2880);
    const streams=doc=>{
      const contents=doc.getPage(0).node.Contents();
      return Array.from({length:contents.size()},(_,i)=>Buffer.from(doc.context.lookup(contents.get(i)).getContents()));
    };
    assert.deepEqual(streams(a),streams(b));
    assert.equal((await PDFDocument.load(input.pdf)).getPage(0).getWidth(),720);
    assert.equal(input.doc.pages['1'].notes[0].runs[1].b,true);
  } finally {globalThis.fetch=originalFetch;globalThis.self=originalSelf;}
});
