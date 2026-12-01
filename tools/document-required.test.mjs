import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {showDocumentRequired} from '../viewer/project-ui.js';

const source=await readFile(new URL('../viewer/viewer.js',import.meta.url),'utf8');
test('editing tools prompt before changing tool/mode without a PDF, then work after opening one',()=>{
  const prompts=[],changes=[],app={pdf:null,mode:'view',tool:'pan',drawingControls:{toolChanged:tool=>changes.push(tool)}};
  const node={classList:{toggle(){}},setAttribute(){}};
  const ctx=vm.createContext({app,$:()=>node,showDocumentRequired:feature=>prompts.push(feature),commitActiveNote(){},document:{fullscreenEnabled:true,querySelectorAll:()=>[],body:{className:'',classList:{add(){}}}}});
  vm.runInContext(source.slice(source.indexOf('function setTool('),source.indexOf('/**\n * Report layout damage')),ctx);
  for(const tool of ['pan','pen','arrow','box','highlight','text','link','eraser'])ctx.setTool(tool);
  assert.equal(prompts.length,8);assert.equal(app.tool,'pan');assert.equal(app.mode,'view');assert.equal(changes.length,0);
  app.pdf={};ctx.setTool('box');assert.equal(app.tool,'box');assert.equal(app.mode,'edit');assert.deepEqual(changes,['box']);
});

test('Edit and Add image toolbar buttons prompt without opening an image picker',()=>{
  const prompts=[],nodes=new Map(),app={pdf:null,mode:'view'};let modeChanges=0;
  const get=id=>{
    if(!nodes.has(id))nodes.set(id,{onclick:null,listeners:{},clicks:0,addEventListener(type,fn){this.listeners[type]=fn;},click(){this.clicks++;},classList:{add(){}}});
    return nodes.get(id);
  };
  const noop=()=>{};
  const ctx=vm.createContext({app,$:get,setMode(){modeChanges++;},showDocumentRequired:f=>prompts.push(f),
    document:{fullscreenEnabled:false,addEventListener:noop,body:{classList:{add:noop}}},window:{},viewerContainer:{addEventListener:noop},
    initDrawingControls:()=>({}),wireCreatePdf:noop,saveProject:noop,undo:noop,openRatingManually:noop,savePdf:noop,onScroll:noop});
  vm.runInContext(source.slice(source.indexOf('function wireToolbar()'),source.indexOf('function setTool(')),ctx);ctx.wireToolbar();
  get('mode-edit').onclick();get('btn-add-image').listeners.click();
  assert.deepEqual(prompts,['Editing','Editing']);assert.equal(modeChanges,0);assert.equal(get('image-input').clicks,0);
  app.pdf={};get('mode-edit').onclick();get('btn-add-image').listeners.click();
  assert.equal(modeChanges,2);assert.equal(get('image-input').clicks,1);
});

test('Undo and Save prompt without a PDF and leave document state untouched',async()=>{
  const prompts=[],app={pdf:null,undoStack:[{type:'keep'}]};
  const ctx=vm.createContext({app,videoNotebook:null,showDocumentRequired:f=>prompts.push(f)});
  vm.runInContext(source.slice(source.indexOf('function undo()'),source.indexOf('// ------------------------------------------------------------- autosave')),ctx);
  vm.runInContext(source.slice(source.indexOf('async function savePdf()'),source.lastIndexOf('main();')).replaceAll('import.meta.url',"'file:///viewer/viewer.js'"),ctx);
  ctx.undo();await ctx.savePdf();assert.deepEqual(prompts,['Editing','Saving']);assert.equal(app.undoStack.length,1);
});

test('document prompt offers the PDF picker and avoids stacking duplicate prompts',()=>{
  const oldDocument=globalThis.document,nodes=new Map();let dialog,opened=0,focused=0;
  const get=selector=>{
    if(!nodes.has(selector))nodes.set(selector,{focus(){focused++;}});return nodes.get(selector);
  };
  globalThis.document={querySelector:()=>dialog||null,getElementById:()=>({click(){opened++;}}),body:{append(d){dialog=d;}},
    createElement:()=>({className:'',setAttribute(){},querySelector:get,addEventListener(){},showModal(){this.shown=true;},close(){this.closed=true;}})};
  try{
    showDocumentRequired('Editing');assert.equal(dialog.shown,true);assert.match(get('p').textContent,/editing and annotating/);
    showDocumentRequired('Editing');assert.equal(focused,1);
    get('.document-open').onclick();assert.equal(opened,1);assert.equal(dialog.closed,true);
  }finally{globalThis.document=oldDocument;}
});
