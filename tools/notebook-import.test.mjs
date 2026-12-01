import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from '../libs/pdf-lib.esm.min.js';
import { appendSourcePdf, pageSelection, importNotebookProject } from '../viewer/notebook-import.js';
import { encodeProject } from '../viewer/project-file.js';

test('page selection validates bounds and deduplicates ranges',()=>{
 assert.deepEqual(pageSelection('1, 3-5, 4',6),[0,2,3,4]);
 assert.deepEqual(pageSelection('all',2),[0,1]);
 for(const value of ['0','2-1','1-9','hello'])assert.throws(()=>pageSelection(value,3));
});

async function projectFixture(overrides = {}) {
 const pdf=await PDFDocument.create();pdf.addPage([612,792]);
 const image=new Blob(['sample image'],{type:'image/png'});
 const doc={fingerprint:'old-fingerprint',fileHandle:{name:'private.sidepdf'},editableProject:true,
   pages:{'1':{images:[{id:'frame',cx:300,cy:200,w:320,h:180}],notes:[{text:'Keep my notes',x:20,y:20,w:300,size:12}],strokes:[{points:[[1,2,.5]],size:2}]},bnotes:{images:[],notes:[{text:'Study summary'}]}},
   inserts:[{id:'notes',after:1,w:612,h:792}],bookmarks:[{key:'bnotes',title:'Summary'}],
   videoCaptureIds:['already-added'],videoSources:{'1':{url:'https://example.com/video',time:42}},...overrides};
 const blob=await encodeProject({pdf:await pdf.save(),doc,name:'Original.pdf',imageBlob:async()=>image});
 return {file:new File([blob],'Course.sidepdf'),doc,image};
}

function importHarness() {
 const drafts=new Map(),entries=new Map(),assets=new Map(),writes=[];
 const options={access:async()=>({pro:true,features:{sharedNotebooks:true}}),
   store:{
     async saveImportedDocument(doc,images){writes.push('draft');drafts.set(doc.fingerprint,structuredClone(doc));for(const [id,blob] of images)assets.set(doc.fingerprint+'/'+id,blob);},
     async removeImportedDocument(fingerprint,ids){writes.push('rollback');drafts.delete(fingerprint);for(const id of ids)assets.delete(fingerprint+'/'+id);},
   },
   notebooks:{async change(id,update){writes.push('entry');const value=update(entries.get(id));entries.set(id,structuredClone(value));return value;}},
 };
 return {options,drafts,entries,assets,writes};
}

test('SidePDF library import preserves editable contents and isolates every imported copy',async()=>{
 const {file,doc,image}=await projectFixture();const h=importHarness();
 const first=await importNotebookProject(file,h.options),second=await importNotebookProject(file,h.options);
 assert.match(first.id,/^[a-f0-9]{64}$/);assert.notEqual(first.id,second.id);
 assert.equal(first.title,'Course');assert.equal(first.fingerprint,'notebook-'+first.id);
 assert.equal(h.entries.size,2);assert.equal(h.drafts.size,2);
 const saved=h.drafts.get(first.fingerprint);
 assert.deepEqual(saved.pages,doc.pages);assert.deepEqual(saved.inserts,doc.inserts);assert.deepEqual(saved.bookmarks,doc.bookmarks);
 assert.equal(saved.fileHandle,undefined);assert.equal(saved.editableProject,true);
 assert.deepEqual(first.applied,['already-added']);assert.deepEqual(first.sources,doc.videoSources);assert.deepEqual(first.captures,[]);
 assert.deepEqual(first.pageSize,{w:720,h:450});
 const source=await PDFDocument.load(first.bytes);assert.equal(source.getPageCount(),1);assert.deepEqual(source.getPage(0).getSize(),{width:612,height:792});
 assert.deepEqual(await h.assets.get(first.fingerprint+'/frame').arrayBuffer(),await image.arrayBuffer());
 assert.deepEqual(h.writes,['draft','entry','draft','entry']);
});

test('SidePDF import rejects corrupt data before writing a library entry or draft',async()=>{
 const h=importHarness();
 await assert.rejects(importNotebookProject(new File(['not a project'],'Broken.sidepdf'),h.options),/SidePDF/);
 const {file}=await projectFixture({removedPages:[2]});
 await assert.rejects(importNotebookProject(file,h.options),/pages do not match/);
 assert.deepEqual(h.writes,[]);
});

test('SidePDF import requires current Notebook library access before persisting',async()=>{
 const {file}=await projectFixture();const h=importHarness();
 for(const state of [{pro:false,features:{sharedNotebooks:true}},{pro:true,features:{sharedNotebooks:false}}]){
   h.options.access=async()=>state;
   await assert.rejects(importNotebookProject(file,h.options),/requires Notebook library/);
 }
 let accessChecks=0;h.options.access=async()=>({pro:++accessChecks===1,features:{sharedNotebooks:true}});
 await assert.rejects(importNotebookProject(file,h.options),/requires Notebook library/);
 assert.equal(accessChecks,2);assert.deepEqual(h.writes,[]);
});

test('failed library persistence removes only the unpublished imported draft and images',async()=>{
 const {file}=await projectFixture();const h=importHarness();
 const existing=await importNotebookProject(file,h.options);
 h.options.notebooks.change=async()=>{throw Error('Storage unavailable');};
 await assert.rejects(importNotebookProject(file,h.options),/Storage unavailable/);
 assert.equal(h.entries.size,1);assert.equal(h.drafts.size,1);assert.equal(h.assets.size,1);
 assert(h.drafts.has(existing.fingerprint));assert(h.assets.has(existing.fingerprint+'/frame'));
 assert.equal(h.writes.at(-1),'rollback');
});

test('sample notebook drafts and images stay in memory and are isolated by fingerprint',async()=>{
 const store=await import('../viewer/store.js');
 const fingerprint='sample-library-test';
 const doc={fingerprint,pages:{'1':{notes:[{text:'Try an edit'}]}}};
 const blob=new Blob(['image'],{type:'image/png'});
 await store.saveDoc(doc);await store.saveImageBlob(fingerprint,'keep',blob);await store.saveImageBlob(fingerprint,'remove',blob);
 await store.saveImageBlob('sample-another','remove',blob);
 doc.pages['1'].notes[0].text='not saved';
 assert.equal((await store.loadDoc(fingerprint)).pages['1'].notes[0].text,'Try an edit');
 const read=await store.loadDoc(fingerprint);read.pages['1'].notes[0].text='not saved either';
 assert.equal((await store.loadDoc(fingerprint)).pages['1'].notes[0].text,'Try an edit');
 await store.pruneImageBlobs(fingerprint,['keep']);
 assert.equal(await store.getImageBlob(fingerprint,'keep'),blob);
 assert.equal(await store.getImageBlob(fingerprint,'remove'),undefined);
 assert.equal(await store.getImageBlob('sample-another','remove'),blob);
 assert.equal(await store.loadDoc('sample-missing'),undefined);
});
test('PDF import preserves original page geometry, existing editable notes, image blobs and text content',async()=>{
 const source=await PDFDocument.create();source.addPage([720,450]);
 const imported=await PDFDocument.create();const font=await imported.embedFont(StandardFonts.Helvetica);
 imported.addPage([612,792]).drawText('Lecture handout',{font});
 imported.addPage([300,400]);
 const doc={pages:{'1':{mR:2,images:[{id:'screenshot'}],notes:[{text:'My notes'}]}},inserts:[{id:'notes',after:1,w:720,h:450}],videoCaptureIds:['one'],videoSources:{}};
 const app={originalBytes:await source.save(),fileName:'Course.pdf',fingerprint:'before',doc,fileHandle:{name:'Course.pdf'},projectHandle:{name:'Course.sidepdf'}};
 const blob=new Blob(['image'],{type:'image/png'});const writes=[];
 let persisted;
 const previousPrompt=globalThis.prompt;globalThis.prompt=()=> '1';
 try {
   const bytes=await appendSourcePdf({file:{name:'Handout.pdf',arrayBuffer:async()=> (await imported.save()).buffer},app,
    openPdf:async(bytes,inName,incoming)=>{for(const [id,blob] of incoming.images) writes.push(['after',id,blob]);app.originalBytes=new Uint8Array(bytes);app.fingerprint='after';app.doc={};app.fileHandle=null;app.projectHandle=null;},
    store:{getImageBlob:async()=>blob,saveImageBlob:async(...args)=>writes.push(args)},commit(){},refresh(){},save:async()=>persisted=structuredClone(app.doc)});
   const merged=await PDFDocument.load(bytes);
   assert.equal(merged.getPageCount(),2);assert.equal(merged.getPage(1).getWidth(),612);assert.equal(merged.getPage(1).getHeight(),792);
   assert(merged.getPage(1).node.Resources().get(merged.context.obj('Font')));
   assert.equal(app.doc.pages['1'].notes[0].text,'My notes');assert.equal(app.doc.pages['1'].mR,2);
   assert.equal(app.doc.inserts.length,1);assert.equal(app.doc.videoCaptureIds[0],'one');
   assert.equal(writes[0][0],'after');assert.equal(writes[0][1],'screenshot');
   assert.equal(app.fileHandle.name,'Course.pdf');assert.equal(app.projectHandle.name,'Course.sidepdf');
   assert.equal(persisted.sourcePages['2'].name,'Handout.pdf');
 } finally {globalThis.prompt=previousPrompt;}
});
