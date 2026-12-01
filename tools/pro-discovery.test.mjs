import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openLayoutPicker } from '../viewer/layout-picker.js';
import { PRO_PITCHES, proFeatureKey } from '../viewer/pro-promotion.js';
import {showProPitch} from '../viewer/project-ui.js';
import {readFile} from 'node:fs/promises';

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
 globalThis.document=document;globalThis.chrome={runtime:{async sendMessage(message){messages.push(message);return {ok:true,pro,features:{pageLayouts:pro}};}}};
 globalThis.localStorage={getItem:key=>saved.get(key),setItem:(key,value)=>saved.set(key,value)};
 return {dialogs,messages,saved,restore(){Object.assign(globalThis,previous);}};
}

test('free layout exploration previews changed spacing without requesting access; applying is gated',async()=>{
 const h=setup();try{
  let applied=0;await openLayoutPicker({app:{pages:[],currentPageNum:1},apply:()=>applied++});
  assert.equal(h.dialogs.length,1);assert.equal(h.messages.length,0);
  const picker=h.dialogs[0],preview=picker.querySelector('.layout-preview'),before=preview.innerHTML;
  picker.querySelector('.spacing').value='36';picker.querySelector('.spacing').oninput();
  assert.notEqual(preview.innerHTML,before);assert(preview.attrs['aria-label'].includes('36 point'));
  await picker.querySelector('.apply').onclick();
  assert.equal(applied,0);assert.equal(h.dialogs.length,2);assert(h.dialogs[1].innerHTML.includes('Make this layout yours'));
  assert.equal(picker.closed,undefined);
 }finally{h.restore();}
});

test('saving a custom layout is gated after preview and does not write a free template',async()=>{
 const h=setup();try{
  await openLayoutPicker({app:{},apply(){}});const picker=h.dialogs[0];
  picker.querySelector('.template-name').value='My study pages';await picker.querySelector('.save-template').onclick();
  assert.equal(h.saved.size,0);assert.equal(h.dialogs.length,2);
 }finally{h.restore();}
});

test('Pro users apply the selected preview to the requested pages',async()=>{
 const h=setup(true);try{
  let result;await openLayoutPicker({app:{pdf:{},pages:[{},{}],currentPageNum:2},apply:(pages,layout)=>result={pages,layout}});
  const picker=h.dialogs[0];picker.querySelector('.spacing').value='32';await picker.querySelector('.apply').onclick();
  assert.deepEqual(result.pages,[1]);assert.equal(result.layout.spacing,32);assert.equal(picker.closed,true);
 }finally{h.restore();}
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
