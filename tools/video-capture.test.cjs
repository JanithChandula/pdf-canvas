const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
function setup(active = true, pro = true) {
  const records = new Map(), windows = [], crops = [], focusChanges = [];
  let rejectNewVideoNotebook = false;
  let listener;
  const chrome = {
    runtime: { onMessage: { addListener: fn => listener = fn }, getURL: path => 'chrome-extension://test/' + path },
    tabs: { async query(q) { return q.active ? [{id: active ? 7 : 8}] : windows.map(w => ({url:w.url})); },
      async create(info) { windows.push(info); },
      async update(id, info) { focusChanges.push({id, ...info}); },
      async captureVisibleTab() { return 'data:image/png;base64,AA=='; } },
    windows: { async create(w) { windows.push(w); } },
  };
  const ctx = { sidePDFPro: { async state() { return {pro,enabled:true,features:{videoNotes:true,editableProjects:true,sharedNotebooks:true}}; } }, chrome, importScripts() {}, URL, TextEncoder, Uint8Array, crypto:require('node:crypto').webcrypto,
    btoa: value => Buffer.from(value, 'binary').toString('base64'),
    fetch: async () => ({blob:async () => new Blob(['image'])}),
    createImageBitmap: async () => ({width:1920,height:1080,close(){}}),
    OffscreenCanvas: class { constructor(w,h) {this.width=w;this.height=h;} getContext(){return {drawImage:(...args)=>crops.push(args.slice(1))};} async convertToBlob(){return new Blob(['cropped']);} },
    videoNotebooks: { async list() { return [...records.values()].filter(r=>/^[a-f0-9]{64}$/.test(r.id)).map(r=>({id:r.id,title:r.title})); }, async get(id) { return records.get(id); }, async change(id, fn, {freeCreation}={}) {
      const n=fn(records.get(id));
      if(rejectNewVideoNotebook && freeCreation && n.videoNotebook && !records.has(id))throw Object.assign(Error('Limit reached'),{code:'FREE_LIMIT'});
      records.set(id,n);return n;
    } },
  };
  vm.createContext(ctx);vm.runInContext(fs.readFileSync('video/video-links.js','utf8'),ctx);
  vm.runInContext(fs.readFileSync('video/background.js','utf8'),ctx);
  const sender = {tab:{id:7,windowId:2,title:'Lecture'},frameId:0,url:'https://www.youtube.com/watch?v=abc&list=one&t=12'};
  const message = {type:'video-capture',title:'Lecture',time:12,media:'blob:x',rect:{x:10,y:20,w:800,h:450},viewport:{w:960,h:540}};
  const send = (m=message,s=sender) => new Promise(resolve => listener(m,s,resolve));
  return {send,message,sender,records,windows,crops,focusChanges,reachLimit(){rejectNewVideoNotebook=true;}};
}
test('two captures reuse notebook and window, preserve title and crop video only',async()=>{
  const h=setup(); assert.equal((await h.send()).ok,true);
  const id=[...h.records.keys()][0];h.records.get(id).title='Renamed';
  const sender={...h.sender,url:'https://www.youtube.com/watch?v=abc&t=99&list=other'};
  assert.equal((await h.send({...h.message,time:99},sender)).ok,true);
  assert.equal(h.records.size,1);assert.equal(h.windows.length,1);
  const r=[...h.records.values()][0];assert.equal(r.title,'Renamed');assert.equal(r.captures.length,2);
  assert.equal(r.captures[1].time,99);assert.equal(r.url,'https://www.youtube.com/watch?v=abc');
  assert.deepEqual(h.crops[0],[22,42,1596,896,0,0,1596,896]);
});
test('different videos get separate notebooks',async()=>{
  const h=setup();await h.send(); await h.send(h.message,{...h.sender,url:'https://www.youtube.com/watch?v=def'});
  assert.equal(h.records.size,2);assert.equal(h.windows.length,2);
});
test('a stale channel sender URL uses the current player watch URL for capture identity and timestamp source',async()=>{
 const h=setup(),sender={...h.sender,url:'https://www.youtube.com/@JotLayer'};
 const reply=await h.send({...h.message,sourceUrl:'https://www.youtube.com/watch?v=actualVideo1&t=30s'},sender);
 assert.equal(reply.ok,true);const record=[...h.records.values()][0];
 assert.equal(record.url,'https://www.youtube.com/watch?v=actualVideo1');assert.equal(record.captures[0].url,record.url);
 const other=await h.send({...h.message,sourceUrl:'https://www.youtube.com/watch?v=otherVideo2'},sender);assert.equal(other.ok,true);assert.equal(h.records.size,2);
});
test('channel-only source URLs and cross-site video hints are rejected before saving a bad capture',async()=>{
 const h=setup();
 const reply=await h.send(h.message,{...h.sender,url:'https://www.youtube.com/@JotLayer'});
 assert.equal(reply.ok,false);assert.match(reply.error,/watch page/);assert.equal(h.records.size,0);
 assert.equal((await h.send({...h.message,sourceUrl:'https://attacker.test/video'})).ok,false);assert.equal(h.records.size,0);
});
test('inactive tab, clipped video and subframes cannot capture',async()=>{
  const inactive=setup(false);assert.equal((await inactive.send()).ok,false);
  const h=setup();assert.equal((await h.send({...h.message,rect:{x:-1,y:20,w:800,h:450}})).ok,false);
  assert.equal((await h.send(h.message,{...h.sender,frameId:1})).ok,false);
  assert.equal(h.records.size,0);
});
test('timestamp formatting and source navigation',()=>{
  const s=fs.readFileSync('viewer/video-notes.js','utf8').split('export async function startVideoNotebook')[0].replace(/^import .*;$/gm,'').replaceAll('export ','');
  const c=vm.createContext({URL});vm.runInContext(s,c);
  assert.equal(c.timestamp(3723.9),'1:02:03');assert.equal(c.timestamp(65),'1:05');
  assert.equal(c.sourceAt('https://www.youtube.com/watch?v=abc',65),'https://www.youtube.com/watch?v=abc&t=65s');
  assert.throws(()=>c.sourceAt('https://www.youtube.com/@JotLayer',30),/watch URL/);
});
test('old generated URL captions become compact timestamp links while edited notes remain untouched',()=>{
 const source=fs.readFileSync('viewer/video-notes.js','utf8').split('export async function startVideoNotebook')[0].replace(/^import .*;$/gm,'').replaceAll('export ','');
 const c=vm.createContext({URL});vm.runInContext(source,c);
 const url='https://youtube.com/watch?v=abc';
 const edited={id:'caption-edited',x:24,y:42,w:672,text:'My own explanation'};
 const doc={videoSources:{'1':{url,time:155}},pages:{'1':{notes:[{id:'caption-original',x:24,y:42,w:672,text:'2:35 - '+url+'&t=155s'},edited]}}};
 assert.equal(c.compactVideoCaptions(doc),true);assert.deepEqual(doc.pages['1'].notes,[edited]);
 assert.equal(doc.pages['1'].links[0].label,'2:35');assert.equal(doc.pages['1'].links[0].url,url+'&t=155s');assert.equal(c.compactVideoCaptions(doc),false);assert.equal(doc.pages['1'].links.length,1);
});
test('editor queues while typing, appends pages, and does not duplicate exported captures on reopen', async () => {
  const id='a'.repeat(64);
  let record={id,title:'Lecture',url:'https://example.com/lecture',bytes:new Uint8Array([1]),captures:[
    {id:'one',blob:new Blob(['one']),w:1600,h:900,time:12,url:'https://example.com/lecture'}]};
  let poll;
  function element() { return { append(){}, after(){}, addEventListener(){}, setAttribute(){}, remove(){}, value:'', isContentEditable:false }; }
  const nodes=new Map();
  const document={activeElement:element(),createElement:element,getElementById:id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);}};
  const notebooks={async get(){return structuredClone(record);},async change(_id,fn){record=fn(structuredClone(record));return structuredClone(record);}};
  const context=vm.createContext({URL,location:{href:'https://editor.test/?videoNotebook='+id},document,
    window:{addEventListener(){}},navigator:{locks:{async request(_key,_options,fn){return fn({});}}},
    videoNotebooks:notebooks,console,setInterval:fn=>{poll=fn;return 1;},clearInterval(){}});
  const source=fs.readFileSync('viewer/video-notes.js','utf8').replace(/^import .*;$/gm,'').replaceAll('export ','');
  vm.runInContext(source,context);
  function harness(){
    const images=[];
    const app={pages:[],doc:null,async saveVideoImage(id){images.push(id);},pageData(key){return this.doc.pages[key] ||= {mR:0,images:[],notes:[]};}};
    let seq=0,saved;
    const api={app,async openPdf(){app.doc={pages:{}};app.pages=[{key:'1',num:1,baseW:2160,baseH:450}];},
      insertBlankPage(_gap,_record,size){const blank={id:'new'+(++seq),w:size.w,h:size.h};app.pages.push({key:'b'+blank.id,num:app.pages.length+1,baseW:size.w,baseH:size.h});return blank;},
      refresh(){},async save(){saved=structuredClone(app.doc);},isBusy:()=>false};
    return {app,api,images,getSaved:()=>saved};
  }
  const h=harness(); const notebook=await context.startVideoNotebook(h.api);
  assert.deepEqual(h.images,['video-one']);assert.equal(h.app.doc.pages['1'].mR,0);
  assert.equal(h.app.doc.pages['1'].notes.length,0);assert.equal(h.app.doc.pages['1'].links[0].label,'0:12');assert.equal(h.app.doc.pages['1'].links[0].url,'https://example.com/lecture#t=12');
  record.captures.push({...record.captures[0],id:'two',time:20});
  document.activeElement.isContentEditable=true;await poll();assert.equal(h.images.length,1);
  document.activeElement.isContentEditable=false;await poll();assert.equal(h.images.length,2);assert.equal(h.app.pages.length,2);
  assert.equal(h.app.pages[0].baseW,2160); // previous page was expanded and saved
  assert.equal(h.app.pages[1].baseW,720);
  assert.equal(h.app.pages[1].baseH,450);
  assert.equal(record.pageSize.w,720);
  await poll();assert.equal(h.images.length,2);
  await notebook.checkpoint(new Uint8Array([2]));assert.deepEqual([...record.applied],['one','two']);
  const reopened=harness();await context.startVideoNotebook(reopened.api);
  assert.equal(reopened.images.length,0);
  record.captures.push({...record.captures[0],id:'old-channel-capture',url:'https://www.youtube.com/@JotLayer'});
  await poll();await poll();assert.equal(reopened.images.length,1);
  const page=Object.values(reopened.app.doc.pages).find(p=>p.images.some(im=>im.id==='video-old-channel-capture'));
  assert.equal(page.links?.length||0,0);assert.equal(page.notes[0].text,'0:12');
});
test('video introduction is claimed once across websites and rejects background tabs', async () => {
  const h = setup();
  assert.equal((await h.send({type:'video-intro-claim'})).show, true);
  assert.equal((await h.send({type:'video-intro-claim'}, {...h.sender,url:'https://other.example/video'})).show, false);
  assert.equal(h.records.get('video-intro-v1').seen,true);
  const hidden = setup(false);
  assert.equal((await hidden.send({type:'video-intro-claim'})).show,false);
  assert.equal(hidden.records.size,0);
});
test('decoded frames bypass webpage crop so player borders cannot be included', async () => {
  const h=setup();
  assert.equal((await h.send({...h.message,frame:'data:image/png;base64,AA=='})).ok,true);
  assert.deepEqual(h.crops[0],[0,0,1920,1080,0,0,1920,1080]);
});

test('clipboard fallback returns a PNG and defers opening the first notebook until copying finishes', async () => {
  const h=setup();
  const reply=await h.send({...h.message,copyToClipboard:true});
  assert.equal(reply.ok,true);
  assert.match(reply.frame,/^data:image\/png;base64,/);
  assert.equal(reply.openViewer,true);
  assert.equal(h.windows.length,0);
  assert.equal([...h.records.values()][0].captures.length,1);
});

test('copy-frame captures a PNG only and does not create a notebook', async () => {
  const h=setup();
  const reply=await h.send({...h.message,type:'video-copy-frame'});
  assert.equal(reply.ok,true);
  assert.match(reply.frame,/^data:image\/png;base64,/);
  assert.equal(h.records.size,0);
  assert.equal(h.windows.length,0);
});

test('missing notebook opens a focused tab; existing notebook adds quietly; closed notebook reopens', async () => {
  const h=setup();
  const first = await h.send();
  assert.equal(h.windows.length,1);
  assert.equal(h.windows[0].active,true);
  assert.equal(h.windows[0].windowId,2);
  assert.equal((await h.send()).ok,true);
  assert.equal(h.windows.length,1);
  assert.equal(h.focusChanges.length,0);
  h.windows.length=0;
  assert.equal((await h.send()).ok,true);
  assert.equal(h.windows.length,1);
  assert.equal(h.windows[0].active,true);
  assert.equal([...h.records.values()][0].captures.length,3);
  assert.equal(h.focusChanges.length,0);
});
test('shared destination combines different videos and automatic mode separates them again', async()=>{
 const h=setup();
 const created=await h.send({type:'notebook-create',title:'Java course'});
 assert.equal(created.ok,true);assert.equal(created.items.length,1);
 const shared=created.selected;
 await h.send();await h.send(h.message,{...h.sender,url:'https://www.youtube.com/watch?v=second'});
 assert.equal(h.records.get(shared).captures.length,2);
 assert.equal(h.records.get(shared).title,'Java course');
 assert.equal(h.records.get(shared).captures[0].url,'https://www.youtube.com/watch?v=abc');
 assert.equal(h.records.get(shared).captures[1].url,'https://www.youtube.com/watch?v=second');
 assert.equal(h.windows.length,1);
 assert.equal((await h.send({type:'notebook-select',id:''})).ok,true);
 await h.send();assert.equal(h.windows.length,2);
});
test('invalid destination leaves selection unchanged',async()=>{
 const h=setup();await h.send({type:'notebook-create',title:'Course'});
 const id=h.records.get('capture-destination').notebookId;
 assert.equal((await h.send({type:'notebook-select',id:'b'.repeat(64)})).ok,false);
 assert.equal(h.records.get('capture-destination').notebookId,id);
});
test('new videos require their own choice and remember destinations independently',async()=>{
 const h=setup();
 const firstList=await h.send({type:'notebook-list',forVideo:true});
 assert.equal(firstList.needsChoice,true);
 assert.equal((await h.send({...h.message,requireChoice:true})).ok,false);
 const created=await h.send({type:'notebook-create',title:'Java',forVideo:true});
 const java=created.selected;assert.equal(created.needsChoice,false);
 assert.equal((await h.send({...h.message,requireChoice:true})).notebookId,java);
 const second={...h.sender,url:'https://www.youtube.com/watch?v=second'};
 assert.equal((await h.send({type:'notebook-list',forVideo:true},second)).needsChoice,true);
 await h.send({type:'notebook-select',id:'',forVideo:true},second);
 const secondCapture=await h.send({...h.message,requireChoice:true},second);
 assert.notEqual(secondCapture.notebookId,java);
 const revisited={...h.sender,url:'https://www.youtube.com/watch?v=abc&t=120&list=other'};
 assert.equal((await h.send({type:'notebook-list',forVideo:true},revisited)).selected,java);
 assert.equal((await h.send({...h.message,requireChoice:true},revisited)).notebookId,java);
 assert.equal(h.records.get(java).captures.length,2);
});

test('free users can capture and continue adding to the same notebook after reaching the limit',async()=>{
 const h=setup(true,false);assert.equal((await h.send({type:'video-intro-claim'})).show,true);
 const saved=await h.send();assert.equal(saved.ok,true);assert.equal(h.records.get(saved.notebookId).videoNotebook,true);
 h.reachLimit();
 assert.equal((await h.send()).ok,true);
 assert.equal((await h.send(h.message,{...h.sender,url:'https://www.youtube.com/watch?v=another'})).code,'FREE_LIMIT');
 assert.equal(h.records.get(saved.notebookId).captures.length,2);assert.equal(h.windows.length,1);
});
