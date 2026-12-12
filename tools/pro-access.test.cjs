const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync('video/pro-access.js','utf8');
function setup(pro = false, testing = false) {
  const records = new Map();
  const account = {pro};
  const context = vm.createContext({
    SIDEPDF_PRO_TEST_MODE:testing,
    sidePDFAccount:{async status(){return {...account, user:{id:'private-user'}};}},
    videoNotebooks:{
      async get(id) { return records.get(id); },
      async change(id,fn) { const value=fn(records.get(id)); records.set(id,value); return value; },
    },
  });
  vm.runInContext(source, context);
  return {access:context.sidePDFPro, records, account, context};
}
test('free users can toggle Video Notes and the preference is remembered',async()=>{
  const h=setup();assert.equal((await h.access.state()).enabled,true);
  assert.equal((await h.access.setEnabled(false)).enabled,false);
  assert.equal((await h.access.state()).enabled,false);
  assert.equal((await h.access.setEnabled(true)).enabled,true);
});
test('free users can access notebooks, editable projects and layouts in the editor',async()=>{
  const h=setup();
  const {pro,features}=await h.access.state();
  assert.equal(pro,false);
  for(const key of ['sharedNotebooks','editableProjects','pageLayouts'])assert.equal(features[key],true);
});
test('verified Pro defaults on, remembers off and permits re-enabling',async()=>{
  const h=setup(true);assert.equal((await h.access.state()).enabled,true);
  assert.equal((await h.access.setEnabled(false)).enabled,false);
  assert.equal((await h.access.state()).enabled,false);
  assert.equal((await h.access.setEnabled(true)).enabled,true);
});
test('stale licence data cannot grant access and feature flags never contain account data',async()=>{
  const h=setup();
  h.records.set('pro-licence',{payload:{tier:'pro',product:'sidepdf'}});
  assert.equal((await h.access.state()).pro,false);
  h.account.pro=true;
  const state=await h.access.state();
  assert.equal(state.pro,true);assert.equal(state.user,undefined);
  h.account.pro=false;
  assert.equal((await h.access.state()).pro,false);
});

test('local testing unlock defaults all features on and toggles persist independently',async()=>{
 const h=await setup(false,true);
 let state=await h.access.state();
 assert.equal(state.testing,true);assert.equal(state.pro,true);
 for(const name of ['videoNotes','editableProjects','sharedNotebooks','pageLayouts','toolbarThemes'])assert.equal(state.features[name],true);
 await h.access.setEnabled(false,'editableProjects');state=await h.access.state();
 assert.equal(state.features.editableProjects,false);assert.equal(state.features.videoNotes,true);assert.equal(state.features.sharedNotebooks,true);
 await h.access.setEnabled(false,'sharedNotebooks');assert.equal((await h.access.state()).features.sharedNotebooks,false);
 await h.access.setEnabled(true,'editableProjects');assert.equal((await h.access.state()).features.editableProjects,true);
 await assert.rejects(h.access.setEnabled(true,'unknown'),/Unknown/);
});

test('themes are available free and can be toggled without unlocking paid features',async()=>{
 const h=await setup(false);
 const state=await h.access.state();assert.equal(state.pro,false);assert.equal(state.features.toolbarThemes,true);
 assert.equal((await h.access.setEnabled(false,'toolbarThemes')).features.toolbarThemes,false);
 const enabled=await h.access.setEnabled(true,'toolbarThemes');assert.equal(enabled.features.toolbarThemes,true);assert.equal(enabled.requiresPro,undefined);assert.equal(enabled.pro,false);
});
test('local checkbox defaults Free, persists Pro preview and is ignored in store builds',async()=>{
 const h=await setup();h.context.SIDEPDF_PRO_TEST_CONTROLS=true;
 assert.equal((await h.access.state()).pro,false);
 assert.equal((await h.access.state()).testingAvailable,true);
 assert.equal((await h.access.setTesting(true)).pro,true);
 assert.equal(h.records.get('pro-testing-v1').enabled,true);
 assert.equal((await h.access.setTesting(false)).pro,false);
 await h.access.setTesting(true);
 h.context.SIDEPDF_PRO_TEST_CONTROLS=false;
 h.account.pro=false;
 assert.equal((await h.access.state()).pro,false);
 assert.equal((await h.access.state()).testingAvailable,false);
 await assert.rejects(h.access.setTesting(true),/unavailable/);
});

test('developer controls allow a real purchase to unlock Pro with preview switched off',async()=>{
  const h=setup(true);
  h.context.SIDEPDF_PRO_TEST_CONTROLS=true;
  assert.equal((await h.access.setTesting(false)).pro,true);
});
