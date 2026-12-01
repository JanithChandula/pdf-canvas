const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync('viewer/whats-new.js', 'utf8')
  .split('function showRelease(version)')[0]
  .replace(/^import .*;$/m, '').replaceAll('export ', '');
function setup(initial = {}) {
  const saved = new Map(Object.entries(initial));
  const shown = [];
  const events = {};
  const context = vm.createContext({
    chrome: { runtime: { getManifest: () => ({ version: '1.2.4' }) } },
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
