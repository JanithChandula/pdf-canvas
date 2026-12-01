import {test} from 'node:test';
import assert from 'node:assert/strict';
import {safePdfLinkUrl,pdfLinkBounds,pdfLinkDestination,renderPdfLinks,clearPdfLinks} from '../viewer/pdf-links.js';

test('web/email links stay clickable while executable or malformed URLs are rejected',()=>{
 for(const url of ['https://example.com/path?a=1','http://example.com/','mailto:hello@example.com','tel:+94112223333'])assert.equal(safePdfLinkUrl(url),url);
 for(const url of ['javascript:alert(1)','data:text/html,hello','file:///tmp/test','https://','/relative',null])assert.equal(safePdfLinkUrl(url),null);
});
test('PDF rectangles convert with viewport scale/rotation and ignore invalid geometry',()=>{
 const normal={convertToViewportPoint:(x,y)=>[2*x,2*(800-y)]};
 assert.deepEqual(pdfLinkBounds([20,700,120,720],normal),{left:40,top:160,width:200,height:40});
 const rotated={convertToViewportPoint:(x,y)=>[y,x]};
 assert.deepEqual(pdfLinkBounds([20,700,120,720],rotated),{left:700,top:20,width:20,height:100});
 for(const rect of [[1,2,1,3],[1,2,3],[NaN,2,3,4],null])assert.equal(pdfLinkBounds(rect,normal),null);
});
test('internal destinations use source page identity after page inserts/removals and resolve heading offsets',async()=>{
 const viewport={convertToViewportPoint:(x,y)=>[x,2*(800-y)]};
 const pages=[{num:1,page:{pageNumber:1},pdfViewport:viewport},{num:2,blank:{}},{num:3,page:{pageNumber:3},pdfViewport:viewport}];
 const pdf={getDestination:async()=>[{num:99,gen:0},{name:'XYZ'},0,650,null],getPageIndex:async()=>2};
 assert.deepEqual(await pdfLinkDestination(pdf,'chapter-three',pages),{page:3,within:300});
 assert.deepEqual(await pdfLinkDestination(pdf,[2,{name:'FitH'},700],pages),{page:3,within:200});
 assert.equal(await pdfLinkDestination(pdf,[1,{name:'Fit'}],pages),null); // removed source page
 assert.equal(await pdfLinkDestination(pdf,[null],pages),null);
});
function harness(annotations){
 const links=[],doc=globalThis.document;
 globalThis.document={createElement(){return {style:{},attrs:{},events:{},setAttribute(k,v){this.attrs[k]=v;},addEventListener(k,fn){(this.events[k]||=[]).push(fn);}};}};
 const pv={page:{async getAnnotations(){return annotations;}},pdfViewport:{convertToViewportPoint:(x,y)=>[x,y]},linkLayer:{replaceChildren(){links.length=0;},append(link){links.push(link);}}};
 return {pv,links,restore(){globalThis.document=doc;}};
}
test('link layer exposes real anchors, secure new-tab targets, internal navigation, and keyboard labels',async()=>{
 const h=harness([{subtype:'Link',rect:[10,20,100,40],url:'https://example.com/'},{subtype:'Link',rect:[10,50,100,70],dest:'chapter-two'},
  {subtype:'Link',rect:[10,80,100,100],action:'NextPage'},
  {subtype:'Link',rect:[10,100,100,120],url:'javascript:alert(1)'},{subtype:'Link',rect:[10,130,100,150],url:'https://example.com/',annotationFlags:2}]);
 try{
  let navigated,action;await renderPdfLinks(h.pv,{isCurrent:()=>true,navigate:dest=>navigated=dest,action:name=>action=name});
  assert.equal(h.links.length,3);const external=h.links[0];assert.equal(external.href,'https://example.com/');assert.equal(external.target,'_blank');assert.equal(external.rel,'noopener noreferrer');assert.equal(external.style.left,'10px');assert.equal(external.attrs['aria-label'],'Open https://example.com/');
  let prevented=false;h.links[1].events.click[0]({preventDefault(){prevented=true;}});assert.equal(navigated,'chapter-two');assert.equal(prevented,true);
  h.links[2].events.click[0]({preventDefault(){}});assert.equal(action,'NextPage');
  let stopped=false;external.events.pointerdown[0]({stopPropagation(){stopped=true;}});assert.equal(stopped,true);
 }finally{h.restore();}
});
test('links from stale renders never reappear after zoom or page teardown',async()=>{
 const h=harness([]);try{
  let resolve;h.pv.page.getAnnotations=()=>new Promise(r=>resolve=r);
  const pending=renderPdfLinks(h.pv,{isCurrent:()=>true});clearPdfLinks(h.pv);
  resolve([{subtype:'Link',rect:[0,0,20,20],url:'https://example.com/'}]);await pending;assert.equal(h.links.length,0);
  h.pv.page.getAnnotations=async()=>[{subtype:'Link',rect:[0,0,20,20],url:'https://example.com/'}];
  await renderPdfLinks(h.pv,{isCurrent:()=>false});assert.equal(h.links.length,0);
 }finally{h.restore();}
});
