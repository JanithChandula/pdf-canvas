import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TOOLBAR_THEMES,resolveTheme,buttonForeground,themePattern} from '../viewer/themes.js';
function luminance(hex){const c=hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;}
test('release default is Summer Coast grid while explicit saved choices remain unchanged',()=>{
 assert.equal(resolveTheme().id,'summer');
 assert.equal(resolveTheme(null).pattern,'grid');
 assert.equal(resolveTheme({themeId:'default',pattern:'none'}).id,'default');
 assert.equal(resolveTheme({themeId:'summer',pattern:'stripes'}).pattern,'stripes');
});
test('seasonal presets cover four seasons and Christmas with legible button text',()=>{
 assert.deepEqual(TOOLBAR_THEMES.filter(t=>t.season).map(t=>t.season),['Spring','Summer','Autumn','Winter','Holiday']);
 for(const t of TOOLBAR_THEMES){const fg=luminance(buttonForeground(t.accent)),bg=luminance(t.accent);assert((Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05)>=4.5);}
});
test('custom accent and pattern are bounded to safe colour/gradient data',()=>{
 const custom=resolveTheme({themeId:'winter',accent:'#fefefe',pattern:'grid'});
 assert.equal(custom.id,'winter');assert.equal(custom.accent,'#fefefe');assert.equal(custom.buttonFg,'#000000');assert.equal(custom.pattern,'grid');
 const invalid=resolveTheme({themeId:'unknown',accent:'url(https://example.test)',pattern:'url(https://example.test)'});
 assert.equal(invalid.id,'default');assert.equal(invalid.accent,'#3b82f6');assert.equal(invalid.pattern,'none');
 for(const p of ['none','grid','dots','stripes','unknown'])assert(!themePattern(p).includes('url('));
});
test('new soft palettes retain all original theme ids and decorative patterns are packaged locally',async()=>{
 const {themePatternSize}=await import('../viewer/themes.js');
 const {readFile}=await import('node:fs/promises');
 const originals=['default','midnight','forest','ocean','spring','summer','autumn','winter'];
 for(const id of originals)assert(TOOLBAR_THEMES.some(t=>t.id===id));
 assert.equal(new Set(TOOLBAR_THEMES.map(t=>t.id)).size,TOOLBAR_THEMES.length);
 assert.equal(TOOLBAR_THEMES.length,15);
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
