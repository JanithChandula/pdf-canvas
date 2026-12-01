import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageOrder,initialDocumentMode,removeSourcePages} from '../viewer/page-structure.js';
import {PDFDocument} from '../libs/pdf-lib.esm.min.js';
import {encodeProject,decodeProject} from '../viewer/project-file.js';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
test('removed source pages keep blanks anchored after them and stable annotation keys',()=>{
 const pages=[1,2,3].map(pageNumber=>({pageNumber}));
 const doc={removedPages:[2],inserts:[{id:'a',after:2},{id:'b',after:2},{id:'c',after:0}]};
 assert.deepEqual(pageOrder(pages,doc).map(s=>s.page?.pageNumber||s.blank.id),['c',1,'a','b',3]);
 assert.deepEqual(pageOrder(pages,{inserts:[]}).map(s=>s.page.pageNumber),[1,2,3]);
});
test('only disk PDFs default to View; projects, URLs and notebooks default to Edit',()=>{
 assert.equal(initialDocumentMode('disk'),'view');
 for(const source of ['url','project','notebook',undefined])assert.equal(initialDocumentMode(source),'edit');
});
test('real export worker deletes originals before inserting blanks and annotating final page indices',async()=>{
 const pdf=await PDFDocument.create();[100,200,300].forEach(w=>pdf.addPage([w,500]));
 let result;const prev=globalThis.self;globalThis.self={postMessage:r=>result=r};
 try{
  await import('../viewer/export-worker.js?page-delete-test');
  await self.onmessage({data:{bytes:(await pdf.save()).buffer,pages:[],removedPages:[2],blanks:[{index:1,w:400,h:500}]}});
  assert.equal(result.ok,true,result.error);
  const saved=await PDFDocument.load(result.bytes);assert.deepEqual(saved.getPages().map(p=>p.getWidth()),[100,400,300]);
 }finally{globalThis.self=prev;}
});
test('cannot delete the last page unless a replacement blank exists; validates page numbers',async()=>{
 const pdf=await PDFDocument.create();pdf.addPage();
 assert.throws(()=>removeSourcePages(pdf,[1]),/at least one/);
 assert.throws(()=>removeSourcePages(pdf,[2]),/Invalid/);
 removeSourcePages(pdf,[1],1);pdf.insertPage(0,[720,450]);assert.equal(pdf.getPageCount(),1);
});
test('page deletion persists in portable projects without removing source bytes needed for Undo',async()=>{
 const pdf=await PDFDocument.create();pdf.addPage();pdf.addPage();const bytes=await pdf.save();
 const project=await encodeProject({pdf:bytes,doc:{pages:{},removedPages:[1],inserts:[]},name:'Example.pdf',imageBlob:()=>{}});
 const restored=await decodeProject(project);assert.deepEqual(restored.doc.removedPages,[1]);
 assert.equal((await PDFDocument.load(restored.pdf)).getPageCount(),2);
});
test('View mode resets drawing to pan; selecting toolbar tools activates Edit',async()=>{
 const source=await readFile(new URL('../viewer/viewer.js',import.meta.url),'utf8');
 const code=source.slice(source.indexOf('function setTool('),source.indexOf('/**\n * Report layout damage'));
 const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,{attrs:{},classList:{toggle(){}},setAttribute(k,v){this.attrs[k]=v;}});return nodes.get(id);};
 const ctx=vm.createContext({app:{pdf:{},mode:'edit',tool:'pen'},$:get,commitActiveNote(){},document:{querySelectorAll:()=>[],body:{className:'',classList:{add(){}}},fullscreenEnabled:true}});
 vm.runInContext(code,ctx);ctx.setMode('view');assert.equal(ctx.app.tool,'pan');assert.equal(ctx.app.mode,'view');assert.equal(get('mode-view').attrs['aria-pressed'],'true');
 ctx.setTool('pen');assert.equal(ctx.app.mode,'edit');assert.equal(ctx.app.tool,'pen');assert(ctx.document.body.className.includes('mode-edit'));
});
test('original page deletion requires confirmation, respects cancellation and cannot remove last page',async()=>{
 const source=await readFile(new URL('../viewer/viewer.js',import.meta.url),'utf8');
 const code=source.slice(source.indexOf('function deletePage('),source.indexOf('/** Remove an inserted blank page'));
 const pv={num:2,key:'2',page:{pageNumber:2}};let allowed=false,questions=0,alerts=0;
 const app={mode:'edit',pages:[{},pv],doc:{pages:{'2':{notes:['keep until confirmed']}}},undoStack:[],pushUndo(op){this.undoStack.push(op);}};
 const ctx=vm.createContext({app,confirm:()=>{questions++;return allowed;},alert:()=>alerts++,commitActiveNote(){},releaseImageUrls(){},liveImageIds(){},relayoutPreservingScroll(){},searchDocumentOpened(){},scheduleSave(){}});
 vm.runInContext(code,ctx);ctx.deletePage(pv);assert.equal(questions,1);assert(app.doc.pages['2']);
 allowed=true;ctx.deletePage(pv);assert.equal(app.doc.removedPages[0],2);assert.equal(app.doc.pages['2'],undefined);assert.equal(app.undoStack[0].type,'source-page-delete');
 app.pages=[pv];ctx.deletePage(pv);assert.equal(alerts,1);assert.equal(questions,2);
});
test('Undo restores a removed source page and its annotation record',async()=>{
 const source=await readFile(new URL('../viewer/viewer.js',import.meta.url),'utf8');
 const code=source.slice(source.indexOf('function undo()'),source.indexOf('// ------------------------------------------------------------- autosave'));
 const data={notes:[{text:'Keep this note'}]},app={pdf:{},doc:{pages:{},removedPages:[2]},undoStack:[{type:'source-page-delete',num:2,key:'2',data,at:1}]};
 let anchor;
 const ctx=vm.createContext({app,setMode(){},undoBookmarkOp:()=>false,relayoutPreservingScroll:i=>anchor=i,searchDocumentOpened(){},scheduleSave(){}});
 vm.runInContext(code,ctx);ctx.undo();assert.equal(app.doc.removedPages.length,0);assert.equal(app.doc.pages['2'],data);assert.equal(anchor,1);
});
test('actual local file opener passes View for a PDF but Edit for a portable project',async()=>{
 const source=await readFile(new URL('../viewer/viewer.js',import.meta.url),'utf8');
 const code=source.slice(source.indexOf('async function openLocalPdf('),source.indexOf('function wireToolbar()'));
 const calls=[],app={undoStack:[],doc:{}};
 const ctx=vm.createContext({app,URL,location:{href:'chrome-extension://test/viewer/viewer.html'},initialDocumentMode,startPdfLoading:()=>()=>{},openPdf:async(...args)=>calls.push(args),decodeProject:async()=>({pdf:new Uint8Array(5),name:'Example.pdf',doc:{},images:new Map()}),crypto:{randomUUID:()=> 'test'},layoutPages(){},updatePageIndicator(){},loadOutline(){},searchDocumentOpened(){},store:{async saveDoc(){}}});
 vm.runInContext(code,ctx);
 await ctx.openLocalPdf({name:'Example.pdf',async arrayBuffer(){return new ArrayBuffer(5);}});
 assert.equal(calls[0][2].mode,'view');
 await ctx.openLocalPdf({name:'Example.sidepdf'});assert.equal(calls[1][2].mode,undefined);
});
