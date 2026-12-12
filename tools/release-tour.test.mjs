import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {RELEASE_SLIDES,showProWelcome,showRelease,whatsNewBusy} from '../viewer/whats-new.js';
import {PRO_PITCHES,proFeatureKey} from '../viewer/pro-promotion.js';

function setup(pro=false){
 const dialogs=[],toolsOpened=[];
 const previous={document:globalThis.document,chrome:globalThis.chrome,matchMedia:globalThis.matchMedia};
 function node(){
  return {children:[],attributes:{},listeners:{},hidden:false,textContent:'',classList:{add(){}},
   append(child){this.children.push(child);},replaceChildren(){this.children=[];},
   setAttribute(key,value){this.attributes[key]=value;},removeAttribute(key){delete this.attributes[key];},
   addEventListener(key,fn){this.listeners[key]=fn;},focus(){this.focused=true;},showModal(){this.open=true;},
   close(){this.open=false;this.listeners.close?.();},remove(){this.removed=true;}};
 }
 globalThis.document={body:{append(dialog){dialogs.push(dialog);}},getElementById(id){
  return id==='btn-pdf-tools'?{click(){assert(!dialogs.some(dialog=>dialog.open));toolsOpened.push(id);}}:null;
 },createElement(tag){
  const el=node();if(tag==='dialog'){
   const nodes=new Map();el.querySelector=selector=>{if(!nodes.has(selector))nodes.set(selector,node());return nodes.get(selector);};
  }return el;
 }};
 globalThis.chrome={runtime:{async sendMessage(){return {pro};}}};
 globalThis.matchMedia=()=>({matches:true});
 return {dialogs,toolsOpened,restore(){for(const dialog of dialogs)if(dialog.open)dialog.close();Object.assign(globalThis,previous);}};
}

test('release tour covers every Pro feature with packaged matching art and a free themes bonus',async()=>{
 const features=new Set(RELEASE_SLIDES.filter(slide=>!slide.free).map(slide=>proFeatureKey(slide.feature)));
 assert.deepEqual([...features].sort(),Object.keys(PRO_PITCHES).sort());
 assert(RELEASE_SLIDES.some(slide=>slide.placement==='update_slideshow_slide_scanning'));
 assert(RELEASE_SLIDES.some(slide=>slide.free && slide.name==='Toolbar Themes'));
 for(const art of new Set(RELEASE_SLIDES.map(slide=>slide.art))){
  const png=await readFile(new URL('../viewer/assets/'+art,import.meta.url));
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a',art);
 }
});

test('free tour supports next/back, direct slide navigation, tracked upgrades and completion',()=>{
 const h=setup();try{
  showRelease('1.2.5');const dialog=h.dialogs[0],get=s=>dialog.querySelector(s);
  assert.equal(whatsNewBusy(),true);assert.equal(get('.wn-back').disabled,true);
  showRelease('1.2.5');assert.equal(h.dialogs.length,1);
  for(const [i,slide] of RELEASE_SLIDES.entries()){
   assert.equal(get('#whats-new-title').textContent,slide.title);
   assert.equal(get('.wn-count').textContent,(i+1)+' of '+RELEASE_SLIDES.length);
   assert.equal(get('.release-dots').children[i].attributes['aria-current'],'step');
   assert.equal(get('.release-upgrade').hidden,i!==RELEASE_SLIDES.length-1);
   const content=new URL(get('.release-upgrade').href).searchParams.get('utm_content');
   assert.notEqual(content,'general_toolbar');assert(content.includes(slide.placement || 'update_slideshow'));
   if(i<RELEASE_SLIDES.length-1)get('.wn-next').onclick();
  }
  assert.equal(get('.release-upgrade').textContent,'Explore Pro ↗');
  get('.wn-back').onclick();assert.equal(get('#whats-new-title').textContent,RELEASE_SLIDES.at(-2).title);
  assert.equal(get('.release-upgrade').hidden,true);
  get('.release-dots').children[0].onclick();assert.equal(get('.wn-back').disabled,true);
  const key={key:'ArrowRight',preventDefault(){this.prevented=true;},stopPropagation(){}};
  dialog.listeners.keydown(key);assert.equal(key.prevented,true);assert.equal(get('#whats-new-title').textContent,RELEASE_SLIDES[1].title);
  get('.release-dots').children.at(-1).onclick();assert.equal(get('.wn-next').textContent,'Done');
  assert.equal(get('.release-upgrade').hidden,false);
  get('.wn-next').onclick();assert.equal(whatsNewBusy(),false);assert.equal(dialog.removed,true);
 }finally{h.restore();}
});

test('subscribers keep all slides without an upgrade link, including after navigation',async()=>{
 const h=setup(true);try{
  showRelease('1.2.5');await Promise.resolve();const dialog=h.dialogs[0],get=s=>dialog.querySelector(s);
  assert.equal(get('.release-upgrade').hidden,true);
  get('.wn-next').onclick();assert.equal(get('.release-upgrade').hidden,true);
  get('.release-dots').children.at(-1).onclick();assert.equal(get('.release-upgrade').hidden,true);
  get('.wn-close').onclick();assert.equal(whatsNewBusy(),false);
 }finally{h.restore();}
});

test('purchase welcome opens the existing walkthrough without upgrade prompts', () => {
 const h=setup();try{
  showProWelcome();const get=selector=>h.dialogs[0].querySelector(selector);
  assert.equal(get('#whats-new-title').textContent,'Welcome to SidePDF Pro');
  assert.equal(get('.wn-next').textContent,'Start walkthrough →');
  assert.equal(get('.wn-count').textContent,'1 of '+(RELEASE_SLIDES.length+1));
  assert.equal(get('.release-upgrade').hidden,true);
  for(const slide of RELEASE_SLIDES){
   get('.wn-next').onclick();
   assert.equal(get('#whats-new-title').textContent,slide.title);
   assert.equal(get('.release-upgrade').hidden,true);
  }
  assert.equal(get('.wn-next').textContent,'Done');
  get('.wn-next').onclick();assert.equal(whatsNewBusy(),false);
 }finally{h.restore();}
});

test('Christmas release reveals free offline tools, then opens Tools after closing the announcement',()=>{
 const h=setup();try{
  showRelease('2.1.1');const dialog=h.dialogs[0],get=selector=>dialog.querySelector(selector);
  assert.equal(dialog.className,'whats-new christmas-gift');assert.equal(whatsNewBusy(),true);
  assert.equal(dialog.attributes['aria-labelledby'],'christmas-gift-title');
  assert(dialog.innerHTML.includes('A small Christmas gift from SidePDF'));
  assert(dialog.innerHTML.includes('christmas-gift-closed.webp'));assert(dialog.innerHTML.includes('christmas-gift-open.webp'));
  assert.equal(get('.gift-action').focused,true);
  showRelease('2.1.1');assert.equal(h.dialogs.length,1);
  get('.gift-action').onclick();
  assert.equal(get('#christmas-gift-title').textContent,'Offline PDF Tools');
  assert.equal(get('.gift-details').hidden,false);assert.equal(get('.gift-action').textContent,'Open PDF Tools');
  assert.equal(h.toolsOpened.length,0);assert.equal(dialog.open,true);
  get('.gift-action').onclick();
  assert.deepEqual(h.toolsOpened,['btn-pdf-tools']);assert.equal(dialog.removed,true);assert.equal(whatsNewBusy(),false);
 }finally{h.restore();}
});

test('dismissing the gift never opens PDF Tools and keeps Pro welcome available',()=>{
 const h=setup(true);try{
  showRelease('2.1.1');h.dialogs[0].querySelector('.gift-close').onclick();
  assert.equal(whatsNewBusy(),false);assert.equal(h.toolsOpened.length,0);
  showProWelcome();
  assert.equal(h.dialogs[1].querySelector('#whats-new-title').textContent,'Welcome to SidePDF Pro');
 }finally{h.restore();}
});
