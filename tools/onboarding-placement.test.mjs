import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source=await readFile(new URL('../viewer/onboarding.js',import.meta.url),'utf8');
const placeStart=source.indexOf('  function placeCard(');
const position=source.slice(source.indexOf('  function positionFor(step)'),placeStart);
function setup(target){
 const classes=new Set(),placed=[],spot={style:{}};
 const ctx=vm.createContext({spot,catcher:{classList:{add:name=>classes.add(name),remove:name=>classes.delete(name)}},placeCard:rect=>placed.push(rect)});
 vm.runInContext(position,ctx);
 ctx.positionFor({target:()=>target});
 return {classes,placed,spot};
}
test('hidden View-mode targets cannot anchor a tooltip at a zero-sized viewport origin',()=>{
 let scrolled=false;
 const h=setup({getBoundingClientRect:()=>({left:0,top:0,width:0,height:0}),scrollIntoView(){scrolled=true;}});
 assert.equal(scrolled,false);assert.deepEqual(h.placed,[null]);
 assert.equal(h.spot.style.display,'none');assert(h.classes.has('dim'));
});
test('revealed page controls are scrolled into view before the spotlight and pointer are positioned',()=>{
 let visible=false;
 const offscreen={top:1000,left:450,width:40,height:24},onscreen={top:600,left:450,width:40,height:24};
 const h=setup({getBoundingClientRect:()=>visible?onscreen:offscreen,scrollIntoView(options){
  assert.equal(options.behavior,'instant');assert.equal(options.block,'nearest');visible=true;
 }});
 assert.equal(h.placed[0],onscreen);assert.equal(h.spot.style.top,'594px');
 assert.equal(h.spot.style.left,'444px');assert.equal(h.spot.style.width,'52px');
 assert.equal(h.classes.has('dim'),false);
});
test('the pinning card sits at the top right and the following card returns to the center',()=>{
 const card={offsetWidth:392,offsetHeight:240,style:{}},arrow={style:{}};
 const ctx=vm.createContext({card,arrow,window:{innerWidth:1000,innerHeight:800}});
 vm.runInContext(source.slice(placeStart,source.indexOf('  // Drop the gate step')),ctx);
 ctx.placeCard(null,'top-right');
 assert.deepEqual(card.style,{top:'12px',left:'596px'});
 assert.equal(arrow.style.display,'none');
 ctx.placeCard(null);
 assert.deepEqual(card.style,{top:'280px',left:'304px'});
});
