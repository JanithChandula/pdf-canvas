import {test} from 'node:test';
import assert from 'node:assert/strict';
import {linkInputUrl,linkRectAtPoint,renderCustomLinks} from '../viewer/link-tool.js';
import {PDFDocument,PDFName,PDFDict,PDFArray,PDFString,degrees,decodePDFRawStream} from '../libs/pdf-lib.esm.min.js';
import {linkText,linkTextMetrics,fitLinkText,linkTextHitRect} from '../viewer/link-appearance.js';
import {readFile} from 'node:fs/promises';
import {encodeProject,decodeProject} from '../viewer/project-file.js';

test('link entry accepts website/email/phone addresses and normalizes bare domains safely',()=>{
  assert.equal(linkInputUrl(' example.com/docs '),'https://example.com/docs');
  assert.equal(linkInputUrl('https://example.com/a?b=1'),'https://example.com/a?b=1');
  assert.equal(linkInputUrl('mailto:hello@example.com'),'mailto:hello@example.com');
  assert.equal(linkInputUrl('tel:+94112223333'),'tel:+94112223333');
  for(const value of ['javascript:alert(1)','data:text/html,hello','file:///a.pdf','bad address','https://',''])assert.equal(linkInputUrl(value),null);
});
test('a link click maps to the same PDF position at different zoom levels and accounts for the left margin',()=>{
  const viewport={scale:1,convertToPdfPoint:(x,y)=>[x-50,800-y]};
  const zoomed={scale:2,convertToPdfPoint:(x,y)=>[(x-100)/2,800-y/2]};
  const rect=[20,710,250,730];
  assert.deepEqual(linkRectAtPoint(viewport,70,80,{width:300,height:400}),rect);
  assert.deepEqual(linkRectAtPoint(zoomed,140,160,{width:600,height:800}),rect);
});
test('a link click near a rotated page edge keeps the label inside the page',()=>{
  const rotated={scale:1,convertToPdfPoint:(x,y)=>[y,x-100]};
  assert.deepEqual(linkRectAtPoint(rotated,398,298,{width:400,height:300}),[280,204,300,300]);
  assert.equal(linkRectAtPoint(rotated,0,0,{width:0,height:300}),null);
});
test('custom links render on inserted blank pages using the margin-shifted viewport',()=>{
  const oldDocument=globalThis.document,frames=[];
  globalThis.document={createElement:()=>({style:{},children:[],append(child){this.children.push(child);},setAttribute(){},addEventListener(){}})};
  try{
    const pv={key:'bblank',rendered:true,viewport:{convertToViewportPoint:(x,y)=>[x+100,800-y]},customLinkLayer:{replaceChildren(){frames.length=0;},append(a){frames.push(a);}}};
    const app={doc:{pages:{bblank:{links:[{id:'one',url:'https://example.com/',rect:[20,700,120,720]}]}}}};
    renderCustomLinks(pv,app);assert.equal(frames.length,1);let anchor=frames[0].children[0];
    assert.equal(anchor.href,'https://example.com/');assert.equal(frames[0].style.left,'120px');assert.equal(frames[0].style.top,'80px');assert.equal(anchor.target,'_blank');
    assert.equal(anchor.style.width,undefined);assert.equal(anchor.style.height,undefined); // text sizes the click target
    assert.equal(anchor.children[0].textContent,'https://example.com/');
    app.doc.pages.bblank.links[0].label='Open course';renderCustomLinks(pv,app);
    anchor=frames[0].children[0];assert.equal(anchor.children[0].textContent,'Open course');assert.equal(anchor.style.fontSize,'12px');
    pv.rendered=false;renderCustomLinks(pv,app);assert.equal(frames.length,0);
  }finally{globalThis.document=oldDocument;}
});
test('portable projects preserve editable links and reject unsafe addresses/invalid rectangles',async()=>{
  const pdf=await PDFDocument.create();pdf.addPage();const bytes=await pdf.save();
  const link={id:'one',url:'https://example.com/',label:'Open course',rect:[10,20,100,50]};
  const input={pdf:bytes,name:'Links.pdf',doc:{pages:{'1':{links:[link]}}},imageBlob:async()=>null};
  const restored=await decodeProject(await encodeProject(input));assert.deepEqual(restored.doc.pages['1'].links,[link]);
  for(const invalid of [{...link,label:{}},{...link,label:'x'.repeat(2049)},{...link,url:'javascript:alert(1)'},{...link,rect:[10,20,10,50]},{...link,rect:[10,20]}]){
    input.doc.pages['1'].links=[invalid];await assert.rejects(decodeProject(await encodeProject(input)),/Invalid project link/);
  }
});
test('export creates native links, preserves original links and places links on rotated/margin/blank pages',async()=>{
  const source=await PDFDocument.create();const original=source.addPage([200,300]);original.setRotation(degrees(90));original.setCropBox(10,20,180,260);
  original.node.addAnnot(source.context.register(source.context.obj({Type:'Annot',Subtype:'Link',Rect:[20,30,60,50],A:{S:'URI',URI:PDFString.of('https://original.example/')}})));
  const oldSelf=globalThis.self,oldFetch=globalThis.fetch;let result;globalThis.self={postMessage:r=>result=r};
  globalThis.fetch=async url=>new Response(await readFile(url));
  try{
    await import('../viewer/export-worker.js');
    const pages=[{pageIndex:0,mL:1,mR:0,strokes:[],images:[],links:[{url:'https://example.com/one',rect:[20,-100,60,-50]},{url:'javascript:alert(1)',rect:[10,20,50,60]}]},
      {pageIndex:1,strokes:[],images:[],links:[{url:'mailto:hello@example.com',rect:[10,20,100,50]}]}];
    await self.onmessage({data:{bytes:(await source.save()).buffer,pages,blanks:[{index:1,w:200,h:300}]}});
    assert.equal(result.ok,true,result.error);const saved=await PDFDocument.load(result.bytes);
    const links=saved.getPages().map(page=>{
      const annots=page.node.lookup(PDFName.of('Annots'),PDFArray);
      return Array.from({length:annots.size()},(_,i)=>saved.context.lookup(annots.get(i),PDFDict));
    });
    assert.equal(links[0].length,2);assert.equal(links[1].length,1);
    assert.equal(links[0][0].lookup(PDFName.of('A'),PDFDict).lookup(PDFName.of('URI'),PDFString).decodeText(),'https://original.example/');
    assert.equal(links[0][1].lookup(PDFName.of('A'),PDFDict).lookup(PDFName.of('URI'),PDFString).decodeText(),'https://example.com/one');
    const hit=links[0][1].lookup(PDFName.of('Rect'),PDFArray).asArray().map(v=>v.asNumber());
    assert(hit[0]>20 && hit[1]>-100 && hit[2]<60 && hit[3]<-50); // no click target outside the label
    assert.equal(links[1][0].lookup(PDFName.of('A'),PDFDict).lookup(PDFName.of('URI'),PDFString).decodeText(),'mailto:hello@example.com');
    for(const page of saved.getPages()){
      const streams=page.node.Contents();
      const content=Array.from({length:streams.size()},(_,i)=>new TextDecoder().decode(decodePDFRawStream(saved.context.lookup(streams.get(i))).decode())).join('\n');
      assert.match(content,/<[A-Fa-f0-9]+> Tj/); // visible text is drawn, not just an invisible annotation
      assert.match(content,/0\.1450980392156863 0\.38823529411764707 0\.9215686274509803 rg/);
      assert.match(content,/\nl\n| l\n/); // underline path
    }
  }finally{globalThis.self=oldSelf;globalThis.fetch=oldFetch;}
});

test('PDF click bounds follow the visible label at every rotation and stay inside the placement box',()=>{
  const rect=[10,20,210,120];
  for(const rot of [0,90,180,270]){
    const hit=linkTextHitRect(rect,rot,30);
    assert(hit[0]>rect[0] && hit[1]>rect[1] && hit[2]<rect[2] && hit[3]<rect[3]);
    const width=rot%180?hit[3]-hit[1]:hit[2]-hit[0],height=rot%180?hit[2]-hit[0]:hit[3]-hit[1];
    assert(Math.abs(width-30)<1e-9);assert(Math.abs(height-14.4)<1e-9);
  }
  assert.deepEqual(linkTextHitRect(rect,0,30).map(v=>Math.round(v*10)/10),[12,62.8,42,77.2]);
  assert.deepEqual(linkTextHitRect(rect,90,30).map(v=>Math.round(v*10)/10),[102.8,22,117.2,52]);
  assert.equal(linkTextHitRect(rect,0,0),null);
});

test('labels default to the URL for older links and truncate to fit without spilling out of the area',()=>{
  assert.equal(linkText({url:'https://example.com/'}),'https://example.com/');
  assert.equal(linkText({url:'https://example.com/',label:' Open course '}),'Open course');
  const measure=text=>Array.from(text).length*6;
  assert.equal(fitLinkText('Open course',36,measure),'Open …');
  assert.equal(fitLinkText('Open',36,measure),'Open');
  assert.equal(fitLinkText('Long URL',3,measure),'');
  for(const height of [6,20,100]){const metrics=linkTextMetrics(80,height);assert(metrics.size>0 && metrics.size<=12);assert(metrics.baseline<height);assert(metrics.maxWidth<80);}
});
