const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ROOT=path.resolve(__dirname,'..');
test('real background dependency chain loads from extension-root URLs and registers all listeners',()=>{
 const imported=[],listeners=new Map();
 const event=name=>({addListener:fn=>{const list=listeners.get(name)||[];list.push(fn);listeners.set(name,list);}});
 const chrome={runtime:{getURL:p=>'chrome-extension://test/'+p,onMessage:event('message'),onInstalled:event('install'),setUninstallURL(){}},tabs:{onUpdated:event('updated'),onRemoved:event('removed')},action:{onClicked:event('action')},alarms:{onAlarm:event('alarm')}};
 const ctx=vm.createContext({chrome,URL,console,TextEncoder,Uint8Array});
 ctx.importScripts=(...urls)=>{
  for(const url of urls){
   assert(url.startsWith('chrome-extension://test/'),'Worker imports must use explicit extension-root URLs');
   const filename=new URL(url).pathname.slice(1);
   assert(!imported.includes(filename),'No nested/repeated dependency import');
   imported.push(filename);
   vm.runInContext(fs.readFileSync(path.join(ROOT,filename),'utf8'),ctx,{filename});
  }
 };
 vm.runInContext(fs.readFileSync(path.join(ROOT,'background.js'),'utf8'),ctx,{filename:'background.js'});
 assert.deepEqual(imported,['video/notebooks.js','video/dev-config.js','video/pro-access.js','video/auth-config.js','video/upgrade-attribution.js','video/video-links.js','video/auth.js','video/purchase-polling.js','video/pricing-checkout.js','video/slide-scan-background.js','video/background.js']);
 assert(ctx.videoNotebooks);assert(ctx.sidePDFPro);assert(ctx.sidePDFAccount);assert(ctx.sidePDFPurchasePolling);
 assert.equal(listeners.get('alarm').length,1);
 assert.equal(listeners.get('message').length,5);
 assert.equal(listeners.get('install').length,1);
 assert.equal(listeners.get('updated').length,1);
 assert.equal(listeners.get('action').length,1);
 // Local testing may be enabled deliberately; packaging separately enforces false.
 const config=vm.createContext({});
 vm.runInContext(fs.readFileSync(path.join(ROOT,'video/dev-config.js'),'utf8'),config);
 assert.equal(typeof ctx.SIDEPDF_PRO_TEST_MODE,'boolean');
 assert.equal(ctx.SIDEPDF_PRO_TEST_MODE,config.SIDEPDF_PRO_TEST_MODE);
});
