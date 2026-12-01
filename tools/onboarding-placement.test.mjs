import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source=await readFile(new URL('../viewer/onboarding.js',import.meta.url),'utf8');
const position=source.slice(source.indexOf('  function positionFor(step)'),source.indexOf('  function placeCard(r)'));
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
