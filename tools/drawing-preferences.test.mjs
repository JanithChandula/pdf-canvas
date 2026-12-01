import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDrawingPreferences,normalizeDrawingPreferences,crosshairCursor,crosshairSvg,initDrawingControls,drawingPresetChoices} from '../viewer/drawing-preferences.js';

function storage(){const items=new Map();return {getItem:key=>items.get(key),setItem:(key,value)=>items.set(key,value)};}
test('saved colours, separate pen and arrow sizes, and cursor preferences survive reopening',()=>{
 const disk=storage(),first=createDrawingPreferences(disk);
 assert.deepEqual(first.state.favorites,[]);assert.deepEqual(first.state.recentColors,[]);
 first.setColor('#A968E8');first.saveColor();first.saveColor();
 first.setSize('pen',2.5);first.saveSize('pen');first.setSize('arrow',8);first.saveSize('arrow');first.setCrosshair(34);
 const reopened=createDrawingPreferences(disk).state;
 assert.equal(reopened.color,'#a968e8');assert.equal(reopened.favorites.filter(c=>c==='#a968e8').length,1);
 assert.equal(reopened.sizes.pen,2.5);assert.equal(reopened.sizes.arrow,8);
 assert(reopened.sizePresets.pen.includes(2.5));assert(!reopened.sizePresets.arrow.includes(2.5));assert(reopened.sizePresets.arrow.includes(8));
 assert.equal(reopened.crosshairSize,34);
});
test('removing saved choices persists without changing the current drawing style',()=>{
 const disk=storage(),prefs=createDrawingPreferences(disk);
 prefs.setColor('#a968e8');prefs.saveColor();prefs.setSize('arrow',8);prefs.saveSize('arrow');prefs.removeColor('#a968e8');prefs.removeSize('arrow',8);
 const reloaded=createDrawingPreferences(disk).state;
 assert(!reloaded.favorites.includes('#a968e8'));assert(!reloaded.sizePresets.arrow.includes(8));
 assert.equal(reloaded.color,'#a968e8');assert.equal(reloaded.sizes.arrow,8);
});
test('malformed or disabled storage cannot break the editor; saved values remain valid',()=>{
 const bad={getItem(){return '{broken';},setItem(){throw Error('Disabled');}};
 const prefs=createDrawingPreferences(bad);assert.equal(prefs.state.color,'#d22f2f');
 assert.equal(prefs.setColor('#123456'),false);prefs.saveColor();assert(prefs.state.favorites.includes('#123456'));
 const normalized=normalizeDrawingPreferences({color:'url(evil)',colors:['#123456','#123456','bad'],sizes:{pen:-3,arrow:Infinity},sizePresets:{pen:[null,'6',-1,3,3,4.5]},crosshairSize:1000});
 assert.equal(normalized.color,'#d22f2f');assert.deepEqual(normalized.favorites,['#123456']);assert.deepEqual(normalized.sizePresets.pen,[1,3,6,4.5]);assert.equal(normalized.sizes.pen,3);assert.equal(normalized.crosshairSize,48);
 for(let i=0;i<12;i++){prefs.setColor('#'+i.toString(16).padStart(6,'0'));prefs.saveColor();}
 assert.equal(prefs.state.favorites.length,13);
});
test('cursor sizes keep their hotspot at the visible centre without changing the drawing size',()=>{
 const prefs=createDrawingPreferences(storage());prefs.setSize('pen',6);
 for(const value of [8,20,48]){
  prefs.setCrosshair(value);assert.equal(prefs.state.sizes.pen,6);
  const svg=crosshairSvg(value);assert(svg.includes(`width="${value}"`));assert(svg.includes('stroke="white"'));assert(svg.includes('stroke="#111"'));
  assert(crosshairCursor(value).endsWith(` ${value/2} ${value/2}, crosshair`));
 }
 assert(crosshairSvg(8).includes('M4 1V2.5')); // the smallest cursor still has visible arms
});

test('two recent colours keep selection order, ignore mixer previews, and persist without duplicates',()=>{
 const disk=storage(),prefs=createDrawingPreferences(disk);
 prefs.setColor('#112233');prefs.setColor('#445566');prefs.setColor('#778899',{remember:false});
 assert.deepEqual(prefs.state.recentColors,['#445566','#112233']);
 prefs.setColor('#112233');assert.deepEqual(prefs.state.recentColors,['#112233','#445566']);
 prefs.setColor('#abcdef');assert.deepEqual(createDrawingPreferences(disk).state.recentColors,['#abcdef','#112233']);
});

test('legacy favourites are preserved without artificial Pro limits; Free shows one custom choice',()=>{
 const state=normalizeDrawingPreferences({colors:['#d22f2f','#123456','#2563eb','#abcdef','#16a34a','#a968e8','#556677'],sizePresets:{pen:[2,4,5,8,10,12,14]}});
 assert.deepEqual(state.favorites,['#123456','#abcdef','#a968e8','#556677']);
 assert.deepEqual(drawingPresetChoices(state,'pen',false),{colors:['#123456'],sizes:[1,2,3,6]});
 assert.equal(drawingPresetChoices(state,'pen',true).colors.length,4);assert.equal(drawingPresetChoices(state,'pen',true).sizes.length,10);
 const prefs=createDrawingPreferences(storage());assert.equal(prefs.saveColor('#d22f2f'),false);
 assert.equal(prefs.removeSize('pen',3),false);assert(prefs.state.sizePresets.pen.includes(3));
});

function ui({pro=false,disk=storage()}={}){
 const old={document:globalThis.document,localStorage:globalThis.localStorage},dialogs=[],pitches=[];let bar,access=pro,read=async()=>access,reads=0;
 function node(){const selectors=new Map();return {value:'',children:[],dataset:{},attrs:{},listeners:{},style:{setProperty(){}},
  setAttribute(k,v){this.attrs[k]=v;},addEventListener(k,fn){this.listeners[k]=fn;},append(...items){this.children.push(...items);},insertBefore(item){this.children.push(item);},replaceChildren(){this.children=[];},after(){},focus(){},remove(){},
  showModal(){this.open=true;},showPicker(){this.pickerOpened=true;},close(){this.open=false;this.listeners.close?.();},
  querySelector(selector){if(selector.startsWith('[data-'))return null;if(!selectors.has(selector))selectors.set(selector,node());return selectors.get(selector);}};}
 const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};
 globalThis.document={querySelector:selector=>dialogs.find(d=>d.open && d.className.includes(selector.slice(1)))||null,getElementById:get,createElement(tag){const item=node();if(tag==='section')bar=item;if(tag==='dialog')dialogs.push(item);return item;},documentElement:node(),body:{append(){}}};globalThis.localStorage=disk;
 const app={tool:'pen',penColor:'#d22f2f',penSize:3};
 const controls=initDrawingControls(app,{readAccess:()=>{reads++;return read();},pitch:feature=>pitches.push(feature)});
 return {app,controls,get,disk,pitches,get bar(){return bar;},get reads(){return reads;},get dialog(){return dialogs.at(-1);},setPro:value=>access=value,setRead:fn=>read=fn,
  openColor(value){bar.querySelector('.drawing-save-color').onclick();const hex=this.dialog.querySelector('.favorite-color-hex');if(value){hex.value=value;hex.oninput();}return this.dialog.querySelector('.favorite-color-save');},
  openSize(value){bar.querySelector('.drawing-save-size').onclick();const input=this.dialog.querySelector('.favorite-size-value');if(value!==undefined){input.value=String(value);input.oninput();}return this.dialog.querySelector('.favorite-size-save');},
  state:()=>createDrawingPreferences(disk).state,restore(){Object.assign(globalThis,old);}};
}

test('Free users choose colours before the second Save pitches Pro; upgrading saves the pending colour',async()=>{
 const h=ui();try{
  await h.controls.ready;
  let save=h.openColor('#a968e8');assert.equal(h.dialog.querySelector('.favorite-color-mixer').pickerOpened,true);assert.equal(h.pitches.length,0);
  await save.onclick();assert.equal(h.dialog.open,false);assert.equal(h.app.penColor,'#a968e8');assert.equal(h.state().favorites.length,1);
  save=h.openColor('#ffaa44');assert.equal(save.disabled,false);assert.equal(h.pitches.length,0);assert.equal(h.app.penColor,'#a968e8');
  await save.onclick();assert.deepEqual(h.pitches,['Favourite colours']);assert.equal(h.dialog.open,true);assert.deepEqual(h.state().favorites,['#a968e8']);assert.equal(h.app.penColor,'#a968e8');
  h.setPro(true);await save.onclick();assert.equal(h.dialog.open,false);assert.deepEqual(h.state().favorites,['#a968e8','#ffaa44']);assert.equal(h.app.penColor,'#ffaa44');
  for(const color of ['#112233','#223344','#334455','#445566','#556677','#667788','#778899'])await h.openColor(color).onclick();
  assert.equal(h.state().favorites.length,9);assert.equal(h.bar.querySelector('.drawing-favorite-colors').children.length,9);
  h.setPro(false);await h.controls.refreshAccess();assert.equal(h.bar.querySelector('.drawing-favorite-colors').children.length,1);assert.equal(h.state().favorites.length,9);
 }finally{h.restore();}
});

test('Free gets one custom size per tool; a second size pitches only on Save and Pro removes the old six-size cap',async()=>{
 const h=ui();try{
  await h.controls.ready;await h.openSize(2).onclick();assert.equal(h.app.penSize,2);assert(h.state().sizePresets.pen.includes(2));
  const save=h.openSize(4);assert.equal(h.pitches.length,0);await save.onclick();assert.deepEqual(h.pitches,['Favourite sizes']);assert.equal(h.dialog.open,true);assert.equal(h.app.penSize,2);assert(!h.state().sizePresets.pen.includes(4));
  h.dialog.querySelector('.settings-close').onclick();h.app.tool='arrow';h.controls.toolChanged('arrow');await h.openSize(8).onclick();assert(h.state().sizePresets.arrow.includes(8));assert.equal(h.pitches.length,1);
  h.setPro(true);h.app.tool='pen';h.controls.toolChanged('pen');for(const size of [4,5,7,8,9,10,11])await h.openSize(size).onclick();
  assert.equal(h.state().sizePresets.pen.length,11);assert.equal(h.bar.querySelector('.drawing-size-list').children.length,11);
  h.setPro(false);await h.controls.refreshAccess();assert.equal(h.bar.querySelector('.drawing-size-list').children.length,4);assert.equal(h.state().sizePresets.pen.length,11);
 }finally{h.restore();}
});

test('access failures do not grant extra favourites, and cancelled pickers do not change the active colour',async()=>{
 const h=ui();try{
  await h.controls.ready;await h.openColor('#a968e8').onclick();h.setRead(async()=>{throw Error('offline');});
  const save=h.openColor('#112233');await save.onclick();assert.deepEqual(h.pitches,['Favourite colours']);assert.deepEqual(h.state().favorites,['#a968e8']);
  h.dialog.querySelector('.settings-close').onclick();assert.equal(h.app.penColor,'#a968e8');
 }finally{h.restore();}
});

test('saving while access is checked cannot duplicate a favourite or commit after closing the picker',async()=>{
 const h=ui();try{
  await h.controls.ready;let resolve;h.setRead(()=>new Promise(r=>resolve=r));const save=h.openColor('#112233');
  const pending=save.onclick();await Promise.resolve();await save.onclick();h.dialog.querySelector('.settings-close').onclick();resolve(true);await pending;assert.equal(h.state().favorites.length,0);
  h.setRead(async()=>true);await h.openColor('#112233').onclick();assert.deepEqual(h.state().favorites,['#112233']);
 }finally{h.restore();}
});

test('quick choices update drawing controls and switching tools restores individual sizes',async()=>{
 const h=ui();try{
  await h.controls.ready;const blue=h.bar.querySelector('.drawing-color-list').children[1].children[0];blue.onclick();assert.equal(h.app.penColor,'#2563eb');assert.equal(h.get('pen-color').value,'#2563eb');
  h.get('pen-size').value='2.5';h.get('pen-size').listeners.input();assert.equal(h.app.penSize,2.5);await h.openSize(2.5).onclick();
  h.app.tool='arrow';h.controls.toolChanged('arrow');assert.equal(h.app.penSize,3);
  h.get('pen-size').value='8';h.get('pen-size').listeners.input();h.app.tool='pen';h.controls.toolChanged('pen');assert.equal(h.app.penSize,2.5);
  h.app.tool='arrow';h.controls.toolChanged('arrow');assert.equal(h.app.penSize,8);
 }finally{h.restore();}
});
