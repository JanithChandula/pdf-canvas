import {normalizeCrop,resizeCrop,pixelCrop,cropImageBlob} from './image-crop.js';

export async function openImageCrop(blob,onApply) {
 if(document.querySelector('.image-crop-dialog'))return;
 const bitmap=await createImageBitmap(blob);
 const dialog=document.createElement('dialog');dialog.className='sidepdf-settings image-crop-dialog';
 dialog.setAttribute('aria-labelledby','image-crop-title');
 dialog.innerHTML=`<div class="settings-heading"><h2 id="image-crop-title">Crop image</h2><button class="settings-close crop-close" type="button" aria-label="Close image crop">×</button></div>
  <p class="crop-hint">Drag the edges or corners to choose what to keep. Drag inside to move the selection.</p>
  <div class="image-crop-viewport"><div class="image-crop-stage"><img alt="Image being cropped" draggable="false"><div class="crop-selection" tabindex="0" role="group" aria-label="Crop selection. Use arrow keys to move it."><div class="crop-thirds" aria-hidden="true"></div></div></div></div>
  <div class="crop-fields" role="group" aria-label="Crop area in pixels"><label>Left<input class="crop-x" type="number" min="0" step="1"></label><label>Top<input class="crop-y" type="number" min="0" step="1"></label><label>Width<input class="crop-w" type="number" min="1" step="1"></label><label>Height<input class="crop-h" type="number" min="1" step="1"></label></div>
  <p class="crop-status" role="status" aria-live="polite"></p><div class="settings-actions"><button class="settings-ok crop-reset" type="button">Reset</button><button class="settings-ok crop-cancel" type="button">Cancel</button><button class="settings-ok crop-apply" type="button">Apply crop</button></div>`;
 const get=s=>dialog.querySelector(s),stage=get('.image-crop-stage'),selection=get('.crop-selection');
 const url=URL.createObjectURL(blob);get('img').src=url;
 const source={width:bitmap.width,height:bitmap.height},minW=1/source.width,minH=1/source.height;
 let rect={x:0,y:0,w:1,h:1},drag=null,busy=false;
 const handles=[['nw','top left'],['n','top'],['ne','top right'],['e','right'],['se','bottom right'],['s','bottom'],['sw','bottom left'],['w','left']];
 for(const [edge,label] of handles){
  const handle=document.createElement('button');handle.type='button';handle.className='crop-handle';handle.dataset.edge=edge;
  handle.setAttribute('aria-label','Resize crop from '+label);selection.append(handle);
 }
 function render(){
  Object.assign(selection.style,{left:rect.x*100+'%',top:rect.y*100+'%',width:rect.w*100+'%',height:rect.h*100+'%'});
  const box=pixelCrop(rect,source.width,source.height);
  for(const key of ['x','y','w','h'])get('.crop-'+key).value=box[key];
  get('.crop-x').max=source.width-1;get('.crop-y').max=source.height-1;
  get('.crop-w').max=source.width;get('.crop-h').max=source.height;
  get('.crop-apply').disabled=busy || box.x===0 && box.y===0 && box.w===source.width && box.h===source.height;
  get('.crop-status').textContent=box.w+' × '+box.h+' px selected';
 }
 function fit(){
  const chromeHeight=dialog.scrollHeight-stage.offsetHeight;
  const maxHeight=Math.max(60,Math.min(420,innerHeight-36-chromeHeight));
  const scale=Math.min(Math.max(1,get('.image-crop-viewport').clientWidth-16)/source.width,maxHeight/source.height);
  stage.style.width=source.width*scale+'px';stage.style.height=source.height*scale+'px';
 }
 function point(event){const box=stage.getBoundingClientRect();return {x:(event.clientX-box.left)/box.width,y:(event.clientY-box.top)/box.height};}
 stage.addEventListener('pointerdown',event=>{
  if(busy || event.button!==0)return;
  event.preventDefault();
  const p=point(event),handle=event.target.closest('[data-edge]');
  drag={start:p,rect:{...rect},edge:handle?.dataset.edge || (event.target.closest('.crop-selection')?'move':'new')};
  try{stage.setPointerCapture(event.pointerId);}catch{}
  if(handle)handle.focus();else selection.focus();
 });
 stage.addEventListener('pointermove',event=>{
  if(!drag || busy)return;
  if(!(event.buttons&1)){drag=null;return;}
  const p=point(event),dx=p.x-drag.start.x,dy=p.y-drag.start.y;
  rect=drag.edge==='new'?normalizeCrop({x:Math.min(drag.start.x,p.x),y:Math.min(drag.start.y,p.y),w:Math.abs(dx),h:Math.abs(dy)},minW,minH):resizeCrop(drag.rect,drag.edge,dx,dy,minW,minH);
  render();
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(type,()=>{drag=null;});
 selection.addEventListener('keydown',event=>{
  if(busy || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
  event.preventDefault();event.stopPropagation();
  const amount=event.shiftKey?10:1;
  const dx=(event.key==='ArrowLeft'?-amount:event.key==='ArrowRight'?amount:0)/source.width;
  const dy=(event.key==='ArrowUp'?-amount:event.key==='ArrowDown'?amount:0)/source.height;
  rect=resizeCrop(rect,event.target.closest('[data-edge]')?.dataset.edge || 'move',dx,dy,minW,minH);render();
 });
 for(const key of ['x','y','w','h'])get('.crop-'+key).addEventListener('change',()=>{
  try{
   const values=Object.fromEntries(['x','y','w','h'].map(k=>[k,Number(get('.crop-'+k).value)]));
   const x=Math.max(0,Math.min(source.width-1,values.x)),y=Math.max(0,Math.min(source.height-1,values.y));
   rect=normalizeCrop({x:x/source.width,y:y/source.height,w:Math.min(values.w,source.width-x)/source.width,h:Math.min(values.h,source.height-y)/source.height},minW,minH);render();
  }catch(err){get('.crop-status').textContent=err.message;}
 });
 const close=()=>{if(!busy)dialog.close();};
 get('.crop-close').onclick=close;get('.crop-cancel').onclick=close;
 get('.crop-reset').onclick=()=>{rect={x:0,y:0,w:1,h:1};render();};
 get('.crop-apply').onclick=async()=>{
  if(busy || get('.crop-apply').disabled)return;
  busy=true;drag=null;
  dialog.querySelectorAll('button,input').forEach(el=>el.disabled=true);
  get('.crop-status').textContent='Applying crop…';
  try{
   const box=pixelCrop(rect,source.width,source.height),cropped=await cropImageBlob(bitmap,box);
   await onApply(cropped,box,source);busy=false;dialog.close();
  }catch(err){
   busy=false;dialog.querySelectorAll('button,input').forEach(el=>el.disabled=false);render();
   get('.crop-status').textContent=err.message || 'Could not crop this image. Try a smaller selection.';
  }
 };
 dialog.addEventListener('keydown',event=>event.stopPropagation());
 dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
 dialog.addEventListener('close',()=>{window.removeEventListener('resize',fit);bitmap.close();URL.revokeObjectURL(url);dialog.remove();},{once:true});
 document.body.append(dialog);dialog.showModal();fit();render();window.addEventListener('resize',fit);
}
