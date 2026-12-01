import {safePdfLinkUrl,pdfLinkBounds} from './pdf-links.js';
import {linkText,linkTextMetrics} from './link-appearance.js';
import {followVideoLink} from './video-navigation.js';

export function linkInputUrl(value) {
  const text=value.trim();
  return safePdfLinkUrl(text) || (!/^[a-z][a-z\d+.-]*:/i.test(text) && /^[^\s/]+\.[^\s]+$/.test(text) ? safePdfLinkUrl('https://'+text) : null);
}

export function linkRectFromDrag(viewport,start,end) {
  if(Math.abs(end[0]-start[0])<6 || Math.abs(end[1]-start[1])<6)return null;
  const points=[[start[0],start[1]],[end[0],start[1]],[end[0],end[1]],[start[0],end[1]]].map(p=>viewport.convertToPdfPoint(...p));
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
}

function openLinkDialog(pv,app,rect,existing) {
  if(document.querySelector('.link-dialog'))return;
  const doc=app.doc;
  const dialog=document.createElement('dialog');dialog.className='sidepdf-settings link-dialog';
  dialog.setAttribute('aria-labelledby','link-dialog-title');
  dialog.innerHTML=`<form><div class="settings-heading"><h2 id="link-dialog-title">${existing?'Edit link':'Add link'}</h2><button type="button" class="settings-close" aria-label="Close link dialog">×</button></div>
    <label for="link-url">Link address</label><input id="link-url" type="text" inputmode="url" autocomplete="url" placeholder="https://example.com" required aria-describedby="link-help link-error">
    <label for="link-label">Display text <span class="link-optional">(optional)</span></label><input id="link-label" type="text" maxlength="2048" placeholder="Use the link address">
    <p id="link-help">Blue, underlined text will appear in the selected area. It stays visible and clickable in your exported PDF.</p>
    <p id="link-error" role="alert"></p><div class="settings-actions"><button class="settings-ok link-save" type="submit">${existing?'Save link':'Add link'}</button><button class="settings-ok link-cancel" type="button">Cancel</button>${existing?'<button class="settings-ok link-remove" type="button">Remove link</button>':''}</div></form>`;
  const input=dialog.querySelector('#link-url');input.value=existing?.url||'';
  const labelInput=dialog.querySelector('#link-label');labelInput.value=existing?.label||'';
  const validPage=()=>app.doc===doc && app.pages.includes(pv);
  dialog.querySelector('form').onsubmit=event=>{
    event.preventDefault();const url=linkInputUrl(input.value);
    if(!url){dialog.querySelector('[role="alert"]').textContent='Enter a valid website, email (mailto:) or phone (tel:) link.';input.focus();return;}
    if(!validPage()){dialog.close();return;}
    const links=app.pageData(pv.key).links,label=labelInput.value.trim();
    if(existing){app.pushUndo({type:'link-edit',key:pv.key,link:structuredClone(existing)});Object.assign(existing,{url,label});}
    else{const link={id:crypto.randomUUID(),rect,url,label};links.push(link);app.pushUndo({type:'link-add',key:pv.key,linkId:link.id});}
    app.scheduleSave();app.setTool('pan');renderCustomLinks(pv,app);dialog.close();
  };
  const close=()=>dialog.close();
  dialog.querySelector('.settings-close').onclick=close;dialog.querySelector('.link-cancel').onclick=close;
  if(existing)dialog.querySelector('.link-remove').onclick=()=>{
    if(validPage()){
      const links=app.pageData(pv.key).links,index=links.indexOf(existing);
      if(index>=0){links.splice(index,1);app.pushUndo({type:'link-remove',key:pv.key,link:existing,index});app.scheduleSave();renderCustomLinks(pv,app);}
    }
    dialog.close();
  };
  dialog.addEventListener('keydown',event=>event.stopPropagation());
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);dialog.showModal();input.focus();input.select();
}

export function renderCustomLinks(pv,app) {
  if(!pv.customLinkLayer)return;
  pv.customLinkLayer.replaceChildren();
  if(!pv.rendered)return;
  for(const record of app.doc.pages[pv.key]?.links||[]){
    const bounds=pdfLinkBounds(record.rect,pv.viewport),url=safePdfLinkUrl(record.url);if(!bounds || !url)continue;
    // The dragged box controls placement and truncation, not the click target.
    const frame=document.createElement('div');frame.className='custom-link-frame';
    Object.assign(frame.style,{left:bounds.left+'px',top:bounds.top+'px',width:bounds.width+'px',height:bounds.height+'px'});
    const link=document.createElement('a');link.className='pdf-link custom-pdf-link';
    const scale=pv.viewport.scale||1,metrics=linkTextMetrics(bounds.width/scale,bounds.height/scale);
    link.style.fontSize=metrics.size*scale+'px';frame.style.padding='0 '+metrics.padding*scale+'px';
    const text=document.createElement('span');text.textContent=linkText(record);link.append(text);
    link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.title=url+' · Use the Link tool to edit';link.setAttribute('aria-label',linkText(record)+'. Open '+url);
    link.addEventListener('pointerdown',e=>e.stopPropagation());
    link.addEventListener('click',e=>{e.stopPropagation();if(app.tool==='link'){e.preventDefault();openLinkDialog(pv,app,record.rect,record);}else followVideoLink(e,url);});
    frame.append(link);pv.customLinkLayer.append(frame);
  }
}

export function attachLinkTool(pv,app) {
  const layer=document.createElement('div');layer.className='custom-link-layer';pv.customLinkLayer=layer;pv.container.append(layer);
  const preview=document.createElement('div');preview.className='link-drag-preview';preview.hidden=true;pv.container.append(preview);
  const canvas=pv.liveCanvas;let drag=null;
  const point=e=>{const box=canvas.getBoundingClientRect();return [Math.max(0,Math.min(box.width,e.clientX-box.left)),Math.max(0,Math.min(box.height,e.clientY-box.top))];};
  canvas.addEventListener('pointerdown',e=>{
    if(app.tool!=='link'||app.mode!=='edit'||!pv.rendered||e.button!==0||drag)return;
    e.preventDefault();const start=point(e);drag={start,end:start,id:e.pointerId};
    try{canvas.setPointerCapture(e.pointerId);}catch{ /* Some stylus drivers do not support capture. */ }
  });
  canvas.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return;drag.end=point(e);preview.hidden=false;
    const [x,y]=drag.start,[ex,ey]=drag.end;Object.assign(preview.style,{left:Math.min(x,ex)+'px',top:Math.min(y,ey)+'px',width:Math.abs(ex-x)+'px',height:Math.abs(ey-y)+'px'});
  });
  canvas.addEventListener('pointerup',e=>{
    if(!drag||e.pointerId!==drag.id)return;const {start}=drag;drag=null;preview.hidden=true;
    if(app.tool!=='link'||app.mode!=='edit'||!app.pages.includes(pv))return;
    const rect=linkRectFromDrag(pv.viewport,start,point(e));if(rect)openLinkDialog(pv,app,rect);
  });
  for(const type of ['pointercancel','lostpointercapture'])canvas.addEventListener(type,()=>{drag=null;preview.hidden=true;});
}
