const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
function setup(hostname,pro=true,{width=1000,height=800,anchor={right:800,top:0,bottom:32},videoWidth=800,videoHeight=450,preview=false,decorative=false}={}){
 const timers=[],messages=[],events={};let access=true,bar=true;
 const node=()=>({style:{},dataset:{},attrs:{},focus(){},showPopover(){this.popoverOpen=true;},remove(){this.removed=true;},addEventListener(){},setAttribute(k,v){this.attrs[k]=v;},getAttribute(k){return this.attrs[k] ?? null;},removeAttribute(k){delete this.attrs[k];},getBoundingClientRect:()=>anchor,append(child){child.parentElement=this;},prepend(child){child.parentElement=this;}});
 const button={...node(),title:'Capture'},intro={...node(),hidden:true,querySelector:()=>node()};
 const badge={hidden:true};let upgrade;
 const shadow={append:panel=>{upgrade=panel;},querySelector:s=>s==='button'?button:s==='.status'?node():s==='.intro'?intro:s==='.pro-badge'?badge:['.video-upgrade','.udemy-capture-help'].includes(s)&&upgrade?.className.includes(s.slice(1))&&!upgrade.removed?upgrade:null};
 const host={...node(),attachShadow:()=>shadow};
 const controls=node(),chrome=node(),classes=new Set();
 const player={...node(),querySelector:s=>s==='.ytp-right-controls'?(bar?controls:null):chrome,classList:{contains:v=>classes.has(v)}};
 const video={videoWidth:1280,videoHeight:720,clientWidth:videoWidth,clientHeight:videoHeight,loop:decorative,muted:decorative,controls:false,closest:selector=>selector.includes('ytd-miniplayer')?(preview?player:null):selector==='.html5-video-player'?player:null,getBoundingClientRect:()=>({left:0,top:0,right:videoWidth,bottom:videoHeight,width:videoWidth,height:videoHeight})};
 const root=node();let claims=0;
 const panel=()=>{const nodes=new Map();return {...node(),querySelector(s){if(!nodes.has(s))nodes.set(s,node());return nodes.get(s);}};};
 const ctx={URL,navigator:{userAgent:'Chrome/140.0.0.0'},document:{documentElement:root,visibilityState:'visible',createElement:tag=>tag==='div'?host:tag==='aside'?panel():tag==='canvas'?{getContext:()=>({drawImage(){}}),toDataURL:()=> 'data:image/png;base64,AA=='}:node(),querySelectorAll:()=>[video],addEventListener(type,fn){events[type]=fn;}},location:{hostname,href:'https://'+hostname+(hostname.includes('youtube.com')?'/watch?v=lecture':hostname.includes('linkedin.com')?'/learning/course/video':'/lecture')},innerWidth:width,innerHeight:height,
  window:{addEventListener(){}},getComputedStyle:()=>({visibility:'visible',opacity:'1'}),Date,
  requestAnimationFrame:fn=>fn(),setInterval(fn){timers.push(fn);},clearInterval(){},chrome:{runtime:{getURL:path=>'chrome-extension://test/'+path,async sendMessage(m){messages.push(m);if(['notebook-sample-open','account-upgrade','account-checkout-return'].includes(m.type))return {ok:true};if(m.type==='video-settings-get')return {enabled:pro && access,pro};if(m.type==='video-capture')return {ok:true,notebookId:'test'};claims++;return {show:true};}}}};
 vm.createContext(ctx);vm.runInContext(fs.readFileSync('video/upgrade-attribution.js','utf8'),ctx);
 vm.runInContext(fs.readFileSync('video/video-links.js','utf8'),ctx);
 vm.runInContext(fs.readFileSync('video/video-sites.js','utf8'),ctx);
 vm.runInContext(fs.readFileSync('video/capture.js','utf8'),ctx);
 return {location:ctx.location,document:ctx.document,events,setPro:value=>pro=value,messages,host,root,controls,classes,timers,button,badge,get upgrade(){return upgrade;},get claims(){return claims;},setBar:v=>bar=v,setAccess:v=>access=v};
}
test('YouTube capture mounts in playback controls, follows rebuilt controls and never floats on YouTube',async()=>{
 const h=setup('www.youtube.com');await new Promise(setImmediate);
 assert.equal(h.host.parentElement,h.controls);assert.equal(h.host.style.display,'inline-flex');
 assert.equal(h.host.attrs['data-youtube-controls'],'');assert.equal(h.host.style.top,'');
 h.setBar(false);h.timers[1]();assert.equal(h.host.style.display,'none');
 h.setBar(true);h.timers[1]();assert.equal(h.host.parentElement,h.controls);
 h.setAccess(false);await h.timers[0]();assert.equal(h.host.style.display,'none');
});
test('supported video hosts retain floating placement',async()=>{
 const h=setup('vimeo.com');await new Promise(setImmediate);
 assert.equal(h.host.parentElement,h.root);assert.equal(h.host.style.display,'flex');
 assert.equal(h.host.style.left,'716px');assert.equal(h.host.style.top,'12px');
});
test('unsupported sites never inject controls or start polling/access prompts',async()=>{
 for(const hostname of ['www.opera.com','example.com','notudemy.com','udemy.com.example.com']){
  const h=setup(hostname);await new Promise(setImmediate);assert.equal(h.host.parentElement,undefined);assert.equal(h.timers.length,0);assert.equal(h.messages.length,0);
 }
});
test('small/decorative videos and hover previews remain hidden even on supported sites',async()=>{
 for(const options of [{videoWidth:320,videoHeight:180},{videoWidth:800,videoHeight:150},{preview:true},{decorative:true}]){
  const h=setup('www.youtube.com',true,options);await new Promise(setImmediate);assert.equal(h.host.style.display,'none');assert.equal(h.claims,0);
 }
});
test('LinkedIn controls disappear when in-page navigation leaves Learning for the feed',async()=>{
 const h=setup('www.linkedin.com');await new Promise(setImmediate);assert.equal(h.host.style.display,'flex');
 h.location.href='https://www.linkedin.com/feed/';h.timers[1]();assert.equal(h.host.style.display,'none');
});

test('free users explore video notes before a create action shows the contextual upgrade',async()=>{
 const h=setup('www.youtube.com',false);await new Promise(setImmediate);
 assert.equal(h.host.style.display,'inline-flex');assert.equal(h.badge.hidden,false);assert.equal(h.claims,1);
 await h.button.onclick();
 assert(h.upgrade.innerHTML.includes('Explore free sample'));assert(!h.upgrade.innerHTML.includes('https://jotlayer.com/sidepdf/pricing'));
 h.upgrade.querySelector('.video-create').onclick();
 assert(h.upgrade.innerHTML.includes('https://jotlayer.com/sidepdf/pricing'));assert(h.upgrade.innerHTML.includes('Notebook library'));
 assert(h.upgrade.innerHTML.includes('utm_source=chrome_extension'));assert(h.upgrade.innerHTML.includes('utm_content=video_notes_video_capture'));
 assert.equal(h.claims,1);assert(!h.messages.some(m=>m.type==='video-capture' || m.type==='notebook-create'));
});

test('free sample navigation succeeds without creating or capturing a notebook',async()=>{
 const h=setup('www.youtube.com',false);await new Promise(setImmediate);await h.button.onclick();
 const panel=h.upgrade;await panel.querySelector('.video-sample').onclick();
 assert.equal(h.messages.at(-1).type,'notebook-sample-open');assert.equal(panel.removed,true);
 assert(!h.messages.some(m=>m.type==='video-capture' || m.type==='notebook-create'));
});
test('video upgrade links request extension account routing with their original feature attribution',async()=>{
 const h=setup('www.youtube.com',false);await new Promise(setImmediate);await h.button.onclick();h.upgrade.querySelector('.video-create').onclick();
 const panel=h.upgrade,link=panel.querySelector('a');link.href=panel.innerHTML.match(/<a href="([^"]+)"/)[1];let prevented=false;
 await link.onclick({preventDefault(){prevented=true;}});
 assert(prevented);assert.equal(panel.removed,true);assert.equal(h.messages.at(-1).type,'account-upgrade');assert.equal(h.messages.at(-1).attribution.utm_content,'video_notes_video_capture');assert.equal(link.attrs['aria-disabled'],undefined);
});

test('returning to a visible course picks up purchased access and removes the Pro badge',async()=>{
 const h=setup('www.youtube.com',false);await new Promise(setImmediate);
 assert.equal(h.badge.hidden,false);
 h.document.visibilityState='hidden';h.events.visibilitychange();await new Promise(setImmediate);
 assert.equal(h.messages.filter(m=>m.type==='account-checkout-return').length,1);
 h.setPro(true);h.document.visibilityState='visible';h.events.visibilitychange();await new Promise(setImmediate);
 assert.equal(h.messages.filter(m=>m.type==='account-checkout-return').length,2);
 assert.equal(h.badge.hidden,true);
});

test('Udemy camera shows acceleration tips before any capture, then continues only once per page session',async()=>{
 const h=setup('www.udemy.com');await new Promise(setImmediate);
 await h.button.onclick();
 const tips=h.upgrade;
 assert.equal(tips.attrs['aria-label'],'Udemy screenshot tips');
 assert(tips.innerHTML.includes('black frame'));
 assert(tips.innerHTML.includes('Settings → System'));
 assert(tips.innerHTML.includes('Use graphics acceleration when available'));
 assert(tips.innerHTML.includes('Relaunch'));
 assert(!h.messages.some(m=>m.type==='video-capture'));
 await tips.querySelector('.udemy-help-continue').onclick();
 assert.equal(tips.removed,true);
 assert.equal(h.messages.filter(m=>m.type==='video-capture').length,1);
 await h.button.onclick();
 assert.equal(h.messages.filter(m=>m.type==='video-capture').length,2);
});

test('Udemy tips can be dismissed without capturing and remain available on the next click',async()=>{
 const h=setup('company.udemy.com');await new Promise(setImmediate);
 await h.button.onclick();const first=h.upgrade;
 first.querySelector('.udemy-help-dismiss').onclick();
 assert.equal(first.removed,true);assert(!h.messages.some(m=>m.type==='video-capture'));
 await h.button.onclick();assert.notEqual(h.upgrade,first);
 assert.equal(h.upgrade.attrs['aria-label'],'Udemy screenshot tips');
});

test('free Udemy users receive tips then normal free discovery; other domains do not receive Udemy tips',async()=>{
 const h=setup('www.udemy.com',false);await new Promise(setImmediate);await h.button.onclick();
 assert.equal(h.upgrade.attrs['aria-label'],'Udemy screenshot tips');
 await h.upgrade.querySelector('.udemy-help-continue').onclick();
 assert(h.upgrade.innerHTML.includes('Explore free sample'));
 assert(!h.messages.some(m=>m.type==='video-capture'));
 for(const hostname of ['www.youtube.com','vimeo.com','coursera.org']){
  const other=setup(hostname,false);await new Promise(setImmediate);await other.button.onclick();
  assert.equal(other.upgrade.attrs['aria-label'],'Explore Video Notes');
 }
});

test('video banner uses the top layer and stays inside a narrow viewport near the player edge',async()=>{
 const h=setup('www.youtube.com',false,{width:340,height:600,anchor:{right:50,top:550,bottom:580}});
 await new Promise(setImmediate);await h.button.onclick();
 const banner=h.upgrade;
 assert.equal(banner.attrs.popover,'manual');assert.equal(banner.popoverOpen,true);
 assert.equal(banner.style.left,'16px');
 const top=parseFloat(banner.style.top);assert(top>=16);assert(top+400<=584);
 banner.querySelector('.video-panel-close').onclick();assert.equal(banner.removed,true);
});
