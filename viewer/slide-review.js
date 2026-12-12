import '../video/notebooks.js';
import '../video/upgrade-attribution.js';
import {slideFilename} from './slide-export.js';
import {followVideoLink} from './video-navigation.js';
const $=id=>document.getElementById(id),notebooks=globalThis.videoNotebooks;
const scanId=new URL(location.href).searchParams.get('scan');
let scan,worker,notebookId,notebookSelection,busy=false;
const urls=[],selected=new Set();
function count(){ $('count').textContent=`${selected.size} / ${scan?.captures.length||0} selected`;for(const id of ['export','open-editor','add-to-notebook'])$(id).disabled=busy||!selected.size; }
function setBusy(value){busy=value;for(const id of ['select-all','select-none','discard','title'])$(id).disabled=value;document.querySelectorAll('.slide input').forEach(input=>input.disabled=value);count();}
function render(){
 $('slides').replaceChildren();
 scan.captures.forEach((capture,index)=>{
  const card=document.createElement('label');card.className='slide';
  const image=document.createElement('img');image.loading='lazy';image.decoding='async';image.alt=`Slide ${index+1}`;image.src=URL.createObjectURL(capture.blob);urls.push(image.src);
  const caption=document.createElement('span');caption.className='slide-caption';
  const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.checked=true;checkbox.setAttribute('aria-label',`Include slide ${index+1}`);selected.add(index);
  checkbox.onchange=()=>{checkbox.checked?selected.add(index):selected.delete(index);count();};
  const name=document.createElement('span');name.textContent=`Slide ${index+1}`;
  const time=document.createElement('a');time.className='slide-timestamp';time.textContent=globalThis.sidePDFVideoLinks.timestamp(capture.time);
  time.href=globalThis.sidePDFVideoLinks.sourceAt(capture.url || scan.url,capture.time);time.target='_blank';time.rel='noopener noreferrer';time.title='Go to '+time.textContent+' in the video';
  time.addEventListener('click',event=>{event.stopPropagation();followVideoLink(event,time.href);});
  caption.append(checkbox,name,time);card.append(image,caption);$('slides').append(card);
 });
 count();
}
async function init(){
 try{
  if(!/^slide-review-[a-f0-9-]{36}$/.test(scanId||''))throw Error('Invalid scan link.');
  scan=await notebooks.get(scanId);
  if(!scan || scan.status!=='ready')throw Error('This scan is missing or not finished. Start another scan from the video.');
  $('title').value=scan.title;
  if(/^https?:/.test(scan.url)){$('source').href=scan.url;$('source').hidden=false;$('source').onclick=event=>followVideoLink(event,scan.url);}
  if(scan.warning){$('warning').textContent=scan.warning;$('warning').hidden=false;}
  render();setBusy(false);$('status').textContent='';
 }catch(error){$('status').textContent=error.message;}
}
for(const [id,value] of [['select-all',true],['select-none',false]])$(id).onclick=()=>{
 document.querySelectorAll('.slide input').forEach((input,i)=>{input.checked=value;value?selected.add(i):selected.delete(i);});count();
};
function generate(captures,title){
 return new Promise((resolve,reject)=>{
  worker=new Worker(new URL('./slide-export-worker.js',import.meta.url),{type:'module'});
  const cleanup=()=>{worker.terminate();worker=null;};
  worker.onmessage=({data})=>{
   if(data.error){cleanup();reject(Error(data.error));}
   else if(data.bytes){cleanup();resolve(data.bytes);}
   else $('status').textContent=`Creating PDF… ${Math.round(data.progress*100)}%`;
  };
  worker.onerror=()=>{cleanup();reject(Error('PDF export failed. Try fewer slides.'));};
  worker.postMessage({captures,title});
 });
}
$('export').onclick=async()=>{
 if(busy||!selected.size)return;
 setBusy(true);
 try{
  const access=await chrome.runtime.sendMessage({type:'video-settings-get'});
  if(!access?.enabled)throw Error('Enable Video Notes in Settings to export this scan.');
  const title=slideFilename($('title').value||scan.title).slice(0,-4);
  const captures=scan.captures.filter((_,i)=>selected.has(i));
  const bytes=await generate(captures,title);
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));urls.push(url);
  const link=document.createElement('a');link.href=url;link.download=slideFilename(title);document.body.append(link);link.click();link.remove();
  $('status').textContent=`Saved ${captures.length} slides as a PDF.`;
 }catch(error){$('status').textContent=error.message;}
 finally{setBusy(false);}
};
$('open-editor').onclick=async()=>{
 if(busy||!selected.size)return;
 setBusy(true);
 try{
  const access=await chrome.runtime.sendMessage({type:'video-settings-get'});
  if(!access?.enabled)throw Error('Enable Video Notes in Settings to edit this scan.');
  const title=slideFilename($('title').value||scan.title).slice(0,-4);
  const captures=scan.captures.filter((_,i)=>selected.has(i));
  const selection=JSON.stringify([title,[...selected].sort((a,b)=>a-b)]);
  if(selection!==notebookSelection || !notebookId || !await notebooks.get(notebookId)){
    const id=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
    await notebooks.change(id,()=>({id,title,url:scan.url,videoNotebook:true,captures,pageSize:{w:720,h:450}}),{freeCreation:!access.pro});
    notebookId=id;notebookSelection=selection;
  }
  const result=await chrome.runtime.sendMessage({type:'video-scan-open-editor',id:notebookId});
  if(!result?.ok)throw Error(result?.error||'Could not open notebook.');
  $('status').textContent=`Opened ${captures.length} slides in SidePDF for editing.`;
 }catch(error){
  if(error.code==='FREE_LIMIT')showNotebookLimit();
  else $('status').textContent=error.message;
 }
 finally{setBusy(false);}
};
function showNotebookLimit(){
 const pricing=new URL(globalThis.sidePDFUpgrade.pricingUrl('slide_scanning','slide_scanner'));
 const entry=new URL('./viewer.html',location.href);
 entry.search=pricing.search;
 entry.searchParams.set('upgrade','1');
 $('video-limit-upgrade').href=entry.href;
 $('video-notebook-limit').showModal();
}
$('video-limit-close').onclick=()=>$('video-notebook-limit').close();
const picker=$('notebook-picker'),destination=$('notebook-destination'),add=$('notebook-picker-add');
let adding=false;
$('add-to-notebook').onclick=async()=>{
 if(busy||!selected.size)return;
 setBusy(true);destination.replaceChildren();destination.disabled=true;add.disabled=true;
 $('notebook-picker-description').textContent=`Add ${selected.size} selected ${selected.size===1?'slide':'slides'} as editable pages at the end of your notebook.`;
 $('notebook-picker-status').textContent='Loading notebooks…';picker.showModal();
 try{
  const access=await chrome.runtime.sendMessage({type:'video-settings-get'});
  if(!access?.enabled || !access.features?.sharedNotebooks)throw Error('Enable Video Notes and Notebook library in Settings to add slides.');
  const items=await notebooks.list();
  if(!picker.open)return;
  items.sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0) || String(a.title).localeCompare(String(b.title)));
  for(const item of items){const option=document.createElement('option');option.value=item.id;option.textContent=item.title||'Untitled notebook';destination.append(option);}
  if(items.length){destination.value=items[0].id;destination.disabled=false;add.disabled=false;$('notebook-picker-status').textContent='';destination.focus();}
  else $('notebook-picker-status').textContent='No saved notebooks yet. Use “Open in SidePDF for editing” to create one first.';
 }catch(error){$('notebook-picker-status').textContent=error.message;}
};
$('notebook-picker-cancel').onclick=()=>picker.close();
picker.addEventListener('cancel',event=>{if(adding)event.preventDefault();});
picker.addEventListener('close',()=>{setBusy(false);$('add-to-notebook').focus();});
add.onclick=async()=>{
 if(adding || !destination.value || !selected.size)return;
 adding=true;destination.disabled=true;add.disabled=true;$('notebook-picker-cancel').disabled=true;
 $('notebook-picker-status').textContent='Adding slides…';
 let saved;
 try{
  saved=await chrome.runtime.sendMessage({type:'video-scan-add-to-notebook',scanId,notebookId:destination.value,indices:[...selected].sort((a,b)=>a-b)});
  if(!saved?.ok)throw Error(saved?.error||'Could not add slides.');
  const result=await chrome.runtime.sendMessage({type:'video-scan-open-editor',id:saved.id});
  if(!result?.ok)throw Error(result?.error||'Could not open notebook.');
  $('status').textContent=saved.added ? `Added ${saved.added} ${saved.added===1?'slide':'slides'} to ${saved.title}.` : `These slides are already in ${saved.title}. Opened notebook.`;
  picker.close();
 }catch(error){
  $('notebook-picker-status').textContent=saved?.ok ? 'Slides were added, but the notebook could not open. Try again; slides will not be duplicated.' : error.message;
 }finally{adding=false;destination.disabled=false;add.disabled=false;$('notebook-picker-cancel').disabled=false;}
};
$('discard').onclick=async()=>{
 if(busy || !confirm('Delete this scan and its thumbnails? Exported PDFs and notebooks will be kept.'))return;
 setBusy(true);
 try{await notebooks.remove(scanId);urls.forEach(url=>URL.revokeObjectURL(url));$('slides').replaceChildren();selected.clear();count();$('open-editor').hidden=true;$('add-to-notebook').hidden=true;$('status').textContent='Scan deleted. You can close this tab.';}
 catch(error){$('status').textContent=error.message;setBusy(false);}
};
window.addEventListener('pagehide',()=>{worker?.terminate();urls.forEach(url=>URL.revokeObjectURL(url));},{once:true});
void init();
