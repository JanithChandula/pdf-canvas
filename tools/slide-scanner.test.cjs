const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
function setup(cancel=false){
 const nodes=new Map(),messages=[],listeners=new Map();let playbackTime=14,busy=false,paused=false,restores=0;
 const basic=()=>({style:{},addEventListener(){},setAttribute(){},remove(){this.removed=true;},focus(){}});
 const get=selector=>{if(!nodes.has(selector))nodes.set(selector,{...basic(),value:'5',checkValidity:()=>true,reportValidity(){}});return nodes.get(selector);};
 const root={querySelector:get,addEventListener(){}};
 const video={duration:20,currentSrc:'blob:video',isConnected:true,muted:false,readyState:2,videoWidth:1280,videoHeight:720,
  get currentTime(){return playbackTime;},set currentTime(value){playbackTime=value;queueMicrotask(()=>{for(const fn of listeners.get('seeked')||[])fn();});},
  get paused(){return paused;},pause(){paused=true;},async play(){paused=false;},closest:()=>null,
  addEventListener(type,fn){const a=listeners.get(type)||[];a.push(fn);listeners.set(type,a);},removeEventListener(type,fn){listeners.set(type,(listeners.get(type)||[]).filter(f=>f!==fn));},
  getBoundingClientRect:()=>({x:0,y:0,width:800,height:450})};
 const ctx=vm.createContext({URL,document:{visibilityState:'visible',title:'Lecture',documentElement:{append(){}},addEventListener(){},createElement:tag=>tag==='canvas'?{getContext:()=>({drawImage(){}}),toDataURL:()=> 'data:image/png;base64,AA=='}:{...basic(),attachShadow:()=>root}},
  location:{href:'https://www.youtube.com/watch?v=lecture'},window:{addEventListener(){}},innerWidth:1000,innerHeight:800,
  AbortController,Date,setTimeout,clearTimeout,requestAnimationFrame:fn=>queueMicrotask(fn),
  chrome:{runtime:{async sendMessage(message){messages.push(message);if(message.type==='video-scan-start')return {ok:true,id:'scan',times:[.5,5],interval:5};
   if(message.type==='video-scan-frame'){if(cancel)get('.cancel').onclick();return {ok:true,count:1};}
   if(message.type==='video-scan-finish'){assert.equal(video.currentTime,14);assert.equal(video.paused,false);assert.equal(video.muted,false);}
   return {ok:true};}}}});
 vm.runInContext(fs.readFileSync('video/video-links.js','utf8'),ctx);
 vm.runInContext(fs.readFileSync('video/slide-scanner.js','utf8'),ctx);
 const button=basic();
 ctx.sidePDFSlideScanner.init({button,getVideo:()=>video,isPro:()=>true,isEnabled:()=>true,isBusy:()=>busy,setBusy:v=>busy=v,showUpgrade(){throw Error('Not expected');},hideControls:()=>()=>restores++,host:basic()});
 return {button,get,messages,video,get busy(){return busy;},get restores(){return restores;}};
}
test('scan restores playback time, mute and playing state before opening review',async()=>{
 const h=setup();h.button.onclick();await h.get('.start').onclick();
 assert.equal(h.video.currentTime,14);assert.equal(h.video.muted,false);assert.equal(h.video.paused,false);assert.equal(h.busy,false);assert.equal(h.restores,2);
 assert.equal(h.messages.at(-1).type,'video-scan-finish');
 assert.equal(h.messages.find(m=>m.type==='video-scan-start').sourceUrl,'https://www.youtube.com/watch?v=lecture');
});
test('cancel restores playback, deletes the scan and never opens a review',async()=>{
 const h=setup(true);h.button.onclick();await h.get('.start').onclick();
 assert.equal(h.video.currentTime,14);assert.equal(h.video.paused,false);assert.equal(h.video.muted,false);assert.equal(h.busy,false);
 assert.equal(h.messages.at(-1).type,'video-scan-cancel');assert(!h.messages.some(m=>m.type==='video-scan-finish'));
});
