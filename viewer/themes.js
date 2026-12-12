import { recordThemeApplied } from './rating.js';
const KEY='sidepdf.toolbarTheme.v1';
export const DEFAULT_TOOLBAR_THEME=Object.freeze({themeId:'snowfall',pattern:'snowflakes'});
export const TOOLBAR_THEMES=[
 {id:'default',name:'Classic',bg:'#1b1b1f',fg:'#ececf1',muted:'#9b9ba6',accent:'#3b82f6',pattern:'none'},
 {id:'snowfall',name:'Snowfall',bg:'#19191c',fg:'#ececf1',muted:'#a4a4af',accent:'#38bdf8',pattern:'snowflakes'},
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
function hexOr(value, fallback) {
  return typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value) ? value.toLowerCase() : fallback;
}
export function resolveTheme(value) {
  value ??= DEFAULT_TOOLBAR_THEME;
  const preset = TOOLBAR_THEMES.find(theme => theme.id === value.themeId) ?? TOOLBAR_THEMES[0];
  const bg = hexOr(value.bg, preset.bg);
  const customForeground = bg === preset.bg ? null : buttonForeground(bg);
  const accent = hexOr(value.accent, preset.accent);
  // Saved themes from earlier versions used one colour for both roles.
  const buttonColor = hexOr(value.buttonColor, accent);
  const pattern = ['none','dots','stripes','grid','flowers','stars','snowflakes'].includes(value.pattern)
    ? value.pattern : preset.pattern;
  return {
    ...preset, bg, fg:customForeground ?? preset.fg, muted:customForeground ?? preset.muted,
    accent, accentFg:buttonForeground(accent), buttonColor, buttonFg:buttonForeground(buttonColor), pattern,
  };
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
  for(const key of ['--toolbar-bg','--toolbar-fg','--toolbar-muted','--accent','--theme-accent-fg','--surface','--surface-hover','--theme-pattern','--theme-pattern-size'])bar.style.removeProperty(key);
  delete bar.dataset.theme;delete bar.dataset.pattern;
  root.style.removeProperty('--ui-primary');root.style.removeProperty('--ui-primary-fg');delete root.dataset.uiTheme;return;
 }
 const theme=resolveTheme(value);
 root.style.setProperty('--ui-primary',theme.buttonColor);root.style.setProperty('--ui-primary-fg',theme.buttonFg);root.dataset.uiTheme=theme.id;
 const light=buttonForeground(theme.bg)==='#000000';
 for(const [key,val] of Object.entries({'--toolbar-bg':theme.bg,'--toolbar-fg':theme.fg,'--toolbar-muted':theme.muted,'--accent':theme.accent,'--theme-accent-fg':theme.accentFg,'--surface':light?'rgba(15,23,42,.05)':'rgba(255,255,255,.07)','--surface-hover':light?'rgba(15,23,42,.1)':'rgba(255,255,255,.13)'}))bar.style.setProperty(key,val);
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
export function openThemePicker() {
  if (document.querySelector('.theme-picker')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'sidepdf-settings theme-picker';
  dialog.setAttribute('aria-labelledby', 'theme-title');
  dialog.innerHTML = `
    <div class="settings-heading">
      <div><h2 id="theme-title">Make SidePDF yours</h2><p>Choose separate colours for your toolbar, active tools and main buttons.</p></div>
      <button type="button" class="settings-close" aria-label="Close themes">×</button>
    </div>
    <div class="theme-live-preview" aria-label="Toolbar preview">
      <span>SidePDF</span>
      <span class="theme-preview-tools" aria-hidden="true"><span class="theme-preview-active">↖</span><span>✎</span><span>▱</span></span>
      <span class="theme-preview-save">Save</span>
    </div>
    <div class="theme-grid"></div>
    <div class="theme-options">
      <label>Toolbar background<input name="background" type="color"></label>
      <label>Accent colour<input name="accent" type="color"></label>
      <label>Button colour<input name="buttonColor" type="color"></label>
      <label>Toolbar pattern<select>
        <option value="auto">Theme default</option><option value="none">None</option><option value="dots">Dots</option>
        <option value="stripes">Stripes</option><option value="grid">Grid</option><option value="flowers">Flowers</option>
        <option value="stars">Stars</option><option value="snowflakes">Snowflakes</option>
      </select></label>
    </div>
    <p class="theme-status" role="status"></p>
    <div class="settings-actions">
      <button type="button" class="settings-ok theme-apply">Apply theme</button>
      <button type="button" class="settings-ok theme-reset">Reset to default</button>
    </div>`;

  const get = selector => dialog.querySelector(selector);
  const grid = get('.theme-grid');
  const background = get('[name="background"]');
  const accent = get('[name="accent"]');
  const buttonColor = get('[name="buttonColor"]');
  const pattern = get('select');
  let selected;

  function currentOptions() {
    return {themeId:selected, bg:background.value, accent:accent.value, buttonColor:buttonColor.value, pattern:pattern.value};
  }

  function preview() {
    const theme = resolveTheme(currentOptions());
    const bar = get('.theme-live-preview');
    bar.style.backgroundColor = theme.bg;
    bar.style.color = theme.fg;
    bar.style.backgroundImage = themePattern(theme.pattern);
    bar.style.backgroundSize = themePatternSize(theme.pattern);
    const activeTool = get('.theme-preview-active');
    activeTool.style.backgroundColor = theme.accent;
    activeTool.style.color = theme.accentFg;
    const save = get('.theme-preview-save');
    save.style.backgroundColor = theme.buttonColor;
    save.style.color = theme.buttonFg;
    grid.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.id === selected)));
  }

  function selectTheme(value) {
    const theme = resolveTheme(value);
    selected = theme.id;
    background.value = theme.bg;
    accent.value = theme.accent;
    buttonColor.value = theme.buttonColor;
    pattern.value = value.pattern === theme.pattern ? theme.pattern : 'auto';
    preview();
  }

  for (const theme of TOOLBAR_THEMES) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'theme-card';
    card.dataset.id = theme.id;
    const swatch = document.createElement('div');
    swatch.className = 'theme-swatch';
    swatch.style.backgroundColor = theme.bg;
    swatch.style.backgroundImage = themePattern(theme.pattern);
    swatch.style.backgroundSize = themePatternSize(theme.pattern);
    const dot = document.createElement('span');
    dot.style.backgroundColor = theme.accent;
    swatch.append(dot);
    const name = document.createElement('strong');
    name.textContent = theme.name;
    card.append(swatch, name);
    if (theme.season) {
      const badge = document.createElement('small');
      badge.textContent = theme.season;
      card.append(badge);
    }
    card.onclick = () => selectTheme({themeId:theme.id});
    grid.append(card);
  }

  for (const input of [background, accent, buttonColor]) input.oninput = preview;
  pattern.onchange = preview;
  get('.theme-apply').onclick = () => {
    try {
      const value = currentOptions();
      localStorage.setItem(KEY, JSON.stringify(value));
      paintToolbar(value);
      document.dispatchEvent(new Event('sidepdf-theme-changed'));
      dialog.close();
      recordThemeApplied(value);
    } catch {
      get('.theme-status').textContent = 'Could not save theme. Check browser storage and try again.';
    }
  };
  get('.theme-reset').onclick = () => selectTheme(DEFAULT_TOOLBAR_THEME);
  get('.settings-close').onclick = () => dialog.close();
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('close', () => dialog.remove(), {once:true});
  document.body.append(dialog);
  selectTheme(read());
  dialog.showModal();
}
