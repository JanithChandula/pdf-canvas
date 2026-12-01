import { LAYOUT_PRESETS, validateLayout, layoutLines } from './page-layouts.js';
import { pageSelection } from './notebook-import.js';
import { requireProjectPro, showDocumentRequired } from './project-ui.js';
const KEY='sidepdf.layoutTemplates.v1';
export async function openLayoutPicker({app,apply}) {
 if(document.querySelector('.layout-picker'))return;
 let custom=[];
 try{custom=JSON.parse(localStorage.getItem(KEY)||'[]').filter(t=>{try{validateLayout(t);return typeof t.name==='string';}catch{return false;}});}catch{}
 const dialog=document.createElement('dialog');dialog.className='sidepdf-settings layout-picker';
 dialog.setAttribute('aria-labelledby','layout-title');
 dialog.innerHTML=`<div class="settings-heading"><h2 id="layout-title">Page layouts</h2><button class="settings-close" aria-label="Close page layouts">×</button></div>
 <p class="layout-discovery">Explore every layout and adjust the preview. Apply it to your pages or save a reusable template with Pro.</p>
 <label>Template<select class="layout-template" aria-label="Layout template"></select></label>
 <div class="layout-preview" role="img" aria-label="Page layout preview"></div>
 <div class="layout-fields"><label>Line spacing (pt)<input class="spacing" type="number" min="8" max="60" step="1"></label><label>Line colour<input class="color" type="color"></label><label>Left margin (page widths)<input class="left" type="number" min="0" max="3" step=".05"></label><label>Right margin (page widths)<input class="right" type="number" min="0" max="3" step=".05"></label></div>
 <label>Apply to pages<input class="pages" placeholder="all or 1, 3-5" aria-label="Pages to apply layout"></label>
 <p class="layout-hint">Existing margins are kept if wider. Screenshot layouts reposition inserted images and need pages without handwritten or typed notes.</p>
 <div class="layout-save"><input class="template-name" placeholder="Custom template name" maxlength="80" aria-label="Custom template name"><button class="settings-ok save-template">Save template</button></div>
 <p role="status"></p><div class="settings-actions"><button class="settings-ok apply">Apply layout</button><button class="settings-ok clear">Remove guides</button></div>`;
 const get=s=>dialog.querySelector(s), select=get('select'), status=get('[role="status"]');
 const entries=()=>[...LAYOUT_PRESETS,...custom];
 const populate=()=>{select.replaceChildren();entries().forEach((t,i)=>{const o=document.createElement('option');o.value=i;o.textContent=t.name;select.append(o);});};
 const read=()=>validateLayout({...entries()[+select.value],spacing:+get('.spacing').value,color:get('.color').value,mL:+get('.left').value,mR:+get('.right').value});
 function preview(){
  try{
   const v=read(),w=280,h=360,left=w*v.mL,total=w*(1+v.mL+v.mR);
   const path=layoutLines(v,w,h,v.mL,v.mR).map(([x1,y1,x2,y2])=>`M${x1+left} ${y1}L${x2+left} ${y2}`).join('');
   const content=v.type==='screenshot'
    ? `<rect x="${left+24}" y="35" width="232" height="145" rx="7" fill="#e4ecf9"/><text x="${left+140}" y="112" text-anchor="middle" fill="#52667f" font-size="14">Video screenshot</text>`
    : `<text x="${left+24}" y="52" fill="#172b46" font-size="15">Your PDF page</text><path d="M${left+24} 74h210M${left+24} 92h200M${left+24} 110h180M${left+24} 148h210M${left+24} 166h195M${left+24} 184h206" stroke="#d7dfeb" stroke-width="5"/>`;
   get('.layout-preview').innerHTML=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${h}" style="display:block;width:100%;height:210px" aria-hidden="true"><rect width="${total}" height="${h}" fill="white"/><path d="M${left} 0V${h}M${left+w} 0V${h}" stroke="#e2e8f0"/>${content}<path d="${path}" stroke="${v.color}" stroke-width="${v.lineWidth}" fill="none"/></svg>`;
   get('.layout-preview').setAttribute('aria-label',`${entries()[+select.value].name} preview, ${v.spacing} point spacing, ${v.mL} page widths left margin and ${v.mR} right margin`);
  }catch{}
 }
 function choose(){const t=entries()[+select.value];get('.spacing').value=t.spacing;get('.color').value=t.color;get('.left').value=t.mL;get('.right').value=t.mR;preview();}
 select.onchange=choose;dialog.querySelectorAll('.layout-fields input').forEach(input=>input.oninput=preview);
 get('.pages').value=String(app.currentPageNum || 1);
 get('.save-template').onclick=async()=>{try{const name=get('.template-name').value.trim();if(!name)throw Error('Enter a template name.');const t={...read(),name};if(!await requireProjectPro('Page layouts'))return;const existing=custom.findIndex(v=>v.name===name);if(existing>=0)custom[existing]=t;else custom.push(t);if(custom.length>50)throw Error('Up to 50 custom templates are supported.');localStorage.setItem(KEY,JSON.stringify(custom));populate();select.value=LAYOUT_PRESETS.length+custom.findIndex(v=>v.name===name);choose();status.textContent='Template saved for reuse.';}catch(err){status.textContent=err.message;}};
 async function perform(clear=false){try{if(!await requireProjectPro('Page layouts'))return;if(!app.pdf){showDocumentRequired('Page layouts');return;}const pages=pageSelection(get('.pages').value,app.pages.length);await apply(pages,clear?null:read());dialog.close();}catch(err){status.textContent=err.message;}}
 get('.apply').onclick=()=>perform();get('.clear').onclick=()=>perform(true);
 get('.settings-close').onclick=()=>dialog.close();dialog.addEventListener('keydown',e=>e.stopPropagation());dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 document.body.append(dialog);populate();choose();dialog.showModal();
}
