const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const {webcrypto}=require('node:crypto');
async function setup(enabled=true,shared=enabled,{atLimit=false}={}){
 const inputs=[],nodes=new Map(),records=new Map(),messages=[],downloads=[],exports=[];
 const element=tag=>({tag,children:[],value:'',disabled:false,hidden:false,open:false,listeners:{},setAttribute(){},focus(){},addEventListener(type,fn){this.listeners[type]=fn;},showModal(){this.open=true;},close(){this.open=false;this.listeners.close?.();},append(...items){this.children.push(...items);},replaceChildren(){this.children=[];this.value='';},remove(){},click(){if(this.download)downloads.push(this.download);}});
 const get=id=>{if(!nodes.has(id))nodes.set(id,element('div'));return nodes.get(id);};
 const scanId='slide-review-00000000-0000-0000-0000-000000000000';
 records.set(scanId,{status:'ready',title:'Lecture',url:'https://www.youtube.com/watch?v=test',captures:[0,5,10].map(time=>({id:'slide-'+time,time,blob:new Blob(['frame'],{type:'image/jpeg'})}))});
 const ctx=vm.createContext({URL,Blob,crypto:webcrypto,location:{href:'chrome-extension://test/viewer/slide-review.html?scan='+scanId},
  slideFilename:name=>(name||'Video slides')+'.pdf',
  followVideoLink:(_event,url)=>messages.push({type:'follow-video',url}),
  videoNotebooks:{async list(){return [...records.values()].filter(r=>r.id?.length===64);},async get(id){return records.get(id);},async change(id,fn,{freeCreation}={}){
   const value=fn(records.get(id));
   if(atLimit && freeCreation && value.videoNotebook)throw Object.assign(Error('Limit reached'),{code:'FREE_LIMIT'});
   records.set(id,value);return value;
  }},
  document:{getElementById:get,createElement:tag=>{const el=element(tag);if(tag==='input')inputs.push(el);return el;},querySelectorAll:()=>inputs,body:element('body')},
  window:{addEventListener(){}},chrome:{runtime:{async sendMessage(m){messages.push(m);return m.type==='video-settings-get'?{enabled,features:{sharedNotebooks:shared}}:m.type==='video-scan-add-to-notebook'?{ok:true,id:m.notebookId,title:records.get(m.notebookId)?.title,added:m.indices.length}:{ok:true};}}},
  Worker:class{postMessage(data){exports.push(data);queueMicrotask(()=>this.onmessage({data:{bytes:new Uint8Array([1])}}));}terminate(){}}
 });
 const source=fs.readFileSync('viewer/slide-review.js','utf8').replace(/^import .*;$/gm,'').replace("new URL('./slide-export-worker.js',import.meta.url)","'worker.js'");
 vm.runInContext(fs.readFileSync('video/video-links.js','utf8'),ctx);
 vm.runInContext(fs.readFileSync('video/upgrade-attribution.js','utf8'),ctx);
 vm.runInContext(source,ctx);await new Promise(setImmediate);
 return {get,inputs,records,messages,downloads,exports};
}
test('primary action immediately opens selected slides for editing without downloading; reuses notebook',async()=>{
 const h=await setup();assert.equal(h.get('open-editor').disabled,false);
 h.inputs[1].checked=false;h.inputs[1].onchange();h.get('title').value='My course';
 await h.get('open-editor').onclick();assert.equal(h.downloads.length,0);assert.equal(h.exports.length,0);
 const open=h.messages.find(m=>m.type==='video-scan-open-editor');assert(open);
 assert.equal(h.records.get(open.id).title,'My course');assert.deepEqual(Array.from(h.records.get(open.id).captures,c=>c.time),[0,10]);
 await h.get('open-editor').onclick();assert.equal(h.records.size,2);
});
test('Save PDF only downloads selected slides and does not create a notebook',async()=>{
 const h=await setup();h.inputs[0].checked=false;h.inputs[0].onchange();
 await h.get('export').onclick();assert.deepEqual(h.downloads,['Lecture.pdf']);assert.equal(h.records.size,1);
 assert.deepEqual(Array.from(h.exports[0].captures,c=>c.time),[5,10]);assert(!h.messages.some(m=>m.type==='video-scan-open-editor'));
});
test('at the notebook limit editing pitches Pro and PDF export remains available',async()=>{
 const h=await setup(true,true,{atLimit:true});
 await h.get('open-editor').onclick();
 assert.equal(h.get('video-notebook-limit').open,true);
 assert.match(h.get('video-limit-upgrade').href,/utm_content=slide_scanning_slide_scanner&upgrade=1/);
 assert.equal(h.records.size,1);
 h.get('video-limit-close').onclick();
 await h.get('export').onclick();
 assert.deepEqual(h.downloads,['Lecture.pdf']);
});
test('review timestamps use compact links and clicking one does not change slide selection',async()=>{
 const h=await setup();const caption=h.get('slides').children[1].children[1],time=caption.children[2],checkbox=caption.children[0];
 assert.equal(time.tag,'a');assert.equal(time.textContent,'0:05');assert.equal(time.href,'https://www.youtube.com/watch?v=test&t=5s');
 let stopped=false;time.listeners.click({stopPropagation(){stopped=true;}});
 assert.equal(stopped,true);assert.equal(checkbox.checked,true);assert.equal(h.messages.at(-1).type,'follow-video');assert.equal(h.messages.at(-1).url,time.href);
});
test('both actions respect empty selections and the Video Notes setting',async()=>{
 const h=await setup(false);await h.get('open-editor').onclick();await h.get('export').onclick();assert.equal(h.records.size,1);assert.equal(h.downloads.length,0);
 h.get('select-none').onclick();assert.equal(h.get('open-editor').disabled,true);assert.equal(h.get('export').disabled,true);
});

test('Add to notebook picks a saved notebook and sends only selected slides before opening it',async()=>{
 const h=await setup(),id='a'.repeat(64);
 h.records.set(id,{id,title:'Biology',captures:[]});
 h.inputs[1].checked=false;h.inputs[1].onchange();
 await h.get('add-to-notebook').onclick();
 assert.equal(h.get('notebook-picker').open,true);
 assert.equal(h.get('notebook-destination').children[0].textContent,'Biology');
 assert.equal(h.get('open-editor').disabled,true);
 assert.equal(h.get('notebook-picker-add').disabled,false);
 await h.get('notebook-picker-add').onclick();
 const added=h.messages.find(m=>m.type==='video-scan-add-to-notebook');
 assert.equal(added.notebookId,id);assert.deepEqual(Array.from(added.indices),[0,2]);
 assert.equal(h.messages.at(-1).type,'video-scan-open-editor');assert.equal(h.messages.at(-1).id,id);
 assert.equal(h.get('notebook-picker').open,false);assert.match(h.get('status').textContent,/Added 2 slides to Biology/);
 assert.equal(h.records.size,2);assert.equal(h.exports.length,0);assert.equal(h.downloads.length,0);
});

test('notebook picker handles no notebooks, cancellation, empty selection and feature access',async()=>{
 const empty=await setup();await empty.get('add-to-notebook').onclick();
 assert.equal(empty.get('notebook-picker-add').disabled,true);assert.match(empty.get('notebook-picker-status').textContent,/No saved notebooks/);
 empty.get('notebook-picker-cancel').onclick();assert.equal(empty.get('open-editor').disabled,false);
 empty.get('select-none').onclick();assert.equal(empty.get('add-to-notebook').disabled,true);
 await empty.get('add-to-notebook').onclick();assert.equal(empty.get('notebook-picker').open,false);
 for(const [enabled,shared] of [[false,false],[true,false]]){
  const denied=await setup(enabled,shared);await denied.get('add-to-notebook').onclick();
  assert.equal(denied.get('notebook-picker-add').disabled,true);
  assert.match(denied.get('notebook-picker-status').textContent,/Enable Video Notes and Notebook library/);
  assert(!denied.messages.some(m=>m.type==='video-scan-add-to-notebook'));
 }
});
