const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const {webcrypto}=require('node:crypto');
function setup(){
 const records=new Map(),listeners=[],tabs=[];let enabled=true,shared=true,active=7,pixel=0;
 const ctx=vm.createContext({URL,TextEncoder,Uint8Array,crypto:webcrypto,Blob,AbortSignal,
  sidePDFPro:{async state(){return {enabled,pro:enabled,features:{sharedNotebooks:shared}};}},
  videoNotebooks:{async get(id){return records.get(id);},async change(id,fn){const r=fn(records.get(id));records.set(id,r);return r;},async remove(id){records.delete(id);}},
  chrome:{runtime:{getURL:p=>'chrome-extension://test/'+p,onMessage:{addListener:fn=>listeners.push(fn)}},tabs:{async query(){return [{id:active}];},async create(tab){tabs.push(tab);},async captureVisibleTab(){return 'data:image/png;base64,AA==';}}},
  fetch:async()=>({blob:async()=>new Blob(['image'])}),createImageBitmap:async()=>({width:1280,height:720,close(){}}),
  OffscreenCanvas:class{constructor(w,h){this.width=w;this.height=h;}getContext(){return {drawImage(){},getImageData(){return {data:new Uint8Array(96*54*4).fill(pixel)};}};}async convertToBlob({type}){return new Blob(['frame'],{type});}}
 });
 vm.runInContext(fs.readFileSync('video/video-links.js','utf8'),ctx);
 vm.runInContext(fs.readFileSync('video/background.js','utf8'),ctx);
 vm.runInContext(fs.readFileSync('video/slide-scan-background.js','utf8'),ctx);
 const sender={tab:{id:7,windowId:1,title:'Lecture'},frameId:0,url:'https://www.youtube.com/watch?v=lecture'};
 const send=(message,from=sender)=>new Promise(resolve=>{for(const listener of listeners)if(listener(message,from,resolve))return;resolve();});
 return {ctx,records,tabs,send,sender,setEnabled:v=>enabled=v,setShared:v=>shared=v,setActive:v=>active=v,setPixel:v=>pixel=v};
}
test('sampling is bounded and rejects live or invalid durations',()=>{
 const h=setup(),{sampleTimes}=h.ctx.sidePDFSlideDetection;
 assert.throws(()=>sampleTimes(Infinity),/recorded video/);assert.throws(()=>sampleTimes(0));
 assert.equal(sampleTimes(60,5).times.length,12);
 const long=sampleTimes(12*3600,2);assert(long.times.length<=1500);assert(long.interval>=28);
});
test('comparison drops repeated slides and tolerates tiny compression differences',()=>{
 const {differs}=setup().ctx.sidePDFSlideDetection;
 const a=Array(300).fill(100);assert.equal(differs(null,a),true);assert.equal(differs(a,a),false);
 assert.equal(differs(a,Array(300).fill(102)),false);assert.equal(differs(a,Array(300).fill(150)),true);
 const b=a.slice();b[0]=0;assert.equal(differs(a,b),false);
});
test('scan creates distinct slide review, not a notebook or PDF until export; cancellation deletes temporary data',async()=>{
 const h=setup(),session=await h.send({type:'video-scan-start',duration:20,title:'My lecture',interval:5});
 assert.equal(session.ok,true);assert.equal(h.tabs.length,0);
 const frame={type:'video-scan-frame',id:session.id,time:.5,frame:'data:image/png;base64,AA==',rect:{x:0,y:0,w:800,h:450},viewport:{w:1000,h:800}};
 assert.equal((await h.send(frame)).count,1);assert.equal((await h.send({...frame,time:5})).added,false);
 h.setPixel(150);assert.equal((await h.send({...frame,time:10})).count,2);
 assert.equal((await h.send(frame,{...h.sender,tab:{id:8}})).ok,false);
 assert.equal((await h.send({type:'video-scan-finish',id:session.id})).ok,true);
 assert(h.tabs[0].url.includes('slide-review.html?scan='));assert.equal(h.records.get(session.id).status,'ready');
 assert.deepEqual(Array.from(h.records.get(session.id).captures,c=>c.time),[.5,10]);
 const second=await h.send({type:'video-scan-start',duration:10});h.setActive(8);h.setEnabled(false);
 assert.equal((await h.send({type:'video-scan-cancel',id:second.id})).ok,true);assert.equal(h.records.has(second.id),false);
});
test('slide scans on a channel or after a YouTube SPA navigation save the resolved watch URL',async()=>{
 const h=setup(),sender={...h.sender,url:'https://www.youtube.com/@JotLayer'};
 const reply=await h.send({type:'video-scan-start',duration:20,sourceUrl:'https://www.youtube.com/watch?v=actualVideo1'},sender);
 assert.equal(reply.ok,true);assert.equal(h.records.get(reply.id).url,'https://www.youtube.com/watch?v=actualVideo1');
 assert.equal((await h.send({type:'video-scan-start',duration:20},sender)).ok,false);
});
test('free users and inactive pages cannot begin scanning; partial review never steals focus from another tab',async()=>{
 const h=setup();h.setEnabled(false);assert.equal((await h.send({type:'video-scan-start',duration:10})).ok,false);
 h.setEnabled(true);h.setActive(8);assert.equal((await h.send({type:'video-scan-start',duration:10})).ok,false);
 h.setActive(7);const session=await h.send({type:'video-scan-start',duration:10});
 await h.send({type:'video-scan-frame',id:session.id,time:0,frame:'data:image/png;base64,AA==',rect:{x:0,y:0,w:800,h:450},viewport:{w:1000,h:800}});
 h.setActive(8);assert.equal((await h.send({type:'video-scan-finish',id:session.id,warning:'Stopped early'})).ok,true);
 assert.equal(h.tabs[0].active,false);
});
test('actual slide PDF export has only selected pages, chronological order, correct geometry and custom title',async()=>{
 const {buildSlidesPdf,slideFilename}=await import('../viewer/slide-export.js');
 const {PDFDocument}=await import('../libs/pdf-lib.esm.min.js');
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aY1EAAAAASUVORK5CYII=','base64');
 const frames=[0,5,10].map(time=>({time,blob:new Blob([png],{type:'image/png'})}));
 const selected=frames.filter((_,i)=>i!==1);
 const bytes=await buildSlidesPdf(selected,'Custom lecture');
 const pdf=await PDFDocument.load(bytes);assert.equal(pdf.getPageCount(),2);assert.equal(pdf.getTitle(),'Custom lecture');
 assert.deepEqual(pdf.getPage(0).getSize(),{width:720,height:450});
 assert.equal(slideFilename('Course/Part 1.pdf'),'Course-Part 1.pdf');
 await assert.rejects(buildSlidesPdf([]),/Select at least/);
});

function seedAppend(h){
 const scanId='slide-review-00000000-0000-0000-0000-000000000000',id='a'.repeat(64);
 const captures=[0,5,10].map(time=>({id:'slide-'+time,time,url:'https://www.youtube.com/watch?v=source',blob:new Blob(['frame']),w:1280,h:720}));
 h.records.set(scanId,{id:scanId,status:'ready',captures});
 h.records.set(id,{id,title:'Existing course',captures:[{id:'original'}],bytes:new Uint8Array([1,2]),fingerprint:'notebook-'+id,sources:{1:{url:'https://example.com/original'}},imported:true});
 return {message:{type:'video-scan-add-to-notebook',scanId,notebookId:id,indices:[2,0]},id,scanId,review:{...h.sender,url:'chrome-extension://test/viewer/slide-review.html?scan='+scanId}};
}
test('selected slides append atomically in source order without replacing existing notebook data; retries skip duplicates',async()=>{
 const h=setup(),{message,id,scanId,review}=seedAppend(h),before=h.records.get(id);
 const reply=await h.send(message,review);assert.equal(reply.ok,true);assert.equal(reply.added,2);
 const record=h.records.get(id);
 assert.deepEqual(Array.from(record.captures,c=>c.id),['original','slide-0','slide-10']);
 assert.equal(record.title,before.title);assert.equal(record.bytes,before.bytes);assert.equal(record.fingerprint,before.fingerprint);assert.equal(record.sources,before.sources);assert.equal(record.imported,true);
 assert.equal(record.captures[1].url,'https://www.youtube.com/watch?v=source');assert.equal(record.captures[2].time,10);
 assert.equal((await h.send(message,review)).added,0);
 assert.equal((await h.send({...message,indices:[1,2]},review)).added,1);
 assert.equal(h.records.get(scanId).captures.length,3);assert.equal(h.tabs.length,0);
});
test('applied slides are not replayed even if their queued capture was removed',async()=>{
 const h=setup(),{message,id,review}=seedAppend(h);h.records.get(id).applied=['slide-0'];
 const result=await h.send(message,review);assert.equal(result.added,1);
 assert.deepEqual(Array.from(h.records.get(id).captures,c=>c.id),['original','slide-10']);
});
test('adding slides validates the review sender, destination, selection and current Pro features',async()=>{
 const h=setup(),{message,id,scanId,review}=seedAppend(h);
 for(const sender of [h.sender,{...review,frameId:1},{...review,url:'https://example.com/slide-review.html'}])assert.equal((await h.send(message,sender)).ok,false);
 for(const patch of [{notebookId:'sample'},{notebookId:'b'.repeat(64)},{indices:[]},{indices:[3]},{indices:[-1]},{indices:[0,0]},{indices:[.5]},{indices:'all'}])assert.equal((await h.send({...message,...patch},review)).ok,false);
 h.setEnabled(false);assert.equal((await h.send(message,review)).ok,false);h.setEnabled(true);
 h.setShared(false);assert.equal((await h.send(message,review)).ok,false);h.setShared(true);
 h.records.get(scanId).status='scanning';assert.equal((await h.send(message,review)).ok,false);
 assert.equal(h.records.get(id).captures.length,1);
});
