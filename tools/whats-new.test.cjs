const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const GIFT_KEY = 'sidepdf.christmasGift.2026.v1';
const source = fs.readFileSync('viewer/whats-new.js', 'utf8')
  .split('function showRelease(version)')[0]
  .replace(/^import .*;$/gm, '').replaceAll('export ', '');
function setup(initial = {}, version = '1.2.4') {
  const saved = new Map(Object.entries(initial));
  const shown = [];
  const events = {};
  const context = vm.createContext({
    chrome: { runtime: { getManifest: () => ({ version }) } },
    document: { visibilityState: 'visible', addEventListener: (k, cb) => events[k] = cb,
      removeEventListener: k => delete events[k] },
    navigator: { locks: { request: async (_key, callback) => callback() } },
    localStorage: { getItem: k => saved.get(k) || null, setItem: (k, v) => saved.set(k, v) },
    showRelease: version => shown.push(version),
  });
  vm.runInContext(source, context);
  return { context, shown, saved, events };
}
test('fresh installation records baseline without competing with onboarding', async () => {
  const h = setup(); await h.context.initWhatsNew();
  assert.equal(h.shown.length, 0);
  assert.equal(h.saved.get('pdfnt.whatsNew.version'), '1.2.4');
});
test('existing users migrating from older releases see it once', async () => {
  const h = setup({ 'pdfnt.onboarded.v1': '1' });
  await h.context.initWhatsNew(); await h.context.initWhatsNew();
  assert.deepEqual(h.shown, ['1.2.4']);
});
test('version update shows once; unfinished onboarding takes priority', async () => {
  const h = setup({ 'pdfnt.whatsNew.version': '1.2.3' });
  await h.context.initWhatsNew(); assert.equal(h.shown.length, 0);
  h.saved.set('pdfnt.onboarded.v1', '1');
  await h.context.initWhatsNew(); await h.context.initWhatsNew();
  assert.deepEqual(h.shown, ['1.2.4']);
});
test('background tab waits until visible before claiming release', async () => {
  const h = setup({ 'pdfnt.onboarded.v1': '1' });
  h.context.document.visibilityState = 'hidden';
  await h.context.initWhatsNew(); assert.equal(h.shown.length, 0);
  h.context.document.visibilityState = 'visible'; h.events.visibilitychange();
  await Promise.resolve(); assert.deepEqual(h.shown, ['1.2.4']);
});
test('blocked storage does not repeatedly show a release popup', async () => {
  const h = setup(); h.context.localStorage.getItem = () => { throw Error('blocked'); };
  await h.context.initWhatsNew(); assert.equal(h.shown.length, 0);
});

test('Pro launch reaches users who already saw the ordinary news for this version, once', async () => {
 const h=setup({'pdfnt.onboarded.v1':'1','pdfnt.whatsNew.version':'1.2.4'});
 await h.context.initWhatsNew();await h.context.initWhatsNew();
 assert.deepEqual(h.shown,['1.2.4']);assert.equal(h.saved.get('pdfnt.proLaunch.v1'),'1');
});
test('existing update is not repeated once both version and Pro launch were seen', async () => {
 const h=setup({'pdfnt.onboarded.v1':'1','pdfnt.whatsNew.version':'1.2.4','pdfnt.proLaunch.v1':'1'});
 await h.context.initWhatsNew();assert.equal(h.shown.length,0);
});

test('Christmas update is shown once to existing users', async () => {
 const upgraded=setup({'pdfnt.onboarded.v1':'1','pdfnt.whatsNew.version':'2.0.9'},'2.1.1');
 await upgraded.context.initWhatsNew();await upgraded.context.initWhatsNew();
 assert.deepEqual(upgraded.shown,['2.1.1']);
});

test('the Christmas gift waits until first-run onboarding ends, then shows once', async () => {
 const fresh=setup({},'2.1.1');
 await fresh.context.initWhatsNew();
 assert.equal(fresh.shown.length,0);
 assert.equal(fresh.saved.has(GIFT_KEY),false);
 fresh.saved.set('pdfnt.onboarded.v1','1');
 await fresh.context.initWhatsNew();await fresh.context.initWhatsNew();
 assert.deepEqual(fresh.shown,['2.1.1']);
 assert.equal(fresh.saved.get(GIFT_KEY),'seen');
});

test('a fresh-install marker from the previous build does not count as viewing the gift', async () => {
 const h=setup({'pdfnt.onboarded.v1':'1','pdfnt.whatsNew.version':'2.1.1',[GIFT_KEY]:'fresh-install'},'2.1.1');
 await h.context.initWhatsNew();await h.context.initWhatsNew();
 assert.deepEqual(h.shown,['2.1.1']);
 assert.equal(h.saved.get(GIFT_KEY),'seen');
});

test('the gift appears when the same version previously recorded ordinary release news', async () => {
 const h=setup({'pdfnt.onboarded.v1':'1','pdfnt.whatsNew.version':'2.1.1','pdfnt.proLaunch.v1':'1'},'2.1.1');
 await h.context.initWhatsNew();await h.context.initWhatsNew();
 assert.deepEqual(h.shown,['2.1.1']);
 assert.equal(h.saved.get(GIFT_KEY),'seen');
});

test('a seen Christmas gift stays dismissed even if ordinary release history changes', async () => {
 const h=setup({'pdfnt.onboarded.v1':'1','pdfnt.whatsNew.version':'2.0.0',[GIFT_KEY]:'seen'},'2.1.1');
 await h.context.initWhatsNew();
 assert.equal(h.shown.length,0);
});

test('the Christmas gift remains eligible until a prior user finishes onboarding', async () => {
 const h=setup({'pdfnt.whatsNew.version':'2.1.1'},'2.1.1');
 await h.context.initWhatsNew();
 assert.equal(h.shown.length,0);
 assert.equal(h.saved.has(GIFT_KEY),false);
 h.saved.set('pdfnt.onboarded.v1','1');
 await h.context.initWhatsNew();
 assert.deepEqual(h.shown,['2.1.1']);
});

test('the Christmas gift remains pending if the viewer is hidden while waiting for the lock', async () => {
 const h=setup({'pdfnt.onboarded.v1':'1','pdfnt.whatsNew.version':'2.1.1'},'2.1.1');
 h.context.navigator.locks.request=async (_key,claim)=>{
   h.context.document.visibilityState='hidden';
   claim();
 };
 await h.context.initWhatsNew();
 assert.equal(h.shown.length,0);
 assert.equal(h.saved.has(GIFT_KEY),false);
 h.context.navigator.locks.request=async (_key,claim)=>claim();
 h.context.document.visibilityState='visible';
 h.events.visibilitychange();
 await Promise.resolve();
 assert.deepEqual(h.shown,['2.1.1']);
});
