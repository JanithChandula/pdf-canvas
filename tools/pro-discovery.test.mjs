import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openLayoutPicker } from '../viewer/layout-picker.js';
import { PRO_PITCHES, proFeatureKey } from '../viewer/pro-promotion.js';
import {showProPitch} from '../viewer/project-ui.js';
import { FREE_PROJECT_LIMIT, SAVED_FREE_PROJECTS, loadSavedFreeProjects } from '../viewer/project-file.js';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

function setup(pro=false){
 const dialogs=[],messages=[],saved=new Map();
 const node=()=>({value:'',style:{},attrs:{},children:[],setAttribute(k,v){this.attrs[k]=v;},append(child){this.children.push(child);if(this.value==='')this.value=String(child.value);},replaceChildren(){this.children=[];this.value='';},addEventListener(){},focus(){},close(){this.closed=true;},showModal(){this.shown=true;},remove(){}});
 const document={querySelector:()=>null,body:{append(dialog){dialogs.push(dialog);}},createElement(tag){
  const element=node();if(tag==='dialog'){
   const nodes=new Map();element.querySelector=selector=>{if(!nodes.has(selector))nodes.set(selector,node());return nodes.get(selector);};
   element.querySelectorAll=()=>['.spacing','.color','.left','.right'].map(s=>element.querySelector(s));
  }return element;
 }};
 const previous={document:globalThis.document,chrome:globalThis.chrome,localStorage:globalThis.localStorage};
 const locks=Object.getOwnPropertyDescriptor(globalThis.navigator,'locks');
 Object.defineProperty(globalThis.navigator,'locks',{configurable:true,value:{request:async (key,run)=>run()}});
 globalThis.document=document;globalThis.chrome={runtime:{async sendMessage(message){messages.push(message);return {ok:true,pro,features:{pageLayouts:true}};}}};
 globalThis.localStorage={getItem:key=>saved.get(key),setItem:(key,value)=>saved.set(key,value)};
 return {dialogs,messages,saved,restore(){Object.assign(globalThis,previous);if(locks)Object.defineProperty(globalThis.navigator,'locks',locks);else delete globalThis.navigator.locks;}};
}

test('free layout exploration previews changed spacing and applies the selected layout',async()=>{
 const h=setup();try{
  let applied=0;await openLayoutPicker({app:{pdf:{},pages:[{}],currentPageNum:1},apply:()=>applied++});
  assert.equal(h.dialogs.length,1);assert.equal(h.messages.length,0);
  const picker=h.dialogs[0],preview=picker.querySelector('.layout-preview'),before=preview.innerHTML;
  picker.querySelector('.spacing').value='36';picker.querySelector('.spacing').oninput();
  assert.notEqual(preview.innerHTML,before);assert(preview.attrs['aria-label'].includes('36 point'));
  await picker.querySelector('.apply').onclick();
  assert.equal(applied,1);assert.equal(h.dialogs.length,1);assert.equal(picker.closed,true);
 }finally{h.restore();}
});

test('free users save five named layouts and can update one after reaching the limit',async()=>{
 const h=setup();try{
  await openLayoutPicker({app:{},apply(){}});const picker=h.dialogs[0];
  const save=async name=>{picker.querySelector('.template-name').value=name;await picker.querySelector('.save-template').onclick();};
  for(let index=1;index<=5;index++)await save('Study '+index);
  assert.equal(h.dialogs.length,1);
  await save('Study 6');
  assert.equal(h.dialogs.length,2);assert.match(h.dialogs[1].innerHTML,/out of your free limit/);
  picker.querySelector('.spacing').value='32';await save('Study 1');
  const templates=JSON.parse(h.saved.get('sidepdf.layoutTemplates.v1'));
  assert.equal(templates.length,5);assert.equal(templates[0].spacing,32);
 }finally{h.restore();}
});

test('Pro users apply the selected preview to the requested pages',async()=>{
 const h=setup(true);try{
  let result;await openLayoutPicker({app:{pdf:{},pages:[{},{}],currentPageNum:2},apply:(pages,layout)=>result={pages,layout}});
  const picker=h.dialogs[0];picker.querySelector('.spacing').value='32';await picker.querySelector('.apply').onclick();
  assert.deepEqual(result.pages,[1]);assert.equal(result.layout.spacing,32);assert.equal(picker.closed,true);
 }finally{h.restore();}
});

test('editable projects consume the free allowance only on a successful first save',async()=>{
 const source=await readFile(new URL('../viewer/viewer.js',import.meta.url),'utf8');
 const app={pdf:{},doc:null}, button={}, saved=new Map(), writes=[], pitches=[];
 const storage={getItem:key=>saved.get(key),setItem:(key,value)=>saved.set(key,value)};
 let pro=false, cancel=false;
 const context=vm.createContext({
  app, videoNotebook:null, $:id=>id==='btn-project'?button:{hidden:true},
  featureAccess:async()=>({pro}), showProPitch:(feature,options)=>pitches.push([feature,options.freeLimit]),
  navigator:{locks:{request:async (key, options, run)=>run({})}},
  localStorage:storage, FREE_PROJECT_LIMIT, SAVED_FREE_PROJECTS, loadSavedFreeProjects:()=>loadSavedFreeProjects(storage),
  async writeEditableProject(doc){
   if(cancel)throw new DOMException('Cancelled', 'AbortError');
   writes.push(doc.fingerprint);doc.editableProject=true;return true;
  },
 });
 vm.runInContext(source.slice(source.indexOf('async function saveProject'),source.indexOf('async function writeEditableProject')),context);
 const save=async (fingerprint,editableProject=false)=>{app.doc={fingerprint,editableProject};await context.saveProject();};
 cancel=true;await save('cancelled');assert.equal(saved.size,0);
 cancel=false;
 for(let index=1;index<=5;index++)await save('Project '+index);
 assert.equal(pitches.length,0);
 await save('Project 6');
 assert.deepEqual(pitches,[['Editable projects',true]]);assert.equal(writes.length,5);
 await save('Project 5');await save('Reopened project',true);
 pro=true;await save('Project 6');
 assert.deepEqual(writes.slice(-3),['Project 5','Reopened project','Project 6']);
 assert.equal(JSON.parse(saved.get('sidepdf.freeProjects.v1')).length,5);
});

test('Settings displays each free quota and clears the labels when Pro activates',async()=>{
 const source=await readFile(new URL('../viewer/settings.js',import.meta.url),'utf8');
 const tick=()=>new Promise(setImmediate);
 const node=()=>{
  const events=new Map(),selectors=new Map(),attrs=new Set();
  return {style:{},attrs,events,showModal(){this.open=true;},
   setAttribute(name){attrs.add(name);},toggleAttribute(name,on){if(on)attrs.add(name);else attrs.delete(name);},
   addEventListener(type,handler){events.set(type,handler);},
   querySelector(key){if(!selectors.has(key))selectors.set(key,node());return selectors.get(key);},
  };
 };
 const elements=node(),box=node(),root=node();
 const ids=['videoNotes','editableProjects','pageLayouts','sharedNotebooks'];
 const row=id=>box.querySelector(`[data-quota="${id}"]`);
 box.querySelectorAll=key=>key==='[data-quota]'?ids.map(row):[];
 let pro=false, accessChange, finishRead;
 const items=[{videoNotebook:true},{videoNotebook:true},...Array.from({length:5},()=>({videoNotebook:false}))];
 const context=vm.createContext({
  document:{documentElement:root,getElementById:id=>elements.querySelector(id),querySelector:()=>null,
   createElement:()=>box,dispatchEvent(){},body:{append(){}}},
  window:{addEventListener(){}},CustomEvent:class{},setInterval(){},
  chrome:{runtime:{id:'sidepdf',onMessage:{addListener(fn){accessChange=fn;}},
   async sendMessage(){return {ok:true,pro,features:{}};}}},
  videoNotebooks:{freeNotebookLimit:5,list:()=>finishRead ? new Promise(resolve=>finishRead(resolve)) : Promise.resolve(items)},
  FREE_PROJECT_LIMIT,FREE_LAYOUT_LIMIT:5,loadSavedFreeProjects:()=>new Set(['one']),loadTemplates:()=>[1,2,3],
  openNotebookManager(){},proUpgradeUrl(){},JOTLAYER_ICON:'',jotLayerStoreUrl(){},openJotLayerPromo(){},
 });
 vm.runInContext(source.replace(/^import .*;$/gm,'').replace('export function','function')+'\ninitSettings();',context,{filename:'settings.js'});
 await elements.querySelector('btn-settings').events.get('click')();
 await tick();
 assert.match(box.innerHTML,/Toolbar Themes <small class="plan-badge">FREE/);
 assert.equal(box.innerHTML.match(/class="plan-badge">PRO/g).length,4);
 assert.equal(root.attrs.has('data-show-plan-badges'),true);
 assert.equal(row('videoNotes').textContent,'3 of 5 free video notebooks left');
 assert.equal(row('editableProjects').textContent,'4 of 5 free editable projects left');
 assert.equal(row('pageLayouts').textContent,'2 of 5 free custom layouts left');
 assert.equal(row('sharedNotebooks').textContent,'You’re out of free quota.');

 let resolveFreeRead;
 finishRead=resolve=>{resolveFreeRead=resolve;};
 accessChange({type:'sidepdf-pro-access-changed'},{id:'sidepdf'});
 await tick();
 pro=true;
 accessChange({type:'sidepdf-pro-access-changed'},{id:'sidepdf'});
 await tick();
 resolveFreeRead(items);
 await tick();
 assert.equal(root.attrs.has('data-show-plan-badges'),false);
 for(const id of ids){assert.equal(row(id).hidden,true);assert.equal(row(id).textContent,'');}
 assert.equal(box.querySelector('.settings-upgrade').hidden,true);
});

test('notebook library pitch leads with organisation and import benefits before extra Pro features',()=>{
 assert.equal(proFeatureKey('Shared notebooks'),'sharedNotebooks');
 assert.equal(proFeatureKey('Video Notes'),'videoNotes');
 const pitch=PRO_PITCHES.sharedNotebooks;
 assert(pitch.description.includes('Notebook library'));assert(pitch.benefits.some(text=>text.includes('.sidepdf')));
 assert(pitch.extra.includes('editable project'));assert(pitch.extra.includes('page layouts'));
});
test('favourite upgrade pitches explain the free allowance and unlimited favourites before other Pro extras',()=>{
 for(const [name,key] of [['Favourite colours','favoriteColors'],['Favourite sizes','favoriteSizes']]){
  assert.equal(proFeatureKey(name),key);const pitch=PRO_PITCHES[key];
  assert.match(pitch.description,/one custom favourite/);assert.match(pitch.description,/unlimited favourite/);
  assert.match(pitch.extra,/Notebook library/);assert.match(pitch.extra,/editable projects/);
 }
});
test('feature artwork is scoped to the matching upgrade dialogs',async()=>{
 const h=setup();try{
  const features=['Favourite colours','Favourite sizes','Notebook library','Video Notes','Editable projects','Page layouts'];
  for(const [i,feature] of features.entries()){
   showProPitch(feature);
   const expected=i<2?'drawing-favourites-pro-hero.png':feature==='Page layouts'?'page-layouts-pro-hero.png':'notebook-pro-hero-centered-arrow.png';
   assert(h.dialogs[i].innerHTML.includes('src="./assets/'+expected+'"'),feature);
  }
  for(const asset of ['drawing-favourites-pro-hero.png','page-layouts-pro-hero.png']){
   const png=await readFile(new URL('../viewer/assets/'+asset,import.meta.url));
   assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  }
 }finally{h.restore();}
});
