const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
test('clicking ruled column creates one aligned editable note, reuses it and preserves its text',()=>{
 const src=fs.readFileSync('viewer/annotations.js','utf8');
 const fn=src.slice(src.indexOf('function focusRuledNote('),src.indexOf('function createNote(pv'));
 let focused=0,saves=0,rebuilds=0;
 const notes=[],undo=[];
 const text={focus(){focused++;}};
 const el={classList:{add(){}},querySelector(){return text;}};
 const app={pageData:()=>({mL:0,notes}),scale:1,penColor:'#123456',pushUndo:o=>undo.push(o),setTool(tool){this.tool=tool;},scheduleSave(){saves++;}};
 const pv={baseW:720,viewport:{},noteLayer:{querySelector(){return el;}}};
 const c=vm.createContext({
  NOTE_LINE_HEIGHT:1.25,NOTE_BASELINE:.92,uid:()=> 'ruled-note',r2:n=>Math.round(n*100)/100,
  pageData:()=>({mL:0,notes}),rebuildNotes:()=>rebuilds++,setActiveNote(){},
  cssToPdf:(_vp,x,y)=>[x,450-y],document:{createRange:()=>({selectNodeContents(){},collapse(){}})},
  window:{getSelection:()=>({removeAllRanges(){},addRange(){}})},
 });
 vm.runInContext(fn,c);
 const hit={region:'right',x:736,y:32,width:508,spacing:20,line:0};
 c.focusRuledNote(pv,app,hit);
 assert.equal(notes.length,1);assert.equal(notes[0].w,508);assert.equal(notes[0].lineStep,20);
 assert.equal(notes[0].x,736);assert.equal(notes[0].y,434.13);
 assert.equal(app.tool,'text');assert.equal(undo.length,1);
 notes[0].text='First line\nSecond line';
 c.focusRuledNote(pv,app,{...hit,line:4,y:112});
 assert.equal(notes.length,1);assert.equal(notes[0].text,'First line\nSecond line');
 assert.equal(rebuilds,1);assert.equal(focused,2);assert.equal(saves,2);
});
