import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source=(await readFile(new URL('../viewer/account.js',import.meta.url),'utf8'))
 .replace(/^import .*;$/gm,'').replace('export function initAccount','function initAccount');
const attribution=await readFile(new URL('../video/upgrade-attribution.js',import.meta.url),'utf8');
const settle=()=>new Promise(setImmediate);
function setup({signedIn=false,permission=true,loginError=false,pricingError=false,entry='',pro=false}={}){
 const nodes=[],listeners={},opened=[],messages=[],storage=new Map();
 let permissions=0,accountTick,editorIsBusy=false,welcomeRecord,welcomeCount=0;
 const user={id:'verified-user',email:'reader@example.test'};
 const node=tag=>{
  const children=new Map(),events={};
  const element={tag,className:'',textContent:'',style:{},open:false,removed:false,disabled:false,hidden:false,
   setAttribute(){},append(){},focus(){},showPopover(){},showModal(){this.open=true;},
   querySelector(selector){if(!children.has(selector))children.set(selector,node('child'));return children.get(selector);},
   querySelectorAll(){return ['.account-login','.account-sync','.account-logout'].map(selector=>this.querySelector(selector));},
   addEventListener(type,fn){events[type]=fn;},remove(){this.removed=true;},
   close(){this.open=false;events.close?.();},
  };nodes.push(element);return element;
 };
 const ctx=vm.createContext({URL,Object,Date,navigator:{userAgent:'Chrome/140.0.0.0 Edg/140.0.0.0',locks:{request:async (_key,action)=>action()}},
  editorBusy:()=>editorIsBusy,showProWelcome:()=>{welcomeCount++;},videoNotebooks:{async proWelcome(){return welcomeRecord;}},
  location:{href:'chrome-extension://test/viewer/viewer.html'+entry},history:{replaceState(_state,_title,url){ctx.location.href=url;}},
  document:{body:{append(){}},visibilityState:'visible',createElement:node,addEventListener:(type,fn)=>listeners[type]=fn,
   querySelector:selector=>nodes.find(n=>!n.removed && n.className.split(' ').includes(selector.slice(1))) || null,
   getElementById:()=>null},
  window:{addEventListener(){}},setInterval:callback=>{accountTick=callback;return 1;},setTimeout:()=>1,clearTimeout(){},localStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)},
  chrome:{permissions:{async request(){permissions++;return permission;}},runtime:{async sendMessage(message){
   messages.push(message);
   if(message.type==='account-status')return {ok:true,signedIn,user:signedIn?user:null,pro};
   if(message.type==='account-sync')return {ok:true,signedIn,user:signedIn?user:null,pro:true};
   if(message.type==='account-checkout-return')return {ok:true};
   if(message.type==='account-sign-in'){
    if(loginError)throw Error('Google sign-in was cancelled.');signedIn=true;return {ok:true,signedIn:true,user,pro:false};
   }
   if(message.type==='account-pricing'){
    if(pricingError)throw Error('Could not connect. Please try again.');
    if(!signedIn)return {ok:true,requiresSignIn:true};
    const url=new URL(ctx.sidePDFUpgrade.pricingFromAttribution(message.attribution));url.searchParams.set('uid',user.id);
    opened.push({url:url.href,active:true});return {ok:true,opened:true};
   }
   throw Error('Unexpected message '+message.type);
  }}},
 });
 vm.runInContext(attribution,ctx);vm.runInContext(source,ctx);ctx.initAccount();
 return {ctx,nodes,opened,messages,storage,listeners,get permissions(){return permissions;},get dialog(){return ctx.document.querySelector('.account-dialog');},
  get welcomeCount(){return welcomeCount;},tick:()=>accountTick(),
  setBusy:value=>{editorIsBusy=value;},setPurchase:record=>{welcomeRecord=record;pro=true;},
  async upgrade(feature='favourite_colours',placement='feature_pitch'){
   const href=ctx.sidePDFUpgrade.pricingUrl(feature,placement);let prevented=false;
   await listeners.click({target:{closest:()=>({href})},preventDefault(){prevented=true;}});assert(prevented);await settle();
  },
 };
}

test('the verified buyer gets the welcome once the editor is idle',async()=>{
 const h=setup({signedIn:true});
 await h.tick();assert.equal(h.welcomeCount,0);
 h.setPurchase({pending:true});h.setBusy(true);
 await h.tick();assert.equal(h.welcomeCount,0);
 h.setBusy(false);
 await h.tick();assert.equal(h.welcomeCount,1);
 await h.tick();assert.equal(h.welcomeCount,1);
});
function assertPricing(h,content){
 assert.equal(h.opened.length,1);const url=new URL(h.opened[0].url);
 assert.equal(url.origin,'https://jotlayer.com');assert.equal(url.pathname,'/sidepdf/pricing');assert.equal(url.searchParams.get('uid'),'verified-user');
 assert.equal(url.searchParams.get('utm_content'),content);assert.equal(url.searchParams.get('utm_source'),'edge_extension');assert.equal(url.searchParams.get('utm_campaign'),'sidepdf_pro');assert.equal(url.searchParams.get('utm_medium'),'extension');
}
test('signed-out upgrade waits for Google sign-in, then immediately opens pricing with uid and original UTMs',async()=>{
 const h=setup();await h.upgrade();
 assert.equal(h.opened.length,0);assert(h.dialog.open);assert.equal(h.dialog.querySelector('#account-title').textContent,'Sign in to continue to Pro');
 assert(h.dialog.querySelector('.account-description').textContent.includes('Pro plans'));assert.equal(h.permissions,0);
 await h.dialog.querySelector('.account-login').onclick();
 assert.equal(h.permissions,1);assert.equal(h.dialog,null);assertPricing(h,'favourite_colours_feature_pitch');
});
test('signed-in upgrades go straight to pricing without prompting or requesting identity permission',async()=>{
 const h=setup({signedIn:true});await h.upgrade('notebook_library','settings');
 assert.equal(h.dialog,null);assert.equal(h.permissions,0);assertPricing(h,'notebook_library_settings');
});
test('returning to any editor checks for a pending checkout without forcing ordinary entitlement reads',async()=>{
 const h=setup({signedIn:true});
 h.ctx.document.visibilityState='hidden';await h.listeners.visibilitychange();
 assert.equal(h.messages.filter(m=>m.type==='account-checkout-return').length,1);
 h.ctx.document.visibilityState='visible';
 await h.listeners.visibilitychange();
 await h.upgrade();
 await h.listeners.visibilitychange();
 assert.equal(h.messages.filter(m=>m.type==='account-checkout-return').length,3);
 assert.equal(h.messages.filter(m=>m.type==='account-sync').length,0);
});
test('closing sign-in discards pending upgrade; a later upgrade keeps its own attribution',async()=>{
 const h=setup();await h.upgrade();h.dialog.querySelector('.settings-close').onclick();
 assert.equal(h.opened.length,0);assert.equal(h.dialog,null);
 await h.upgrade('favourite_sizes');await h.dialog.querySelector('.account-login').onclick();assertPricing(h,'favourite_sizes_feature_pitch');
});
test('declined permission or cancelled OAuth never opens pricing and leaves sign-in available to retry',async()=>{
 for(const options of [{permission:false},{loginError:true}]){
  const h=setup(options);await h.upgrade();const dialog=h.dialog;await dialog.querySelector('.account-login').onclick();
  assert.equal(h.opened.length,0);assert.equal(h.dialog,dialog);assert(dialog.open);assert.equal(dialog.querySelector('.account-login').disabled,false);assert(dialog.querySelector('[role="status"]').textContent.match(/declined|cancelled/));
 }
});
test('account-check errors never fall back to anonymous pricing',async()=>{
 const h=setup({pricingError:true});await h.upgrade();
 assert.equal(h.opened.length,0);assert.equal(h.dialog,null);assert(h.nodes.some(n=>n.textContent==='Could not connect. Please try again.'));
});
test('video upgrade entry consumes routing parameters and preserves its campaign through login',async()=>{
 const h=setup({entry:'?upgrade=1&utm_source=spoofed&utm_content=slide_scanning_slide_scanner&uid=spoofed'});await settle();
 assert(h.dialog.open);assert.equal(h.opened.length,0);assert(!h.ctx.location.href.includes('upgrade='));
 await h.dialog.querySelector('.account-login').onclick();assertPricing(h,'slide_scanning_slide_scanner');
});
test('signed-in video upgrade entry redirects immediately without another sign-in prompt',async()=>{
 const h=setup({signedIn:true,entry:'?upgrade=1&utm_content=video_notes_video_capture'});await settle();
 assert.equal(h.dialog,null);assertPricing(h,'video_notes_video_capture');
});
