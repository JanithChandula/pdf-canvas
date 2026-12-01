import { recordThemeApplied } from './rating.js';
const KEY='sidepdf.toolbarTheme.v1';
export const DEFAULT_TOOLBAR_THEME=Object.freeze({themeId:'summer',pattern:'grid'});
export const TOOLBAR_THEMES=[
 {id:'default',name:'Classic',bg:'#1b1b1f',fg:'#ececf1',muted:'#9b9ba6',accent:'#3b82f6',pattern:'none'},
 {id:'midnight',name:'Midnight',bg:'#10182c',fg:'#e9efff',muted:'#a0afcf',accent:'#818cf8',pattern:'none'},
 {id:'forest',name:'Forest',bg:'#122c25',fg:'#e7f5ed',muted:'#9cbfb0',accent:'#38b384',pattern:'grid'},
 {id:'ocean',name:'Ocean',bg:'#102e46',fg:'#e5f5ff',muted:'#9dbed1',accent:'#38bdf8',pattern:'stripes'},
 {id:'spring',name:'Spring bloom',season:'Spring',bg:'#f5eef5',fg:'#352539',muted:'#756179',accent:'#a34e85',pattern:'dots'},
 {id:'summer',name:'Summer coast',season:'Summer',bg:'#073e4a',fg:'#e3fbfc',muted:'#9ac9cf',accent:'#f5b544',pattern:'stripes'},
 {id:'autumn',name:'Autumn amber',season:'Autumn',bg:'#34231d',fg:'#fff0df',muted:'#d0ad8f',accent:'#e89c42',pattern:'stripes'},
 {id:'winter',name:'Winter frost',season:'Winter',bg:'#edf5fc',fg:'#203950',muted:'#59758e',accent:'#3978bd',pattern:'dots'},
 {id:'christmas',name:'Christmas',season:'Holiday',bg:'#173c32',fg:'#fff7e6',muted:'#c3d4bf',accent:'#c93445',pattern:'snowflakes'},
 {id:'blush',name:'Blush rose',bg:'#fff0f4',fg:'#492737',muted:'#845d70',accent:'#c9547e',pattern:'flowers'},
 {id:'lavender',name:'Lavender dream',bg:'#f2edff',fg:'#38294f',muted:'#746188',accent:'#9271c2',pattern:'stars'},
 {id:'peach',name:'Peach blossom',bg:'#fff1e8',fg:'#4c302a',muted:'#886559',accent:'#d78870',pattern:'flowers'},
 {id:'cherry',name:'Cherry velvet',bg:'#352232',fg:'#ffedf7',muted:'#cfabc2',accent:'#ed99c4',pattern:'flowers'},
 {id:'lilac',name:'Moonlit lilac',bg:'#27223e',fg:'#f2edff',muted:'#b9adcf',accent:'#bca4ef',pattern:'stars'},
 {id:'buttercup',name:'Buttercup',bg:'#fff8e7',fg:'#493c27',muted:'#82714e',accent:'#e8b64f',pattern:'flowers'},
];
export function buttonForeground(hex){
 const rgb=hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 const luminance=rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
 return (luminance+.05)/.05 >= 1.05/(luminance+.05) ? '#000000' : '#ffffff';
}
export function resolveTheme(value){
 value=value ?? DEFAULT_TOOLBAR_THEME;
 const preset=TOOLBAR_THEMES.find(t=>t.id===value?.themeId)||TOOLBAR_THEMES[0];
 const accent=/^#[a-f0-9]{6}$/i.test(value?.accent || '')?value.accent:preset.accent;
 const pattern=['none','dots','stripes','grid','flowers','stars','snowflakes'].includes(value?.pattern)?value.pattern:preset.pattern;
 return {...preset,accent,pattern,buttonFg:buttonForeground(accent)};
}
export function themePatternSize(pattern){return ['flowers','stars','snowflakes'].includes(pattern)?'96px 48px':'18px 18px';}
export function themePattern(pattern){
 if(['flowers','stars','snowflakes'].includes(pattern))return `url("${new URL('./patterns/'+pattern+'.svg',import.meta.url).href}")`;
 return pattern==='dots'?'radial-gradient(circle, rgba(128,150,180,.22) 1px, transparent 1px)':pattern==='stripes'?'repeating-linear-gradient(120deg,transparent 0 14px,rgba(128,150,180,.1) 14px 15px)':pattern==='grid'?'linear-gradient(rgba(128,150,180,.08) 1px,transparent 1px),linear-gradient(90deg,rgba(128,150,180,.08) 1px,transparent 1px)':'none';
}
function read(){try{return JSON.parse(localStorage.getItem(KEY)||'null') ?? DEFAULT_TOOLBAR_THEME;}catch{return DEFAULT_TOOLBAR_THEME;}}
function paintToolbar(value){
 const bar=document.getElementById('toolbar'), root=document.documentElement;
 if(!value){
  for(const key of ['--toolbar-bg','--toolbar-fg','--toolbar-muted','--accent','--theme-button-fg','--surface','--surface-hover','--theme-pattern','--theme-pattern-size'])bar.style.removeProperty(key);
  delete bar.dataset.theme;delete bar.dataset.pattern;
  root.style.removeProperty('--ui-primary');root.style.removeProperty('--ui-primary-fg');delete root.dataset.uiTheme;return;
 }
 const theme=resolveTheme(value);
 root.style.setProperty('--ui-primary',theme.accent);root.style.setProperty('--ui-primary-fg',theme.buttonFg);root.dataset.uiTheme=theme.id;
 const light=buttonForeground(theme.bg)==='#000000';
 for(const [key,val] of Object.entries({'--toolbar-bg':theme.bg,'--toolbar-fg':theme.fg,'--toolbar-muted':theme.muted,'--accent':theme.accent,'--theme-button-fg':theme.buttonFg,'--surface':light?'rgba(15,23,42,.05)':'rgba(255,255,255,.07)','--surface-hover':light?'rgba(15,23,42,.1)':'rgba(255,255,255,.13)'}))bar.style.setProperty(key,val);
 bar.dataset.theme=theme.id;bar.dataset.pattern=theme.pattern;
 bar.style.setProperty('--theme-pattern',themePattern(theme.pattern));
 bar.style.setProperty('--theme-pattern-size',themePatternSize(theme.pattern));
}
export function initThemes(){
 async function refresh(){
  try{const state=await chrome.runtime.sendMessage({type:'video-settings-get'});paintToolbar(state?.features?.toolbarThemes!==false?read():null);}
  catch{paintToolbar(read());}
 }
 document.getElementById('btn-themes').onclick=()=>openThemePicker();
 document.addEventListener('sidepdf-theme-changed',refresh);
 document.addEventListener('sidepdf-pro-settings-changed',refresh);
 window.addEventListener('storage',event=>{if(event.key===KEY)void refresh();});
 const timer=setInterval(refresh,10000);window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
 void refresh();
}
export async function openThemePicker(){
 if(document.querySelector('.theme-picker'))return;
 const dialog=document.createElement('dialog');dialog.className='sidepdf-settings theme-picker';dialog.setAttribute('aria-labelledby','theme-title');
 dialog.innerHTML='<div class="settings-heading"><div><h2 id="theme-title">Make SidePDF yours</h2><p>Style your toolbar and main action buttons with matching colours.</p></div><button class="settings-close" aria-label="Close themes">×</button></div><div class="theme-live-preview" aria-label="Toolbar preview"><span>SidePDF</span><span class="theme-preview-tools" aria-hidden="true">↖　✎　▱</span><span class="theme-preview-save">Save</span></div><div class="theme-grid"></div><div class="theme-options"><label>Button colour<input type="color" aria-label="Toolbar button colour"></label><label>Toolbar pattern<select aria-label="Toolbar pattern"><option value="auto">Theme default</option><option value="none">None</option><option value="dots">Dots</option><option value="stripes">Stripes</option><option value="grid">Grid</option><option value="flowers">Flowers</option><option value="stars">Stars</option><option value="snowflakes">Snowflakes</option></select></label></div><p class="theme-status" role="status"></p><div class="settings-actions"><button class="settings-ok theme-apply">Apply theme</button><button class="settings-ok theme-reset">Reset to Classic</button></div>';
 const get=s=>dialog.querySelector(s),grid=get('.theme-grid'),color=get('[type="color"]'),pattern=get('select');
 let selected=resolveTheme(read()).id;
 color.value=resolveTheme(read()).accent;pattern.value=read()?.pattern || 'auto';
 function preview(){
  const value=resolveTheme({themeId:selected,accent:color.value,pattern:pattern.value});
  const bar=get('.theme-live-preview');bar.style.backgroundColor=value.bg;bar.style.color=value.fg;
  bar.style.backgroundImage=themePattern(value.pattern);bar.style.backgroundSize=themePatternSize(value.pattern);
  get('.theme-preview-save').style.background=value.accent;get('.theme-preview-save').style.color=value.buttonFg;
  grid.querySelectorAll('button').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.id===selected)));
 }
 for(const theme of TOOLBAR_THEMES){
  const button=document.createElement('button');button.type='button';button.className='theme-card';button.dataset.id=theme.id;
  const swatch=document.createElement('div');swatch.className='theme-swatch';swatch.style.backgroundColor=theme.bg;swatch.style.color=theme.fg;swatch.style.backgroundImage=themePattern(theme.pattern);swatch.style.backgroundSize=themePatternSize(theme.pattern);
  const dot=document.createElement('span');dot.style.backgroundColor=theme.accent;swatch.append(dot);
  const name=document.createElement('strong');name.textContent=theme.name;
  button.append(swatch,name);
  if(theme.season){const badge=document.createElement('small');badge.textContent=theme.season;button.append(badge);}
  button.onclick=()=>{selected=theme.id;color.value=theme.accent;pattern.value='auto';preview();};grid.append(button);
 }
 color.oninput=preview;pattern.onchange=preview;
 get('.theme-apply').onclick=async()=>{
  try{
     const value={themeId:selected,accent:color.value,pattern:pattern.value};
   localStorage.setItem(KEY,JSON.stringify(value));paintToolbar(value);document.dispatchEvent(new Event('sidepdf-theme-changed'));dialog.close();recordThemeApplied(value);
  }catch{get('.theme-status').textContent='Could not save theme. Check browser storage and try again.';}
 };
 get('.theme-reset').onclick=()=>{selected='default';color.value=TOOLBAR_THEMES[0].accent;pattern.value='auto';preview();};
 get('.settings-close').onclick=()=>dialog.close();dialog.addEventListener('keydown',event=>event.stopPropagation());dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 document.body.append(dialog);preview();dialog.showModal();
}
