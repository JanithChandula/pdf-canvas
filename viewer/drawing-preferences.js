import {showProPitch} from './project-ui.js';
const KEY='sidepdf.drawingPreferences.v1';
const TOOLS=['pen','arrow','box'];
export const DEFAULT_DRAWING_COLORS=['#d22f2f','#2563eb','#16a34a'];
export const DEFAULT_DRAWING_SIZES=[1,3,6];
const colorValue=value=>typeof value==='string' && /^#[a-f0-9]{6}$/i.test(value) ? value.toLowerCase() : null;
const sizeValue=value=>typeof value==='number' && Number.isFinite(value) && value>=1 && value<=14 ? Math.round(value*2)/2 : null;
const unique=values=>[...new Set(values)];

export function normalizeDrawingPreferences(value={}) {
  const source=value && typeof value==='object' ? value : {};
  const favorites=unique((Array.isArray(source.favorites)?source.favorites:Array.isArray(source.colors)?source.colors:[]).map(colorValue).filter(v=>v && !DEFAULT_DRAWING_COLORS.includes(v)));
  const recentColors=Array.isArray(source.recentColors)?unique(source.recentColors.map(colorValue).filter(Boolean)).slice(0,2):[];
  const sizes={},sizePresets={};
  for(const tool of TOOLS){
    sizes[tool]=sizeValue(source.sizes?.[tool]) ?? 3;
    const custom=Array.isArray(source.sizePresets?.[tool])?unique(source.sizePresets[tool].map(sizeValue).filter(v=>v!==null && !DEFAULT_DRAWING_SIZES.includes(v))):[];
    sizePresets[tool]=[...DEFAULT_DRAWING_SIZES,...custom];
  }
  const cursor=typeof source.crosshairSize==='number' && Number.isFinite(source.crosshairSize) ? source.crosshairSize : 20;
  return {color:colorValue(source.color)||'#d22f2f',favorites,recentColors,sizes,sizePresets,crosshairSize:Math.round(Math.max(8,Math.min(48,cursor))/2)*2};
}

export function createDrawingPreferences(storage) {
  if(storage===undefined){try{storage=globalThis.localStorage;}catch{}}
  let saved;
  try{saved=JSON.parse(storage.getItem(KEY)||'null');}catch{}
  let state=normalizeDrawingPreferences(saved);
  const persist=()=>{try{storage.setItem(KEY,JSON.stringify(state));return true;}catch{return false;}};
  return {
    get state(){return structuredClone(state);},
    setColor(color,{remember=true}={}){const v=colorValue(color);if(v){state.color=v;if(remember)state.recentColors=[v,...state.recentColors.filter(c=>c!==v)].slice(0,2);return persist();}return false;},
    setSize(tool,size){const v=sizeValue(size);if(TOOLS.includes(tool) && v!==null){state.sizes[tool]=v;return persist();}return false;},
    setCrosshair(size){state.crosshairSize=normalizeDrawingPreferences({crosshairSize:size}).crosshairSize;return persist();},
    saveColor(color=state.color){
      const v=colorValue(color);if(!v || DEFAULT_DRAWING_COLORS.includes(v) || state.favorites.includes(v))return false;
      state.favorites.push(v);
      return persist();
    },
    removeColor(color){state.favorites=state.favorites.filter(v=>v!==color);return persist();},
    saveSize(tool){if(!TOOLS.includes(tool))return false;const list=state.sizePresets[tool],size=state.sizes[tool];if(!list.includes(size))list.push(size);return persist();},
    removeSize(tool,size){if(!TOOLS.includes(tool) || DEFAULT_DRAWING_SIZES.includes(size))return false;state.sizePresets[tool]=state.sizePresets[tool].filter(v=>v!==size);return persist();},
  };
}

export function crosshairSvg(size) {
  size=normalizeDrawingPreferences({crosshairSize:size}).crosshairSize;
  const center=size/2,path=`M${center} 1V${center-1.5}M${center} ${center+1.5}V${size-1}M1 ${center}H${center-1.5}M${center+1.5} ${center}H${size-1}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><path d="${path}" fill="none" stroke="white" stroke-width="3"/><path d="${path}" fill="none" stroke="#111" stroke-width="1"/></svg>`;
}
export function crosshairCursor(size) {
  const normalized=normalizeDrawingPreferences({crosshairSize:size}).crosshairSize;
  return `url("data:image/svg+xml,${encodeURIComponent(crosshairSvg(normalized))}") ${normalized/2} ${normalized/2}, crosshair`;
}

export function drawingPresetChoices(state,tool,pro=false) {
  const custom=state.sizePresets[tool].filter(size=>!DEFAULT_DRAWING_SIZES.includes(size));
  return {colors:pro?state.favorites:state.favorites.slice(0,1),sizes:[...DEFAULT_DRAWING_SIZES,...(pro?custom:custom.slice(0,1))].sort((a,b)=>a-b)};
}

async function readDrawingAccess(){
  try{const state=await globalThis.chrome?.runtime?.sendMessage({type:'video-settings-get'});return state?.ok!==false && state?.pro===true;}catch{return false;}
}

export function initDrawingControls(app,{readAccess=readDrawingAccess,pitch=showProPitch}={}) {
  const preferences=createDrawingPreferences(),$=id=>document.getElementById(id);
  const color=$('pen-color'),size=$('pen-size');
  const bar=document.createElement('section');bar.className='drawing-presets';bar.setAttribute('aria-label','Drawing presets');
  bar.innerHTML=`<span class="drawing-tool-label"></span><div class="drawing-colors" role="group" aria-label="Drawing colours"><span class="drawing-label">Colours</span><div class="drawing-recent-colors" role="group" aria-label="Recent colours"></div><div class="drawing-color-list" role="group" aria-label="Standard colours"></div><div class="drawing-favorite-colors" role="group" aria-label="Favourite colours"></div><button class="drawing-save-color" type="button" aria-label="Add favourite colour" title="Choose and save a favourite colour">＋</button></div><div class="drawing-sizes" role="group" aria-label="Saved drawing sizes"><span class="drawing-label">Sizes</span><div class="drawing-size-list"></div><button class="drawing-save-size" type="button" aria-label="Save current size" title="Save current size">＋</button></div><button class="drawing-edit" type="button" aria-pressed="false">Edit presets</button><button class="drawing-cursor" type="button">Cursor size</button><span class="drawing-presets-status" role="status"></span>`;
  $('toolbar').after(bar);
  let editing=false,pro=false,accessRequest;
  function refreshAccess(){
    if(!accessRequest)accessRequest=Promise.resolve().then(readAccess).then(value=>{pro=value===true;render();return pro;},()=>{pro=false;render();return false;}).finally(()=>{accessRequest=null;});
    return accessRequest;
  }
  const get=selector=>bar.querySelector(selector);
  get('.drawing-colors').insertBefore($('pen-color-wrap'),get('.drawing-recent-colors'));
  $('pen-color-wrap').title='Colour mixer';color.setAttribute('aria-label','Colour mixer');
  get('.drawing-sizes').insertBefore($('pen-size-wrap'),get('.drawing-size-list'));
  function stored(ok){get('.drawing-presets-status').textContent=ok?'':'Preferences are available this session; browser storage is unavailable.';}
  function applyCursor(){document.documentElement.style.setProperty('--drawing-crosshair',crosshairCursor(preferences.state.crosshairSize));}
  function activeTool(){return TOOLS.includes(app.tool) ? app.tool : 'pen';}
  function selectColor(value,options){app.penColor=value;color.value=value;stored(preferences.setColor(value,options));render();}
  function selectSize(value){app.penSize=value;size.value=String(value);stored(preferences.setSize(activeTool(),value));render();}
  function render(){
    const state=preferences.state,tool=activeTool(),choices=drawingPresetChoices(state,tool,pro);
    get('.drawing-tool-label').textContent=({pen:'Pen',arrow:'Arrow',box:'Box',text:'Text'})[app.tool]||'Drawing';
    const sizes=get('.drawing-size-list');sizes.replaceChildren();
    const names={'#d22f2f':'Red','#2563eb':'Blue','#16a34a':'Green'};
    function renderColors(selector,values,kind){
      const list=get(selector);list.replaceChildren();
      for(const value of values){
        const wrap=document.createElement('span');wrap.className='drawing-preset';
        const button=document.createElement('button');button.type='button';button.className='drawing-color';button.style.setProperty('--preset-color',value);
        const label=names[value]||value;button.title=(kind?kind+' colour: ':'')+label;button.setAttribute('aria-label',kind?'Use '+kind.toLowerCase()+' colour '+label:'Use '+label);button.setAttribute('aria-pressed',String(app.penColor===value));
        button.onclick=()=>{selectColor(value);get(selector).querySelector(`[data-color="${value}"]`)?.focus();};button.dataset.color=value;wrap.append(button);
        if(editing && kind==='Favourite'){const remove=document.createElement('button');remove.type='button';remove.className='drawing-remove';remove.textContent='×';remove.setAttribute('aria-label','Remove favourite colour '+label);remove.onclick=()=>{stored(preferences.removeColor(value));render();};wrap.append(remove);}
        list.append(wrap);
      }
    }
    renderColors('.drawing-recent-colors',state.recentColors,'Recent');
    renderColors('.drawing-color-list',DEFAULT_DRAWING_COLORS,'');
    renderColors('.drawing-favorite-colors',choices.colors,'Favourite');
    for(const value of choices.sizes){
      const wrap=document.createElement('span');wrap.className='drawing-preset';
      const button=document.createElement('button');button.type='button';button.className='drawing-size';button.textContent=value+' pt';button.dataset.size=value;button.setAttribute('aria-label',`Use ${value} point ${tool} size`);button.setAttribute('aria-pressed',String(app.penSize===value));
      button.onclick=()=>{selectSize(value);sizes.querySelector(`[data-size="${value}"]`)?.focus();};wrap.append(button);
      if(editing && !DEFAULT_DRAWING_SIZES.includes(value)){const remove=document.createElement('button');remove.type='button';remove.className='drawing-remove';remove.textContent='×';remove.setAttribute('aria-label',`Remove saved ${value} point ${tool} size`);remove.onclick=()=>{stored(preferences.removeSize(tool,value));render();};wrap.append(remove);}
      sizes.append(wrap);
    }
    const saveColor=get('.drawing-save-color'),saveSize=get('.drawing-save-size');
    saveColor.disabled=false;saveColor.title='Choose and save a favourite colour';
    saveSize.disabled=false;saveSize.title='Choose and save a favourite '+tool+' size';
  }
  function openFavoriteMixer(){
    if(document.querySelector('.drawing-favorite-dialog'))return;
    const dialog=document.createElement('dialog');dialog.className='sidepdf-settings drawing-favorite-dialog';dialog.setAttribute('aria-labelledby','favorite-color-title');
    dialog.innerHTML='<div class="settings-heading"><h2 id="favorite-color-title">Favourite colour</h2><button class="settings-close" type="button" aria-label="Close favourite colour">×</button></div><p>Choose a colour with the mixer, then save it for quick access.</p><div class="favorite-color-fields"><label>Colour mixer<input class="favorite-color-mixer" type="color" aria-label="Favourite colour mixer"></label><label>Hex colour<input class="favorite-color-hex" type="text" maxlength="7" spellcheck="false" placeholder="#a968e8" aria-describedby="favorite-color-status"></label></div><p id="favorite-color-status" role="status"></p><div class="settings-actions"><button class="settings-ok favorite-color-save" type="button">Save favourite</button></div>';
    const input=dialog.querySelector('.favorite-color-mixer'),hex=dialog.querySelector('.favorite-color-hex'),save=dialog.querySelector('.favorite-color-save'),status=dialog.querySelector('[role="status"]');
    let saving=false;
    input.value=app.penColor;hex.value=app.penColor;
    function paint(){
      const value=colorValue(hex.value),visible=drawingPresetChoices(preferences.state,activeTool(),pro).colors;
      save.disabled=saving || !value || DEFAULT_DRAWING_COLORS.includes(value) || visible.includes(value);
      status.textContent=!value?'Enter a hex colour such as #a968e8.':DEFAULT_DRAWING_COLORS.includes(value)?'This colour is already in the standard palette.':visible.includes(value)?'This colour is already a favourite.':'';
    }
    input.oninput=()=>{hex.value=input.value;paint();};input.onchange=input.oninput;
    hex.oninput=()=>{const value=colorValue(hex.value);if(value)input.value=value;paint();};
    save.onclick=async()=>{
      if(save.disabled || saving)return;
      const value=colorValue(hex.value);saving=true;paint();
      try{
        const allowed=await refreshAccess();if(!dialog.open)return;
        const favorites=preferences.state.favorites;
        if(!allowed && favorites.length>=1){pitch('Favourite colours');return;}
        if(!favorites.includes(value))stored(preferences.saveColor(value));
        selectColor(value);dialog.close();
      }finally{saving=false;if(dialog.open)paint();}
    };
    dialog.querySelector('.settings-close').onclick=()=>dialog.close();
    dialog.addEventListener('keydown',event=>event.stopPropagation());dialog.addEventListener('close',()=>{dialog.remove();get('.drawing-save-color').focus();},{once:true});
    document.body.append(dialog);paint();dialog.showModal();
    try{input.showPicker?.();}catch{ /* The visible mixer remains available if automatic opening is unsupported. */ }
  }
  function openFavoriteSize(){
    if(document.querySelector('.drawing-size-dialog'))return;
    const tool=activeTool(),dialog=document.createElement('dialog');dialog.className='sidepdf-settings drawing-size-dialog';dialog.setAttribute('aria-labelledby','favorite-size-title');
    dialog.innerHTML=`<div class="settings-heading"><h2 id="favorite-size-title">Favourite ${tool} size</h2><button class="settings-close" type="button" aria-label="Close favourite size">×</button></div><p>Choose a size, then save it for quick access.</p><label>Size (pt)<input class="favorite-size-value" type="number" min="1" max="14" step="0.5" aria-describedby="favorite-size-status"></label><input class="favorite-size-range" type="range" min="1" max="14" step="0.5" aria-label="Favourite ${tool} size"><div class="favorite-size-preview" aria-hidden="true"><span></span></div><p id="favorite-size-status" role="status"></p><div class="settings-actions"><button class="settings-ok favorite-size-save" type="button">Save favourite</button></div>`;
    const input=dialog.querySelector('.favorite-size-value'),range=dialog.querySelector('.favorite-size-range'),save=dialog.querySelector('.favorite-size-save'),status=dialog.querySelector('[role="status"]');
    let saving=false;input.value=app.penSize;range.value=app.penSize;
    function paint(){
      const value=sizeValue(Number(input.value)),visible=drawingPresetChoices(preferences.state,tool,pro).sizes;
      save.disabled=saving || value===null || visible.includes(value);
      if(value!==null){range.value=value;dialog.querySelector('.favorite-size-preview span').style.height=value+'px';}
      status.textContent=value===null?'Choose a size from 1 to 14 pt.':visible.includes(value)?'This size is already available in the toolbar.':'';
    }
    input.oninput=paint;range.oninput=()=>{input.value=range.value;paint();};
    save.onclick=async()=>{
      if(save.disabled || saving)return;
      const value=sizeValue(Number(input.value));saving=true;paint();
      try{
        const allowed=await refreshAccess();if(!dialog.open)return;
        const custom=preferences.state.sizePresets[tool].filter(size=>!DEFAULT_DRAWING_SIZES.includes(size));
        if(!allowed && custom.length>=1){pitch('Favourite sizes');return;}
        stored(preferences.setSize(tool,value));stored(preferences.saveSize(tool));
        if(activeTool()===tool){app.penSize=value;size.value=String(value);}
        render();dialog.close();
      }finally{saving=false;if(dialog.open)paint();}
    };
    dialog.querySelector('.settings-close').onclick=()=>dialog.close();
    dialog.addEventListener('keydown',event=>event.stopPropagation());dialog.addEventListener('close',()=>{dialog.remove();get('.drawing-save-size').focus();},{once:true});
    document.body.append(dialog);paint();dialog.showModal();
  }
  color.addEventListener('input',()=>selectColor(color.value,{remember:false}));
  color.addEventListener('change',()=>selectColor(color.value));
  size.addEventListener('input',()=>selectSize(Number(size.value)));
  get('.drawing-save-color').onclick=openFavoriteMixer;
  get('.drawing-save-size').onclick=openFavoriteSize;
  get('.drawing-edit').onclick=()=>{editing=!editing;get('.drawing-edit').textContent=editing?'Done':'Edit presets';get('.drawing-edit').setAttribute('aria-pressed',String(editing));render();};
  get('.drawing-cursor').onclick=()=>{
    if(document.querySelector('.drawing-cursor-settings'))return;
    const dialog=document.createElement('dialog');dialog.className='sidepdf-settings drawing-cursor-settings';dialog.setAttribute('aria-labelledby','drawing-cursor-title');
    dialog.innerHTML='<div class="settings-heading"><h2 id="drawing-cursor-title">Drawing cursor</h2><button class="settings-close" aria-label="Close cursor settings">×</button></div><p>Adjust the crosshair for the pen, arrow and box tools.</p><label for="crosshair-size">Crosshair size <output></output></label><input id="crosshair-size" type="range" min="8" max="48" step="2"><div class="drawing-cursor-preview"><img alt="Crosshair preview"><span>Move here to try it</span></div><p class="drawing-cursor-hint">Cursor size does not change stroke thickness.</p><div class="settings-actions"><button class="settings-ok">Done</button></div>';
    const range=dialog.querySelector('input'),output=dialog.querySelector('output'),preview=dialog.querySelector('img');
    function paint(){const value=preferences.state.crosshairSize;range.value=value;output.value=value+' px';preview.src='data:image/svg+xml,'+encodeURIComponent(crosshairSvg(value));}
    range.oninput=()=>{stored(preferences.setCrosshair(Number(range.value)));applyCursor();paint();};
    dialog.querySelector('.settings-close').onclick=()=>dialog.close();dialog.querySelector('.settings-ok').onclick=()=>dialog.close();
    dialog.addEventListener('keydown',event=>event.stopPropagation());dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    document.body.append(dialog);paint();dialog.showModal();
  };
  app.penColor=preferences.state.color;color.value=app.penColor;applyCursor();
  const controls={toolChanged(tool){if(TOOLS.includes(tool)){app.penSize=preferences.state.sizes[tool];size.value=String(app.penSize);const label=tool[0].toUpperCase()+tool.slice(1)+' size';size.setAttribute('aria-label',label);$('pen-size-wrap').title=label;}render();}};
  controls.refreshAccess=refreshAccess;
  document.addEventListener?.('sidepdf-pro-settings-changed',()=>{void refreshAccess();});
  document.addEventListener?.('visibilitychange',()=>{if(document.visibilityState==='visible')void refreshAccess();});
  controls.toolChanged(app.tool);controls.ready=refreshAccess();return controls;
}
