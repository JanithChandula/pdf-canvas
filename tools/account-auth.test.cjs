const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const DAY=24*60*60*1000;
const priceId='pri_'+'a'.repeat(26), txn='txn_'+'b'.repeat(26);
const editor={id:'test',frameId:0,url:'chrome-extension://test/viewer/viewer.html'};
function setup({pro=true,permission=true,backend=true}={}){
 const records=new Map(),opened=[],lookups=[],checkouts=[],completed=[];
 let listener,authorize,pkce,loggedOut=false,now=Date.now();
 let user={id:'12345678-1234-1234-1234-123456789012',email:'test@example.test'};
 const callback='https://test.chromiumapp.org/supabase';
 const reply=(value,status=200)=>new Response(JSON.stringify(value),{status});
 let access=()=>reply({pro,plan:pro?'lifetime':null,valid_until:null},backend?200:503);
 let renewal=()=>reply({access_token:'renewed',refresh_token:'refresh2',expires_in:3600,user});
 let checkout=()=>reply({transactionId:txn});
 const clock=class extends Date {static now(){return now;}};
 const ctx=vm.createContext({crypto:webcrypto,TextEncoder,Uint8Array,btoa,URL,AbortSignal,Date:clock,
  SIDEPDF_AUTH_CONFIG:{url:'https://supabase.test',publishableKey:'public-test'},
  videoNotebooks:{async get(id){return records.get(id);},async change(id,fn){const value=fn(records.get(id));records.set(id,value);return value;}},
  sidePDFPurchasePolling:{async complete(userId){completed.push(userId);}, async checkNow(){}},
  chrome:{tabs:{async create(options){opened.push(options);}},permissions:{async contains(){return permission;}},identity:{getRedirectURL:()=>callback,async launchWebAuthFlow({url}){authorize=new URL(url);return callback+'?code=oauth-code';}},runtime:{id:'test',getURL:p=>'chrome-extension://test/'+p,onMessage:{addListener:fn=>listener=fn}}},
  fetch:async(url,options)=>{
   if(url.includes('grant_type=pkce')){pkce=JSON.parse(options.body);return reply({access_token:'access',refresh_token:'refresh',expires_in:3600});}
   if(url.includes('grant_type=refresh_token'))return renewal();
   if(url.endsWith('/auth/v1/user'))return reply(user);
   if(url.includes('/auth/v1/logout')){loggedOut=true;return reply({});}
   if(url.endsWith('/rest/v1/rpc/sidepdf_my_access')){lookups.push(options);return access();}
   if(url.endsWith('/functions/v1/sidepdf-checkout')){checkouts.push(options);return checkout();}
   throw Error('Unexpected URL: '+url);
  },
 });
 vm.runInContext(fs.readFileSync('video/upgrade-attribution.js','utf8'),ctx);
 vm.runInContext(fs.readFileSync('video/auth.js','utf8'),ctx);
 return {account:ctx.sidePDFAccount,records,opened,lookups,checkouts,completed,context:ctx,getAuthorize:()=>authorize,getPkce:()=>pkce,
  now:()=>now,tick:ms=>now+=ms,setUser:value=>user=value,getLoggedOut:()=>loggedOut,
  setAccess:(value,status)=>{access=typeof value==='function'?value:()=>reply(value,status);},
  setRenewal:(value,status)=>{renewal=()=>reply(value,status);},setCheckout:fn=>checkout=fn,reply,
  send:(type,sender={url:'https://untrusted.test'},details={})=>new Promise(resolve=>listener({type,...details},sender,resolve))};
}
test('Google PKCE uses an extension redirect, exchanges code, validates user and enables its Pro access',async()=>{
 const h=setup();const result=await h.account.signIn();
 assert.equal(result.signedIn,true);assert.equal(result.pro,true);
 const oauth=h.getAuthorize(),pkce=h.getPkce();
 assert.equal(oauth.searchParams.get('provider'),'google');assert.equal(oauth.searchParams.get('code_challenge_method'),'s256');
 assert.equal(pkce.auth_code,'oauth-code');assert(pkce.code_verifier.length>=43);
 const expected=Buffer.from(await webcrypto.subtle.digest('SHA-256',new TextEncoder().encode(pkce.code_verifier))).toString('base64url');
 assert.equal(oauth.searchParams.get('code_challenge'),expected);
 assert.equal((await h.account.status()).user.email,'test@example.test');
});
test('free users sign in successfully without granting Pro; pricing uses verified account id only',async()=>{
 const h=setup({pro:false});assert.equal((await h.account.signIn()).pro,false);
 const pricing=await h.send('account-pricing',editor);
 assert.equal(new URL(pricing.url).searchParams.get('uid'),'12345678-1234-1234-1234-123456789012');
 assert(!pricing.url.includes('access'));
 assert.equal((await h.send('account-status')).ok,false);
 assert.equal((await h.send('account-status',{...editor,frameId:1})).ok,false);
 assert.equal((await h.send('account-status',{...editor,id:'another-extension'})).ok,false);
});
test('pricing retains feature attribution through account routing and detects Edge in the worker',async()=>{
 const h=setup({pro:false});h.context.navigator={userAgent:'Chrome/140.0.0.0 Edg/140.0.0.0'};await h.account.signIn();
 const reply=await h.send('account-pricing',editor,{attribution:{utm_content:'notebook_library_feature_pitch',utm_source:'chrome_extension',uid:'spoofed',access_token:'secret'}});
 const url=new URL(reply.url);assert.equal(url.searchParams.get('utm_source'),'edge_extension');assert.equal(url.searchParams.get('utm_content'),'notebook_library_feature_pitch');assert.equal(url.searchParams.get('uid'),'12345678-1234-1234-1234-123456789012');assert(!reply.url.includes('secret'));
});
test('switching Google accounts clears prior entitlement; signout clears only account and licence data',async()=>{
 const h=setup();await h.account.signIn();
 h.records.set('a-notebook',{notes:'Keep my notes'});
 h.setUser({id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',email:'other@example.test'});
 h.setAccess({},503);
 const other=await h.account.signIn();assert.equal(other.pro,false);assert.equal(other.user.email,'other@example.test');
 assert.equal((await h.account.status()).pro,false);
 await h.account.signOut();assert.equal((await h.account.status()).signedIn,false);
 assert.equal(h.records.has('pro-licence'),false);assert.equal(h.records.get('a-notebook').notes,'Keep my notes');
});
test('missing permission cancels before OAuth; undeployed functions do not prevent verified login',async()=>{
 const denied=setup({permission:false});await assert.rejects(denied.account.signIn(),/permission/);assert.equal(denied.getAuthorize(),undefined);
 const pending=setup({backend:false});const signed=await pending.account.signIn();
 assert.equal(signed.signedIn,true);assert.equal(signed.pro,false);assert(signed.notice.includes('Refresh access'));
});
test('expired sessions refresh using Supabase without sending tokens to content scripts',async()=>{
 const h=setup();await h.account.signIn();h.records.get('sidepdf-auth-session').expiresAt=0;
 assert.equal((await h.account.syncPro()).signedIn,true);
 assert.equal(h.records.get('sidepdf-auth-session').accessToken,'renewed');
 const denied=await h.send('account-status',{url:'https://www.youtube.com/watch?v=video'});assert.equal(denied.ok,false);
});
test('signed-out pricing requests cannot bypass extension sign-in',async()=>{
 const h=setup({pro:false});
 const result=await h.send('account-pricing',editor,{attribution:{utm_content:'favourite_colours_feature_pitch'}});
 assert.equal(result.ok,true);assert.equal(result.requiresSignIn,true);assert.equal(result.url,undefined);assert.equal(h.opened.length,0);
});
test('video upgrades route signed-out users to extension sign-in and signed-in users to attributed pricing',async()=>{
 const h=setup({pro:false}),sender={url:'https://www.youtube.com/watch?v=lecture',tab:{id:5},frameId:0};
 h.context.navigator={userAgent:'Chrome/140.0.0.0 Edg/140.0.0.0'};
 const details={attribution:{utm_content:'slide_scanning_slide_scanner',uid:'spoofed',access_token:'secret'}};
 const first=await h.send('account-upgrade',sender,details);assert.equal(first.ok,true);assert.equal(first.user,undefined);
 const viewer=new URL(h.opened[0].url);assert.equal(viewer.protocol,'chrome-extension:');assert.equal(viewer.pathname,'/viewer/viewer.html');assert.equal(viewer.searchParams.get('upgrade'),'1');assert.equal(viewer.searchParams.get('utm_content'),'slide_scanning_slide_scanner');assert.equal(viewer.searchParams.get('utm_source'),'edge_extension');assert.equal(viewer.searchParams.has('uid'),false);
 await h.account.signIn();await h.send('account-upgrade',sender,details);
 const pricing=new URL(h.opened[1].url);assert.equal(pricing.origin,'https://jotlayer.com');assert.equal(pricing.pathname,'/sidepdf/pricing');assert.equal(pricing.searchParams.get('uid'),'12345678-1234-1234-1234-123456789012');assert.equal(pricing.searchParams.get('utm_content'),'slide_scanning_slide_scanner');assert(!pricing.href.includes('secret'));
 assert.equal((await h.send('account-upgrade',{url:sender.url,tab:sender.tab,frameId:1},details)).ok,false);
 assert.equal((await h.send('account-upgrade',{url:'https://untrusted.test'},details)).ok,false);assert.equal(h.opened.length,2);
});

test('daily access uses a single authenticated RPC and caches both paid and free results',async()=>{
 const h=setup();await h.account.signIn();
 assert.equal(h.lookups.length,1);
 assert.equal(h.lookups[0].headers.Authorization,'Bearer access');
 assert.equal(h.lookups[0].headers.apikey,'public-test');
 assert.deepEqual(JSON.parse(h.lookups[0].body),{});
 h.setAccess({pro:false,plan:null,valid_until:null});
 h.tick(DAY-1);assert.equal((await h.account.status()).pro,true);
 assert.equal(h.lookups.length,1);h.tick(1);
 const [first,second]=await Promise.all([h.account.status(),h.account.status()]);
 assert.equal(first.pro,false);assert.equal(second.pro,false);assert.equal(h.lookups.length,2);
 h.setAccess({pro:true,plan:'lifetime',valid_until:null});
 assert.equal((await h.account.status()).pro,false);assert.equal(h.lookups.length,2);
 assert.equal((await h.account.syncPro()).pro,true);assert.equal(h.lookups.length,3);
});
test('offline lifetime cache expires at 48 hours and subscription cache at the paid-through time',async()=>{
 const h=setup();await h.account.signIn();
 h.setAccess({},503);h.tick(DAY);
 assert.equal((await h.account.status()).pro,true);
 await h.account.status();assert.equal(h.lookups.length,2);
 h.tick(DAY);assert.equal((await h.account.status()).pro,false);
 const s=setup();
 s.setAccess({pro:true,plan:'annual',valid_until:new Date(s.now()+60000).toISOString()});
 assert.equal((await s.account.signIn()).pro,true);
 s.setAccess({},503);
 s.tick(60000);assert.equal((await s.account.status()).pro,false);
});
test('renewal at the paid-through boundary keeps a renewed subscription active',async()=>{
 const h=setup(),end=h.now()+10000;
 h.setAccess({pro:true,plan:'monthly',valid_until:new Date(end).toISOString()});
 await h.account.signIn();h.tick(9999);
 assert.equal((await h.account.status()).pro,true);assert.equal(h.lookups.length,1);
 const renewed=new Date(end+30*DAY).toISOString();
 h.setAccess({pro:true,plan:'monthly',valid_until:renewed});h.tick(1);
 assert.equal((await h.account.status()).validUntil,renewed);
 assert.equal((await h.account.status()).pro,true);assert.equal(h.lookups.length,2);
});
test('expired refresh token clears the session and prompts sign-in on the next pricing action',async()=>{
 const h=setup();await h.account.signIn();
 h.setRenewal({},400);h.tick(DAY);
 const reply=await h.send('account-pricing',editor);
 assert.equal(reply.requiresSignIn,true);assert.equal(h.opened.length,0);
 assert.equal((await h.account.status()).signedIn,false);
});
test('rejected API authorization drops cached Pro; invalid RPC data cannot grant Pro',async()=>{
 const h=setup();await h.account.signIn();h.setAccess({},401);
 await assert.rejects(h.account.syncPro());assert.equal((await h.account.status()).pro,false);
 h.setAccess({pro:true,plan:'monthly',valid_until:null});
 await assert.rejects(h.account.syncPro(),/purchase status/);assert.equal((await h.account.status()).pro,false);
});
test('checkout polls and in-flight lookups cannot apply purchases to a different account',async()=>{
 const h=setup(),first=await h.account.signIn();
 await assert.rejects(h.account.syncPro('different-user'),/changed/);
 let resolveLookup,started;
 const waiting=new Promise(r=>started=r);
 h.setAccess(()=>new Promise(r=>{resolveLookup=r;started();}));
 const stale=h.account.syncPro(first.user.id);await waiting;
 await h.account.signOut();
 h.setUser({id:'new-user'});h.setAccess({pro:false,plan:null,valid_until:null});
 const second=await h.account.signIn();assert.equal(second.pro,false);
 resolveLookup(h.reply({pro:true,plan:'lifetime',valid_until:null}));
 await assert.rejects(stale,/changed/);assert.equal((await h.account.status()).pro,false);
});
test('checkout uses the signed-in access token and never sends a caller-supplied purchase owner',async()=>{
 const h=setup({pro:false}),args={uid:'some-user',priceId,utm:{utm_content:'video_notes'}};
 await assert.rejects(h.account.createCheckout(args),/Sign in/);
 const current=await h.account.signIn();
 await assert.rejects(h.account.createCheckout(args),/same SidePDF account/);
 assert.equal(h.checkouts.length,0);args.uid=current.user.id;
 const result=await h.account.createCheckout(args);assert.equal(result.transactionId,txn);
 assert.deepEqual(JSON.parse(h.checkouts[0].body),{priceId,utm:args.utm});
 assert.equal(h.checkouts[0].headers.Authorization,'Bearer access');
 h.setCheckout(()=>h.reply({transactionId:'invalid'}));
 await assert.rejects(h.account.createCheckout(args),/could not start/);
});
test('a checkout created during sign-out is not returned to the pricing page',async()=>{
 const h=setup({pro:false}),current=await h.account.signIn();
 let resolveCheckout,started;const waiting=new Promise(r=>started=r);
 h.setCheckout(()=>new Promise(r=>{resolveCheckout=r;started();}));
 const pending=h.account.createCheckout({uid:current.user.id,priceId,utm:{}});
 await waiting;await h.account.signOut();resolveCheckout(h.reply({transactionId:txn}));
 await assert.rejects(pending,/changed/);
});
