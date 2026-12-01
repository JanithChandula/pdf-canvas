import { editorBusy } from './rating.js';
import { showProWelcome } from './whats-new.js';

let notificationTimer;
function notifySignIn(message, success) {
 clearTimeout(notificationTimer);
 document.querySelector('.account-toast')?.remove();
 const toast=document.createElement('div');
 toast.className='account-toast '+(success?'success':'error');
 toast.setAttribute('role',success?'status':'alert');
 toast.style.top=((document.getElementById('toolbar')?.getBoundingClientRect().bottom || 56)+12)+'px';
 const icon=document.createElement('span');icon.className='account-toast-icon';icon.textContent=success?'✓':'!';icon.setAttribute('aria-hidden','true');
 const text=document.createElement('span');text.textContent=message;
 const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Dismiss notification');
 close.onclick=()=>{clearTimeout(notificationTimer);toast.remove();};
 toast.append(icon,text,close);toast.setAttribute('popover','manual');document.body.append(toast);
 if(typeof toast.showPopover==='function')toast.showPopover();
 notificationTimer=setTimeout(()=>toast.remove(),success?4000:7000);
}

const PROMPT_KEY='sidepdf.accountPrompt.v1';
export function initAccount(busy=()=>false) {
 let state={signedIn:false}, pendingUpgrade=null, paintDialog, upgrading=false;
 async function call(type,details={}){const reply=await chrome.runtime.sendMessage({type,...details});if(!reply?.ok)throw Error(reply?.error || 'Account request failed.');return reply;}
 function paintAccountRow(){
  const row=document.querySelector('.settings-account-row');if(!row)return;
  row.querySelector('.settings-account-name').textContent=state.signedIn?(state.user.name || state.user.email):'Sign in with Google';
  row.querySelector('.settings-account-detail').textContent=state.signedIn?(state.pro?'Pro plan · Manage account':'Free plan · Manage account'):'Activate or restore SidePDF Pro';
  row.classList.toggle('is-pro',!!state.pro);
 }
 async function refresh(){try{state=await call('account-status');paintAccountRow();paintDialog?.();}catch{}}
 async function maybeShowWelcome() {
  const userId=state.user?.id;
  const blocked=()=>busy() || editorBusy() || document.getElementById('rate-modal')?.hidden===false;
  if(!state.pro || !userId || blocked() || !navigator.locks)return;
  const key='sidepdf.proWelcome.v1:'+userId;
  try{
   if(localStorage.getItem(key))return;
   await navigator.locks.request(key,async()=>{
    if(localStorage.getItem(key))return;
    const welcome=await globalThis.videoNotebooks.proWelcome(userId);
    if(!welcome || !state.pro || state.user?.id!==userId || blocked())return;
    localStorage.setItem(key,'1');
    if(welcome.pending)showProWelcome();
   });
  }catch{ /* Keep account controls available when local storage is blocked. */ }
 }
 async function refreshOnReturn(){
  if(document.visibilityState==='visible'){
   try{await call('account-checkout-return');}catch{}
  }
  await refresh();
 }
 async function continueUpgrade(attribution){
  if(upgrading)return;
  upgrading=true;
  try{
   const reply=await call('account-pricing',{attribution});
   if(reply.requiresSignIn){state={signedIn:false};void open(attribution);return;}
   if(!reply.opened)throw Error('Could not open pricing. Please try again.');
  }catch(err){notifySignIn(err.message || 'Could not open pricing. Please try again.',false);}
  finally{upgrading=false;}
 }
 async function open(attribution=null){
  try{localStorage.setItem(PROMPT_KEY,'1');}catch{}
  if(attribution)pendingUpgrade=attribution;
  const existing=document.querySelector('.account-dialog');
  if(existing){paintDialog?.();existing.querySelector('.account-login').focus();return;}
  const dialog=document.createElement('dialog');dialog.className='sidepdf-settings account-dialog';dialog.setAttribute('aria-labelledby','account-title');
  dialog.innerHTML='<div class="settings-heading"><h2 id="account-title">Your SidePDF account</h2><button class="settings-close" aria-label="Close account">×</button></div><p class="account-description"></p><p class="account-email"></p><p role="status"></p><div class="settings-actions"><button class="settings-ok account-login">Continue with Google</button><button class="settings-ok account-sync">Refresh Pro access</button><button class="settings-ok account-logout">Sign out</button></div><p class="account-privacy">PDFs, screenshots and notes stay on this device. Your account is used for login and subscription access.</p>';
  const get=s=>dialog.querySelector(s),status=get('[role="status"]');
  let signingIn=false;
  const paint=()=>{
   get('#account-title').textContent=pendingUpgrade?'Sign in to continue to Pro':'Your SidePDF account';
   get('.account-description').textContent=pendingUpgrade?'Sign in to the extension with Google. We’ll then open Pro plans for your account.':state.signedIn?(state.pro?'SidePDF Pro is active.':'Signed in · Free plan. Upgrade to unlock Pro tools.'):'Sign in with your Google account to activate or restore SidePDF Pro. Free PDF tools work without signing in.';
   get('.account-email').textContent=state.user?.email || '';
   get('.account-login').hidden=state.signedIn;get('.account-sync').hidden=!state.signedIn;get('.account-logout').hidden=!state.signedIn;
  };
  paintDialog=paint;
  const buttons=()=>[...dialog.querySelectorAll('.settings-actions button')];
  get('.account-login').onclick=async()=>{
   if(signingIn)return;
   signingIn=true;get('.settings-close').disabled=true;
   buttons().forEach(b=>b.disabled=true);status.textContent='Opening Google sign-in…';
   try{
    // Optional permission is requested only from this explicit user gesture.
    if(!await chrome.permissions.request({permissions:['identity']}))throw Error('Sign-in permission was declined. You can still use the free editor.');
    state=await call('account-sign-in');
    if(!state.signedIn)throw Error('Sign-in did not complete. Please try again.');
    const attribution=pendingUpgrade;
    signingIn=false;dialog.close();paintAccountRow();
    if(attribution)await continueUpgrade(attribution);
    else notifySignIn('Signed in successfully.',true);
   }catch(err){status.textContent=err.message || 'Sign-in failed. Please try again.';}
   finally{signingIn=false;get('.settings-close').disabled=false;buttons().forEach(b=>b.disabled=false);}
  };
  get('.account-sync').onclick=async()=>{
   buttons().forEach(b=>b.disabled=true);status.textContent='Checking Pro access…';
   try{state=await call('account-sync');paint();paintAccountRow();status.textContent=state.pro?'SidePDF Pro is active.':'No active SidePDF Pro purchase was found for this account.';}
   catch(err){status.textContent=err.message;}finally{buttons().forEach(b=>b.disabled=false);}
  };
  get('.account-logout').onclick=async()=>{
   buttons().forEach(b=>b.disabled=true);
   try{state=await call('account-sign-out');paint();await refresh();status.textContent='Signed out. Your local documents and notes are unchanged.';}
   catch(err){status.textContent=err.message;}finally{buttons().forEach(b=>b.disabled=false);}
  };
  get('.settings-close').onclick=()=>dialog.close();dialog.addEventListener('keydown',e=>e.stopPropagation());
  dialog.addEventListener('cancel',event=>{if(signingIn)event.preventDefault();});
  dialog.addEventListener('close',()=>{pendingUpgrade=null;paintDialog=null;dialog.remove();},{once:true});
  document.body.append(dialog);paint();dialog.showModal();
  await refresh();
  if(!dialog.open)return;
  if(pendingUpgrade && state.signedIn && !signingIn){
   const attribution=pendingUpgrade;dialog.close();await continueUpgrade(attribution);return;
  }
  paint();
 }
 document.addEventListener('sidepdf-settings-opened',event=>{
  const slot=event.detail?.querySelector('.settings-account-slot');if(!slot)return;
  const row=document.createElement('button');row.type='button';row.className='settings-account-row';
  row.innerHTML='<span class="settings-account-avatar" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></svg></span><span class="settings-account-copy"><strong class="settings-account-name"></strong><span class="settings-account-detail"></span></span><span class="settings-account-chevron" aria-hidden="true">›</span>';
  row.onclick=()=>open();slot.replaceChildren(row);paintAccountRow();void refresh();
 });
 // The worker uses the signed-in account when it opens the pricing tab.
 document.addEventListener('click',async event=>{
  const link=event.target.closest?.('a[href]');if(!link)return;
  const url=new URL(link.href);
  if(url.origin!=='https://jotlayer.com' || url.pathname!=='/sidepdf/pricing')return;
  event.preventDefault();
  const attribution=globalThis.sidePDFUpgrade.attributionFromUrl(url.href);
  await continueUpgrade(attribution);
 },true);
 const entry=new URL(location.href);
 if(entry.searchParams.get('upgrade')==='1'){
  const attribution=globalThis.sidePDFUpgrade.attributionFromUrl(globalThis.sidePDFUpgrade.pricingFromAttribution(Object.fromEntries(entry.searchParams)));
  for(const key of ['upgrade','utm_source','utm_medium','utm_campaign','utm_content'])entry.searchParams.delete(key);
  history.replaceState(null,'',entry.href);
  void continueUpgrade(attribution);
 }
 void refreshOnReturn();
 const timer=setInterval(async()=>{
  await refresh();
  await maybeShowWelcome();
  if(document.visibilityState!=='visible' || busy() || document.querySelector('dialog[open]'))return;
  try{
   if(!state.signedIn && !localStorage.getItem(PROMPT_KEY)){
    localStorage.setItem(PROMPT_KEY,'1');await open();
   }
  }catch{}
 },5000);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')return refreshOnReturn();});
 window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
}
