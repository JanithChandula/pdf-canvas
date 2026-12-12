const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto').webcrypto;

function element(tag='div') {
 const children=[],listeners=new Map(),selectors=new Map();
 return {tag,children,listeners,value:'',files:[],className:'',textContent:'',hidden:false,disabled:false,
  classList:{add(){}},setAttribute(){},focus(){this.focused=true;},showModal(){this.open=true;},
  close(){this.open=false;for(const fn of listeners.get('close')||[])fn();},remove(){this.removed=true;},
  append(...nodes){children.push(...nodes);},after(node){children.push(node);},replaceChildren(...nodes){children.splice(0,children.length,...nodes);},
  querySelector(selector){
   if(!selectors.has(selector)){
    const node=element();
    // The only HTML-defined initial state this interaction stub needs is the
    // collapsed create form; dynamic visibility is driven by the real handlers.
    if(selector==='form')node.hidden=/<form\b[^>]*\bhidden\b/.test(this.innerHTML||'');
    selectors.set(selector,node);
   }
   return selectors.get(selector);
  },
  addEventListener(type,fn){const list=listeners.get(type)||[];list.push(fn);listeners.set(type,list);},
  async emit(type,event={}){for(const fn of listeners.get(type)||[])await fn({preventDefault(){},stopPropagation(){},...event});},
  click(){this.clicked=true;return this.onclick?.();},
 };
}

function libraryHarness(atLimit=false) {
 const body=element('body'),messages=[],tabs=[],pitches=[],imports=[],items=[];
 const document={body,createElement:element,querySelector:selector=>body.children.find(node=>!node.removed && node.className.split(' ').includes(selector.slice(1)))||null};
 const chrome={runtime:{getURL:path=>'chrome-extension://test/'+path,async sendMessage(message){
   messages.push(message);
   if(message.type==='notebook-list')return {ok:true,items:[...items]};
   if(message.type==='notebook-create')return atLimit
    ? {ok:false,code:'FREE_LIMIT'} : {ok:true,selected:'a'.repeat(64)};
   if(message.type==='notebook-library-visibility'){
    items.find(item=>item.id===message.id).hiddenFromLibrary=message.hidden;return {ok:true};
   }
  }},tabs:{async query(){return [];},async create(tab){tabs.push(tab);}}};
 const context=vm.createContext({document,chrome,SAMPLE_NOTEBOOK:{id:'sample',title:'Learning lab example',sample:true},
  showProPitch(feature,options){pitches.push([feature,options.freeLimit]);},
  async importNotebookProject(file){if(atLimit)throw Object.assign(Error('Limit reached'),{code:'FREE_LIMIT'});imports.push(file);const item={id:'b'.repeat(64),title:'Imported course',imported:true};items.push(item);return item;},
 });
 vm.runInContext(fs.readFileSync('viewer/notebook-manager.js','utf8').replace(/^import .*;$/gm,'').replaceAll('export ',''),context);
 return {context,document,messages,tabs,pitches,imports,items};
}

test('free library opens and explores sample without showing a pitch or creating records',async()=>{
 const h=libraryHarness();await h.context.openNotebookManager();
 const dialog=h.document.body.children[0];
 assert.equal(dialog.open,true);assert.equal(h.pitches.length,0);
 const cards=dialog.querySelector('.library-grid').children;
 assert.equal(cards.length,1);
 assert.equal(dialog.querySelector('.library-search').hidden,true);
 assert.equal(dialog.querySelector('form').hidden,true);
 const explore=cards[0].children.find(node=>node.className.split(' ').includes('library-explore'));
 assert(explore);await explore.onclick();
 assert.equal(h.tabs[0].url,'chrome-extension://test/viewer/viewer.html?videoNotebook=sample');
 assert.equal(h.pitches.length,0);assert.equal(h.messages.some(message=>message.type==='notebook-create'),false);
 assert.equal(dialog.removed,true);
});

test('free create action pitches Notebook library only after a quota rejection',async()=>{
 const h=libraryHarness(true);await h.context.openNotebookManager();
 const dialog=h.document.body.children[0],form=dialog.querySelector('form'),newButton=dialog.querySelector('.library-new');
 await newButton.onclick();
 assert.deepEqual(h.pitches,[]);
 assert.equal(h.messages.some(message=>message.type==='notebook-create'),false);
 assert.equal(form.hidden,false);
 form.querySelector('input').value='Biology';await form.emit('submit');
 assert.deepEqual(h.pitches,[['Shared notebooks',true]]);
 assert.equal(form.querySelector('.library-create-submit').disabled,false);
 assert.equal(h.tabs.length,0);
});

test('library creates and opens the requested notebook when there is room',async()=>{
 const h=libraryHarness();await h.context.openNotebookManager();
 const dialog=h.document.body.children[0],form=dialog.querySelector('form');
 assert.equal(form.hidden,true);await dialog.querySelector('.library-new').onclick();
 assert.equal(form.hidden,false);assert.equal(dialog.querySelector('.library-actions').hidden,true);
 assert.equal(form.querySelector('input').focused,true);
 form.querySelector('input').value='Biology';await form.emit('submit');
 assert.equal(h.messages.find(message=>message.type==='notebook-create').title,'Biology');
 assert.match(h.tabs[0].url,/videoNotebook=a{64}$/);
 assert.equal(form.querySelector('.library-create-submit').disabled,false);
});

test('canceling notebook creation restores library actions without creating a notebook',async()=>{
 const h=libraryHarness();await h.context.openNotebookManager();
 const dialog=h.document.body.children[0],form=dialog.querySelector('form'),newButton=dialog.querySelector('.library-new');
 await newButton.onclick();form.querySelector('input').value='Unfinished name';
 form.querySelector('.library-create-cancel').onclick();
 assert.equal(form.hidden,true);assert.equal(dialog.querySelector('.library-actions').hidden,false);
 assert.equal(form.querySelector('input').value,'');assert.equal(newButton.focused,true);
 assert.equal(h.messages.some(message=>message.type==='notebook-create'),false);
 assert.equal(h.tabs.length,0);
});

test('import shows the quota dialog when the library rejects a new notebook',async()=>{
 const h=libraryHarness(true);await h.context.openNotebookManager();
 const dialog=h.document.body.children[0],input=dialog.querySelector('.library-import-file');
 dialog.querySelector('.library-import').onclick();assert.equal(input.clicked,true);assert.equal(h.pitches.length,0);
 input.files=[{name:'Course.sidepdf'}];input.value='Course.sidepdf';await input.onchange();
 assert.deepEqual(h.pitches,[['Shared notebooks',true]]);assert.equal(h.imports.length,0);assert.equal(input.value,'');
 assert.equal(dialog.querySelector('.library-import').disabled,false);
 assert.equal(dialog.querySelector('.library-status').textContent,'');
});

test('import reloads library and labels the preserved editable notebook',async()=>{
 const h=libraryHarness();await h.context.openNotebookManager();
 const dialog=h.document.body.children[0],input=dialog.querySelector('.library-import-file'),file={name:'Course.sidepdf'};
 input.files=[file];await input.onchange();
 assert.equal(h.imports[0],file);
 assert.equal(dialog.querySelector('.library-grid').children.length,2);
 assert.equal(dialog.querySelector('.library-search').hidden,false);
 const imported=dialog.querySelector('.library-grid').children.find(card=>card.children.some(copy=>
  copy.children.some(detail=>detail.textContent.startsWith('Imported notebook'))));
 assert(imported);assert.match(dialog.querySelector('.library-status').textContent,/Imported course/);
 assert.equal(input.value,'');assert.equal(dialog.querySelector('.library-import').disabled,false);
});

test('Remove hides a saved notebook, keeps the sample, and Undo restores the listing',async()=>{
 const h=libraryHarness();const id='a'.repeat(64);
 h.items.push({id,title:'Course notes'});
 await h.context.openNotebookManager();
 const dialog=h.document.body.children[0],grid=dialog.querySelector('.library-grid');
 const sample=grid.children.find(card=>card.className==='library-card' &&
  card.children.some(child=>child.className.includes('library-explore')));
 assert(sample);assert(!sample.children.some(child=>child.className==='library-remove'));
 const remove=grid.children.flatMap(card=>card.children).find(button=>button.className==='library-remove');
 assert.equal(remove.textContent,'×');
 await remove.click();
 assert.equal(grid.children.length,1);
 assert.equal(h.items[0].hiddenFromLibrary,true);
 const removal=dialog.querySelector('.library-removal');
 assert.match(removal.querySelector('p').textContent,/saved files are untouched/);
 await removal.querySelector('button').click();
 assert.equal(grid.children.length,2);
 assert.equal(h.items[0].hiddenFromLibrary,false);
});

function backgroundHarness(pro=false) {
 let listener;
 const entries=new Map(),tabs=[],updates=[];
 const sender={url:'https://example.com/video',tab:{id:7,windowId:2},frameId:0};
 const chrome={runtime:{id:'test',onMessage:{addListener:fn=>listener=fn},getURL:path=>'chrome-extension://test/'+path},
  tabs:{async query(){return tabs;},async create(tab){tabs.push({...tab,id:20,windowId:tab.windowId||2});},async update(id,change){updates.push({id,...change});}},
  windows:{async update(id,change){updates.push({windowId:id,...change});}}};
 const context=vm.createContext({URL,TextEncoder,Uint8Array,crypto,chrome,
  sidePDFPro:{async state(){return {pro,features:{sharedNotebooks:true,videoNotes:true},enabled:true};}},
  videoNotebooks:{async get(id){return entries.get(id);},async list(){return [...entries.values()];},async change(id,fn,{freeCreation}={}){
   const value=fn(entries.get(id));
   if(freeCreation && [...entries.values()].filter(item=>/^[a-f0-9]{64}$/.test(item.id) && !!item.videoNotebook===!!value.videoNotebook).length>=5)
    throw Object.assign(Error('Limit reached'),{code:'FREE_LIMIT'});
   entries.set(id,value);return value;
  }},
 });
 vm.runInContext(fs.readFileSync('video/video-links.js','utf8'),context);
 vm.runInContext(fs.readFileSync('video/background.js','utf8'),context);
 return {entries,tabs,updates,sender,send:(message,from=sender)=>new Promise(resolve=>listener(message,from,resolve))};
}

test('free video pages allow library listing but deny creation and destination changes',async()=>{
 const h=backgroundHarness();h.entries.set('a'.repeat(64),{id:'a'.repeat(64),title:'Existing course'});
 assert.equal((await h.send({type:'notebook-list'})).items.length,1);
 assert.equal((await h.send({type:'notebook-create',title:'New course'})).ok,false);
 assert.equal((await h.send({type:'notebook-select',id:'a'.repeat(64)})).ok,false);
 assert.equal(h.entries.size,1);assert.equal(h.tabs.length,0);
});

test('free editor creation enforces the notebook quota and returns a typed rejection',async()=>{
 const h=backgroundHarness(),editor={...h.sender,url:'chrome-extension://test/viewer/viewer.html'};
 for(let n=1;n<=5;n++)assert.equal((await h.send({type:'notebook-create',title:'Notebook '+n},editor)).ok,true);
 const result=await h.send({type:'notebook-create',title:'Notebook 6'},editor);
 assert.equal(result.ok,false);assert.equal(result.code,'FREE_LIMIT');
 for(let n=1;n<=5;n++)assert.equal((await h.send({type:'notebook-create',forVideo:true,title:'Video Notebook '+n})).ok,true);
 assert.equal((await h.send({type:'notebook-create',forVideo:true,title:'Video Notebook 6'})).code,'FREE_LIMIT');
});

test('free sample opens and reuses its tab without creating any persisted notebook',async()=>{
 const h=backgroundHarness();
 assert.equal((await h.send({type:'notebook-sample-open'})).ok,true);
 assert.equal(h.tabs.length,1);assert.match(h.tabs[0].url,/videoNotebook=sample$/);
 assert.equal((await h.send({type:'notebook-sample-open'})).ok,true);
 assert.equal(h.tabs.length,1);assert.equal(h.updates.length,2);assert.equal(h.entries.size,0);
});

test('sample navigation rejects subframes and sample cannot become a persisted capture destination',async()=>{
 const h=backgroundHarness(true);
 assert.equal((await h.send({type:'notebook-sample-open'},{...h.sender,frameId:1})).ok,false);
 assert.equal((await h.send({type:'notebook-sample-open'},{url:'chrome-extension://other/page.html'})).ok,false);
 assert.equal((await h.send({type:'notebook-select',id:'sample'})).ok,false);
 assert.equal(h.tabs.length,0);assert.equal(h.entries.size,0);
});


test('new library notebooks have separate draft identities even before content is added',async()=>{
 const h=backgroundHarness(true);
 const first=await h.send({type:'notebook-create',title:'First'}),second=await h.send({type:'notebook-create',title:'Second'});
 assert.notEqual(first.selected,second.selected);
 assert.equal(h.entries.get(first.selected).fingerprint,'notebook-'+first.selected);
 assert.equal(h.entries.get(second.selected).fingerprint,'notebook-'+second.selected);
});

test('only the editor can hide or restore a notebook and the source record is preserved',async()=>{
 const h=backgroundHarness(),id='a'.repeat(64);
 const notebook={id,title:'Course',bytes:new Uint8Array([1,2,3]),captures:[{id:'capture'}]};
 h.entries.set(id,notebook);
 const editor={...h.sender,id:'test',url:'chrome-extension://test/viewer/viewer.html?videoNotebook='+id};
 const message={type:'notebook-library-visibility',id,hidden:true};
 assert.equal((await h.send(message)).ok,false);
 assert.equal((await h.send(message,{...editor,frameId:1})).ok,false);
 assert.equal((await h.send({...message,id:'sample'},editor)).ok,false);
 assert.equal((await h.send({...message,id:'b'.repeat(64)},editor)).ok,false);
 assert.equal((await h.send(message,editor)).ok,true);
 assert.deepEqual({...h.entries.get(id)},{...notebook,hiddenFromLibrary:true});
 assert.equal((await h.send({...message,hidden:false},editor)).ok,true);
 assert.deepEqual({...h.entries.get(id)},{...notebook,hiddenFromLibrary:false});
});
