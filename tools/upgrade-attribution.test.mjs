import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {proUpgradeUrl} from '../viewer/pro-promotion.js';

const shared=await readFile(new URL('../video/upgrade-attribution.js',import.meta.url),'utf8');
function setup(navigator={userAgent:'Chrome/140.0.0.0'}){
 const ctx=vm.createContext({URL,navigator});vm.runInContext(shared,ctx);return ctx;
}
test('Edge is distinguished from Chrome despite its Chromium user agent; reduced user agents use brands',()=>{
 const api=setup().sidePDFUpgrade;
 assert.equal(api.browserSource({userAgent:'Mozilla/5.0 Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0'}),'edge_extension');
 assert.equal(api.browserSource({userAgent:'Mozilla/5.0 Chrome/140.0.0.0 Safari/537.36'}),'chrome_extension');
 assert.equal(api.browserSource({userAgent:'Chrome/140.0.0.0 OPR/123.0.0.0'}),'opera_extension');
 assert.equal(api.browserSource({userAgent:'Chrome/140.0.0.0',userAgentData:{brands:[{brand:'Chromium'},{brand:'Microsoft Edge'}]}}),'edge_extension');
 assert.equal(api.browserSource({userAgent:''}),'unknown_extension');
});
test('feature pitches and placements produce separate UTM content values',()=>{
 const expected={'Notebook library':'notebook_library','Shared notebooks':'notebook_library','Video Notes':'video_notes','Editable projects':'editable_projects','Page layouts':'page_layouts','Favourite colours':'favourite_colours','Favourite sizes':'favourite_sizes'};
 for(const [feature,tag] of Object.entries(expected)){
  const url=new URL(proUpgradeUrl(feature,'feature_pitch'));
  assert.equal(url.origin,'https://jotlayer.com');assert.equal(url.pathname,'/sidepdf/pricing');
  assert.equal(url.searchParams.get('utm_medium'),'extension');assert.equal(url.searchParams.get('utm_campaign'),'sidepdf_pro');assert.equal(url.searchParams.get('utm_content'),tag+'_feature_pitch');
 }
 const api=setup().sidePDFUpgrade;
 for(const placement of ['toolbar','settings','whats_new','onboarding'])assert.equal(new URL(api.pricingUrl('general',placement)).searchParams.get('utm_content'),'general_'+placement);
 assert.equal(new URL(api.pricingUrl('slide_scanning','slide_scanner')).searchParams.get('utm_content'),'slide_scanning_slide_scanner');
});
test('pricing attribution uses a fixed destination and known tags without copying unrelated URL data',()=>{
 const api=setup().sidePDFUpgrade;
 const parsed=api.attributionFromUrl(api.pricingUrl('notebook_library','feature_pitch')+'&uid=private&access_token=secret&title=Private+PDF');
 assert.equal(Object.keys(parsed).length,4);assert.equal(parsed.uid,undefined);assert.equal(parsed.access_token,undefined);assert.equal(parsed.title,undefined);
 assert.deepEqual(Object.keys(api.attributionFromUrl('https://attacker.test/?utm_content=video_notes_feature_pitch')),[]);
 const url=new URL(api.pricingFromAttribution({...parsed,utm_source:'spoofed',redirect:'https://attacker.test'}));
 assert.equal(url.searchParams.get('utm_source'),'chrome_extension');assert.equal(url.searchParams.get('utm_content'),'notebook_library_feature_pitch');assert.equal(url.searchParams.has('redirect'),false);
 assert.equal(new URL(api.pricingFromAttribution({utm_content:'private-document-title'})).searchParams.get('utm_content'),'general_toolbar');
});
