import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {followVideoLink} from '../viewer/video-navigation.js';
import {buildSlidesPdf} from '../viewer/slide-export.js';
import {PDFDocument,PDFName,PDFArray,PDFDict,PDFString,decodePDFRawStream} from '../libs/pdf-lib.esm.min.js';

const shared=await readFile(new URL('../video/video-links.js',import.meta.url),'utf8');
const background=await readFile(new URL('../video/background.js',import.meta.url),'utf8');
const seeking=await readFile(new URL('../video/seek-video.js',import.meta.url),'utf8');
test('video identity ignores YouTube timestamp/playlist variations while preserving different videos and lectures',()=>{
 const {target}=globalThis.sidePDFVideoLinks;
 const variants=['https://www.youtube.com/watch?v=abc&t=65s&list=course','https://youtu.be/abc?t=1m5s','https://m.youtube.com/shorts/abc?t=65','https://www.youtube.com/embed/abc?start=65'];
 for(const url of variants){assert.equal(target(url).identity,'youtube:abc');assert.equal(target(url).time,65);}
 assert.notEqual(target('https://youtube.com/watch?v=other').identity,'youtube:abc');
 const lecture='https://www.udemy.com/course/course/learn/lecture/12345';
 assert.equal(target(lecture+'#t=65').identity,target(lecture+'#overview').identity);
 assert.notEqual(target(lecture+'#t=65').identity,target(lecture.replace('12345','99999')+'#t=65').identity);
 for(const url of ['javascript:alert(1)','file:///tmp/video.mp4','https://example.com/page','https://example.com/#t=999999999'])assert.equal(target(url),null);
});

test('captures resolve the playing video rather than a channel URL or unrelated canonical metadata',()=>{
 const api=globalThis.sidePDFVideoLinks;
 const player={querySelector:()=>({href:'https://www.youtube.com/watch?v=actualVideo1'})};
 const video={closest:selector=>selector==='.html5-video-player'?player:null};
 assert.equal(api.captureSource(video,{},'https://www.youtube.com/@JotLayer'),'https://www.youtube.com/watch?v=actualVideo1');
 const owner={getAttribute:key=>key==='video-id'?'newVideo123':null};
 assert.equal(api.captureSource({closest:()=>owner},{},'https://www.youtube.com/@JotLayer'),'https://www.youtube.com/watch?v=newVideo123');
 const canonical={querySelector:()=>({href:'https://www.youtube.com/watch?v=unrelated'})};
 assert.equal(api.captureSource({closest:()=>null},canonical,'https://www.youtube.com/watch?v=currentVideo'),'https://www.youtube.com/watch?v=currentVideo');
 assert.throws(()=>api.captureSource({closest:()=>null},canonical,'https://www.youtube.com/@JotLayer'),/watch page/);
 assert.equal(api.target('https://www.youtube.com/@JotLayer?t=30s'),null);
 assert.throws(()=>api.sourceAt('https://www.youtube.com/@JotLayer',30),/channel/);
});

function worker(tabs=[],receives=true){
 let listener,next=100;const created=[],updates=[],focused=[],messages=[],reloaded=[];
 const chrome={runtime:{getURL:p=>'chrome-extension://test/'+p,onMessage:{addListener:fn=>listener=fn}},
  tabs:{async query(){return tabs;},async create(options){const tab={id:next++,windowId:1,...options};tabs.push(tab);created.push(options);return tab;},async update(id,options){updates.push({id,...options});Object.assign(tabs.find(t=>t.id===id),options);},async sendMessage(id,message){messages.push({id,...message});if(!receives)throw Error('No receiver');return message.type==='sidepdf-video-source'?{ok:true,url:tabs.find(t=>t.id===id).videoSourceUrl}:{ok:true};},async reload(id){reloaded.push(id);}},windows:{async update(id,options){focused.push({id,...options});}}};
 const ctx=vm.createContext({URL,chrome});vm.runInContext(shared,ctx);vm.runInContext(background,ctx);
 const sender={url:'chrome-extension://test/viewer/viewer.html?file=course',tab:{id:1,windowId:1}};
 const send=(url,from=sender)=>new Promise(resolve=>listener({type:'video-open-source',url},from,resolve));
 return {send,tabs,created,updates,focused,messages,reloaded};
}
test('clicking a timestamp seeks/focuses the matching open video without opening or reloading a tab',async()=>{
 const h=worker([{id:11,windowId:1,url:'https://youtube.com/watch?v=other'},{id:12,windowId:2,url:'https://youtu.be/abc?t=1'},{id:13,windowId:1,url:'https://www.youtube.com/watch?v=abc&list=course'}]);
 const reply=await h.send('https://www.youtube.com/watch?v=abc&t=155s');
 assert.equal(reply.ok,true);assert.equal(reply.reused,true);assert.equal(reply.tabId,13);
 assert.equal(h.created.length,0);assert.equal(h.reloaded.length,0);assert.equal(h.updates[0].url,undefined);assert.equal(h.messages[0].id,13);assert.equal(h.messages[0].type,'sidepdf-seek-video');assert.equal(h.focused[0].id,1);
});
test('missing receivers reuse the same Udemy tab; concurrent clicks create at most one tab',async()=>{
 const url='https://www.udemy.com/course/course/learn/lecture/12345';
 const old=worker([{id:12,windowId:1,url:url+'#overview'}],false);
 assert.equal((await old.send(url+'#t=65')).reused,true);assert.equal(old.created.length,0);assert.equal(old.updates[0].url,url+'#t=65');assert.deepEqual(old.reloaded,[12]);
 const h=worker();await Promise.all([h.send('https://youtube.com/watch?v=abc&t=10s'),h.send('https://youtube.com/watch?v=abc&t=20s')]);
 assert.equal(h.created.length,1);assert.equal(h.messages.length,1);assert(h.messages[0].url.includes('t=20s'));
});
test('a video tab that is still loading is reused via pendingUrl',async()=>{
 const h=worker([{id:15,windowId:1,url:'about:blank',pendingUrl:'https://youtube.com/watch?v=abc&t=5s'}],false);
 const reply=await h.send('https://youtube.com/watch?v=abc&t=30s');assert.equal(reply.ok,true);assert.equal(reply.reused,true);assert.equal(h.created.length,0);assert.equal(h.updates[0].id,15);
});
test('a featured video playing on a channel page is reused by its actual watch identity',async()=>{
 const h=worker([{id:18,windowId:1,url:'https://www.youtube.com/@JotLayer',videoSourceUrl:'https://www.youtube.com/watch?v=abc'}]);
 const reply=await h.send('https://www.youtube.com/watch?v=abc&t=30s');assert.equal(reply.reused,true);assert.equal(h.created.length,0);assert.equal(h.messages[0].type,'sidepdf-video-source');assert.equal(h.messages[1].type,'sidepdf-seek-video');
});
test('source navigation rejects webpage senders and unsafe URLs',async()=>{
 const h=worker();assert.equal((await h.send('https://youtube.com/watch?v=abc&t=20s',{url:'https://untrusted.test',tab:{id:8}})).ok,false);
 assert.equal((await h.send('javascript:alert(1)')).ok,false);assert.equal(h.created.length,0);assert.equal(h.updates.length,0);
});

function seeker({ready=true,url='https://www.youtube.com/watch?v=abc',videoId}={}){
 let listener,observer;const timers=new Map();let next=0;
 const video={readyState:ready?1:0,duration:300,currentTime:0,clientWidth:900,clientHeight:500,closest:()=>videoId?{getAttribute:()=>videoId}:null};
 let visible=true;
 const ctx=vm.createContext({URL,location:{href:url},document:{documentElement:{},querySelectorAll:()=>visible?[video]:[]},window:{addEventListener(){}},
  chrome:{runtime:{id:'test',onMessage:{addListener:fn=>listener=fn}}},
  setInterval(fn){timers.set(++next,fn);return next;},clearInterval:id=>timers.delete(id),
  MutationObserver:class{constructor(fn){observer=this;this.fn=fn;}observe(){}disconnect(){this.stopped=true;}}});
 vm.runInContext(shared,ctx);vm.runInContext(seeking,ctx);
 return {video,ctx,timers,showVideo:value=>visible=value,get observer(){return observer;},send(url,id='test'){let reply;listener({type:'sidepdf-seek-video',url},{id},result=>reply=result);return reply;},tick(){for(const fn of [...timers.values()])fn();}};
}
test('video seeking works with capture disabled, waits for metadata, and never seeks a different video',()=>{
 const h=seeker({ready:false});assert.equal(h.send('https://youtube.com/watch?v=abc&t=155s').pending,true);
 assert.equal(h.video.currentTime,0);h.video.readyState=1;h.tick();assert.equal(h.video.currentTime,155);assert.equal(h.timers.size,0);assert.equal(h.observer.stopped,true);
 assert.equal(h.send('https://youtube.com/watch?v=other&t=20s').ok,false);assert.equal(h.video.currentTime,155);
 assert.equal(h.send('https://youtube.com/watch?v=abc&t=20s','untrusted'),undefined);assert.equal(h.video.currentTime,155);
 const opened=seeker({url:'https://www.udemy.com/course/course/learn/lecture/12345#t=65'});assert.equal(opened.video.currentTime,65);
 const changed=seeker({ready:false});changed.send('https://youtube.com/watch?v=abc&t=20s');changed.ctx.location.href='https://youtube.com/watch?v=other';changed.video.readyState=1;changed.tick();assert.equal(changed.video.currentTime,0);assert.equal(changed.timers.size,0);
 const channel=seeker({url:'https://www.youtube.com/@JotLayer',videoId:'abc'});assert.equal(channel.send('https://youtube.com/watch?v=abc&t=30s').ok,true);assert.equal(channel.video.currentTime,30);
 const delayed=seeker();delayed.showVideo(false);assert.equal(delayed.send('https://youtube.com/watch?v=abc&t=30s').pending,true);delayed.showVideo(true);delayed.tick();assert.equal(delayed.video.currentTime,30);assert.equal(delayed.timers.size,0);
});

test('timestamp clicks request tab reuse; ordinary links and explicit new-tab modifier clicks keep native behavior',async()=>{
 const old=globalThis.chrome,calls=[];globalThis.chrome={runtime:{async sendMessage(m){calls.push(m);return {ok:true};}}};
 try{
  let prevented=0;const event={preventDefault(){prevented++;}};
  followVideoLink(event,'https://youtube.com/watch?v=abc&t=65s');await Promise.resolve();assert.equal(prevented,1);assert.equal(calls.length,1);assert.equal(calls[0].type,'video-open-source');
  followVideoLink(event,'https://example.com/reading');followVideoLink({...event,ctrlKey:true},'https://youtube.com/watch?v=abc&t=65s');assert.equal(prevented,1);assert.equal(calls.length,1);
 }finally{globalThis.chrome=old;}
});

test('slide exports show a compact timestamp and native link over only that label, without printed URLs',async()=>{
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aY1EAAAAASUVORK5CYII=','base64');
 const bytes=await buildSlidesPdf([{time:155,url:'https://youtube.com/watch?v=abc',blob:new Blob([png],{type:'image/png'})}],'Course');
 const pdf=await PDFDocument.load(bytes),page=pdf.getPage(0),annots=page.node.lookup(PDFName.of('Annots'),PDFArray);
 assert.equal(annots.size(),1);const link=pdf.context.lookup(annots.get(0),PDFDict);
 assert.equal(link.lookup(PDFName.of('A'),PDFDict).lookup(PDFName.of('URI'),PDFString).decodeText(),'https://youtube.com/watch?v=abc&t=155s');
 const rect=link.lookup(PDFName.of('Rect'),PDFArray).asArray().map(v=>v.asNumber());assert(rect[2]-rect[0]<25);assert(rect[3]-rect[1]<=12);
 const streams=page.node.Contents(),text=Array.from({length:streams.size()},(_,i)=>new TextDecoder().decode(decodePDFRawStream(pdf.context.lookup(streams.get(i))).decode())).join('\n');
 assert(text.includes('323A3335')); // printed 2:35, encoded as Helvetica bytes
 assert(!text.includes(Buffer.from('https://').toString('hex').toUpperCase()));
});
