import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TOOLBAR_THEMES,resolveTheme,buttonForeground,themePattern} from '../viewer/themes.js';
function luminance(hex){const c=hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;}
test('release default is dark Snowfall with sky-blue buttons while saved presets remain available',()=>{
 const theme=resolveTheme();
 assert.equal(theme.id,'snowfall');
 assert.equal(theme.bg,'#19191c');
 assert.equal(theme.buttonColor,'#38bdf8');
 assert.equal(resolveTheme(null).pattern,'snowflakes');
 assert.equal(resolveTheme({themeId:'default',pattern:'none'}).id,'default');
 assert.equal(resolveTheme({themeId:'summer',pattern:'stripes'}).pattern,'stripes');
});
test('seasonal presets cover four seasons and Christmas with legible button text',()=>{
 assert.deepEqual(TOOLBAR_THEMES.filter(t=>t.season).map(t=>t.season),['Spring','Summer','Autumn','Winter','Holiday']);
 for(const t of TOOLBAR_THEMES){const fg=luminance(buttonForeground(t.accent)),bg=luminance(t.accent);assert((Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05)>=4.5);}
});
test('legacy custom accents still colour both active controls and main buttons',()=>{
 const custom=resolveTheme({themeId:'winter',accent:'#fefefe',pattern:'grid'});
 assert.equal(custom.id,'winter');assert.equal(custom.accent,'#fefefe');assert.equal(custom.buttonColor,'#fefefe');
 assert.equal(custom.buttonFg,'#000000');assert.equal(custom.pattern,'grid');
});
test('custom toolbar, accent and button colours resolve independently with readable foregrounds',()=>{
 const custom=resolveTheme({themeId:'snowfall',bg:'#F0F0F0',accent:'#151515',buttonColor:'#ffdd60',pattern:'grid'});
 assert.equal(custom.bg,'#f0f0f0');assert.equal(custom.fg,'#000000');assert.equal(custom.muted,'#000000');
 assert.equal(custom.accent,'#151515');assert.equal(custom.accentFg,'#ffffff');
 assert.equal(custom.buttonColor,'#ffdd60');assert.equal(custom.buttonFg,'#000000');assert.equal(custom.pattern,'grid');
});
test('invalid theme colours and patterns fall back to preset values',()=>{
 const untrusted='url(https://example.test)';
 const invalid=resolveTheme({themeId:'unknown',bg:untrusted,accent:untrusted,buttonColor:untrusted,pattern:untrusted});
 assert.equal(invalid.id,'default');assert.equal(invalid.bg,'#1b1b1f');assert.equal(invalid.accent,'#3b82f6');
 assert.equal(invalid.buttonColor,'#3b82f6');assert.equal(invalid.pattern,'none');
 for(const p of ['none','grid','dots','stripes','unknown'])assert(!themePattern(p).includes('url('));
});
test('new soft palettes retain all original theme ids and decorative patterns are packaged locally',async()=>{
 const {themePatternSize}=await import('../viewer/themes.js');
 const {readFile}=await import('node:fs/promises');
 const originals=['default','midnight','forest','ocean','spring','summer','autumn','winter'];
 for(const id of originals)assert(TOOLBAR_THEMES.some(t=>t.id===id));
 assert.equal(new Set(TOOLBAR_THEMES.map(t=>t.id)).size,TOOLBAR_THEMES.length);
 assert.equal(TOOLBAR_THEMES.length,16);
 for(const name of ['flowers','stars','snowflakes']){
  assert.equal(resolveTheme({themeId:'default',pattern:name}).pattern,name);
  assert(themePattern(name).includes('/patterns/'+name+'.svg'));
  assert.equal(themePatternSize(name),'96px 48px');
  const svg=await readFile(new URL('../viewer/patterns/'+name+'.svg',import.meta.url),'utf8');
  assert(svg.includes('opacity=".14"'));assert(!/<script|<image|href=/i.test(svg));
 }
});
test('theme toolbar foreground remains readable over the faint decorative strokes',()=>{
 for(const t of TOOLBAR_THEMES){
  const ink=t.pattern==='snowflakes'?'#fff4d6':t.pattern==='flowers'?'#a58aa9':'#a59bc4';
  const rgb=hex=>hex.slice(1).match(/../g).map(v=>parseInt(v,16));
  const [b,p]=[rgb(t.bg),rgb(ink)];
  const blend='#'+b.map((v,i)=>Math.round(v*.86+p[i]*.14).toString(16).padStart(2,'0')).join('');
  const a=luminance(t.fg),c=luminance(blend);
  assert((Math.max(a,c)+.05)/(Math.min(a,c)+.05)>=4.5,t.name);
 }
});
