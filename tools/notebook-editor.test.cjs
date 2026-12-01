const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function element() {
 const listeners=new Map();
 return {children:[],value:'',files:[],isContentEditable:false,setAttribute(){},append(...nodes){this.children.push(...nodes);},after(node){this.children.push(node);},
  addEventListener(type,fn){listeners.set(type,fn);},async emit(type){await listeners.get(type)?.();}};
}

function editorHarness({doc={pages:{}},captures=[]}={}) {
 const id='c'.repeat(64),fingerprint='notebook-'+id;
 let record={id,title:'Imported course',imported:true,fingerprint,bytes:new Uint8Array([1]),pageSize:{w:720,h:450},captures,applied:[]};
 let poll;
 const drafts=new Map([[fingerprint,structuredClone(doc)]]),nodes=new Map(),openings=[],images=[];
 const document={activeElement:element(),createElement:element,getElementById(id){if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);}};
 const context=vm.createContext({URL,location:{href:'chrome-extension://test/viewer/viewer.html?videoNotebook='+id},document,console,
  window:{addEventListener(){}},navigator:{locks:{async request(_key,_options,fn){return fn({});}}},
  chrome:{runtime:{async sendMessage(){return {pro:true,features:{sharedNotebooks:true}};}}},
  requireProjectPro:async()=>true,
  videoNotebooks:{async get(){return structuredClone(record);},async change(_id,fn){record=fn(structuredClone(record));return structuredClone(record);}},
  setInterval(fn){poll=fn;return 1;},clearInterval(){},
 });
 vm.runInContext(fs.readFileSync('viewer/video-notes.js','utf8').replace(/^import .*;$/gm,'').replaceAll('export ',''),context);
 function session(){
  let sequence=0;
  const app={pages:[],doc:null,currentPageNum:1,
   async saveVideoImage(id,blob){images.push({fingerprint:this.fingerprint,id,blob});},
   pageData(key){return this.doc.pages[key] ||= {images:[],notes:[]};}};
  const api={app,async openPdf(bytes,name,incoming){
    openings.push({bytes,name,incoming});app.fingerprint=incoming?.fingerprint||'native-pdf';
    app.doc=structuredClone(drafts.get(app.fingerprint)||{pages:{}});app.doc.fingerprint=app.fingerprint;
    app.pages=[{key:'1',num:1,baseW:612,baseH:792},...(app.doc.inserts||[]).map((page,index)=>({key:'b'+page.id,num:index+2,baseW:page.w,baseH:page.h}))];
   },insertBlankPage(_gap,_record,size){
    const blank={id:'new'+(++sequence),after:1,w:size.w,h:size.h};(app.doc.inserts||=[]).push(blank);
    app.pages.push({key:'b'+blank.id,num:app.pages.length+1,baseW:size.w,baseH:size.h});return blank;
   },refresh(){},async save(){drafts.set(app.fingerprint,structuredClone(app.doc));},isBusy:()=>false,
   async appendPdf(){app.fingerprint='notebook-appended';return new Uint8Array([2]);},
  };
  return {app,api};
 }
 return {context,session,drafts,openings,images,nodes,get record(){return record;},async poll(){await poll();}};
}

test('imported notebook reopens its isolated editable draft and does not replay saved captures',async()=>{
 const capture={id:'saved',blob:new Blob(['image']),w:1600,h:900,time:12,url:'https://example.com/video'};
 const h=editorHarness({doc:{pages:{'1':{images:[{id:'video-saved'}],notes:[{text:'My imported note'}]}},videoCaptureIds:['saved']},captures:[capture]});
 const first=h.session();await h.context.startVideoNotebook(first.api);
 assert.equal(h.openings[0].incoming.fingerprint,h.record.fingerprint);
 assert.equal(first.app.doc.pages['1'].notes[0].text,'My imported note');assert.equal(h.images.length,0);
 first.app.doc.pages['1'].notes[0].text='My revised note';await first.api.save();
 const reopened=h.session();await h.context.startVideoNotebook(reopened.api);
 assert.equal(reopened.app.doc.pages['1'].notes[0].text,'My revised note');assert.equal(h.images.length,0);
});

test('new captures append a fresh page instead of covering an imported PDF with no overlays',async()=>{
 const h=editorHarness();const session=h.session();await h.context.startVideoNotebook(session.api);
 h.record.captures.push({id:'new',blob:new Blob(['frame']),w:1600,h:900,time:15,url:'https://example.com/video'});
 await h.poll();
 assert.equal(session.app.pages.length,2);
 assert.equal(session.app.doc.pages['1'].images.length,0);
 assert.equal(session.app.doc.pages.bnew1.images[0].id,'video-new');
 assert.equal(session.app.pages[1].baseW,720);assert.equal(session.app.pages[1].baseH,450);
 const reopened=h.session();await h.context.startVideoNotebook(reopened.api);assert.equal(h.images.length,1);
});

test('adding PDF pages remembers the reopened draft namespace and flattened checkpoints clear it',async()=>{
 const h=editorHarness({doc:{pages:{'1':{images:[],notes:[{text:'Keep me'}]}},videoCaptureIds:['one'],videoSources:{'1':{url:'https://example.com/video',time:12}}}});
 const session=h.session(),notebook=await h.context.startVideoNotebook(session.api);
 const strip=h.nodes.get('toolbar').children[0],input=strip.children.find(node=>node.type==='file');
 input.files=[{name:'Handout.pdf'}];await input.emit('change');
 assert.equal(h.record.fingerprint,'notebook-appended');assert.equal(h.record.bytes[0],2);
 await notebook.checkpoint(new Uint8Array([3]));
 assert.equal(h.record.fingerprint,undefined);assert.equal(h.record.bytes[0],3);
 assert.deepEqual([...h.record.applied],['one']);assert.equal(h.record.sources['1'].time,12);
});

test('appending PDF pages preserves an imported notebook namespace instead of reusing source PDF identity',async()=>{
 const {appendSourcePdf}=await import('../viewer/notebook-import.js');
 const {PDFDocument}=await import('../libs/pdf-lib.esm.min.js');
 const base=await PDFDocument.create();base.addPage([612,792]);
 const addition=await PDFDocument.create();addition.addPage([300,400]);
 const fingerprint='notebook-'+'d'.repeat(64);
 const app={fingerprint,originalBytes:await base.save(),fileName:'Course.pdf',doc:{pages:{'1':{notes:[{text:'My notes'}],images:[]}}}};
 const previousPrompt=globalThis.prompt;globalThis.prompt=()=> 'all';
 try {
  await appendSourcePdf({file:{name:'Handout.pdf',arrayBuffer:async()=> (await addition.save()).buffer},app,
   openPdf:async(bytes,name,incoming)=>{app.fingerprint=incoming.fingerprint||'native-source-pdf';},
   store:{},commit(){},refresh(){},save:async()=>{},
  });
  assert.equal(app.fingerprint,fingerprint);
  assert.equal(app.doc.fingerprint,fingerprint);assert.equal(app.doc.pages['1'].notes[0].text,'My notes');
 } finally {globalThis.prompt=previousPrompt;}
});

test('sample editor uses fresh memory namespaces without touching saved notebooks or capture locks',async()=>{
 const nodes=new Map(),openings=[],pitches=[];let pro=false,libraryOpens=0;
 const document={createElement:element,getElementById(id){if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);}};
 const context=vm.createContext({URL,crypto:require('node:crypto').webcrypto,location:{href:'chrome-extension://test/viewer/viewer.html?videoNotebook=sample'},document,
  SAMPLE_NOTEBOOK:{title:'Sample course'},async createSampleNotebook(){return {bytes:new Uint8Array([1]),doc:{pages:{'1':{notes:[{text:'Try editing'}]}}},images:new Map()};},
  videoNotebooks:new Proxy({}, {get(){throw Error('Sample touched saved notebooks');}}),
  navigator:{locks:{request(){throw Error('Sample acquired capture lock');}}},
  async requireProjectPro(feature){pitches.push(feature);return pro;},async openNotebookManager(){libraryOpens++;},
 });
 vm.runInContext(fs.readFileSync('viewer/video-notes.js','utf8').replace(/^import .*;$/gm,'').replaceAll('export ',''),context);
 const app={},api={app,async openPdf(bytes,name,incoming){openings.push(incoming);app.doc=incoming.doc;}};
 const sample=await context.startVideoNotebook(api);
 assert.equal(sample.sample,true);assert.equal(app.sampleNotebook,true);assert.match(openings[0].fingerprint,/^sample-/);
 assert.equal(pitches.length,0);assert.equal(nodes.get('btn-open').disabled,true);
 app.doc.pages['1'].notes[0].text='My experiment';
 await context.startVideoNotebook(api);
 assert.notEqual(openings[0].fingerprint,openings[1].fingerprint);assert.equal(app.doc.pages['1'].notes[0].text,'Try editing');
 const create=nodes.get('toolbar').children[0].children.find(node=>node.className==='sample-create');
 await create.onclick();assert.deepEqual(pitches,['Shared notebooks']);assert.equal(libraryOpens,0);
 pro=true;await create.onclick();assert.equal(libraryOpens,1);
});
