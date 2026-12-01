const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {test} = require('node:test');
const vm = require('node:vm');

const key = 'sidepdf.jotlayerPromo.v1';
const day = 24 * 60 * 60 * 1000;
const store = 'https://chromewebstore.google.com/detail/jotlayer-draw-on-notion-h/jagldjpfejaiccobhdgofbjaemjkmpjo';
const source = readFileSync('viewer/jotlayer-promo.js', 'utf8')
  .replace(/^import .*;$/gm, '')
  .replaceAll('export ', '')
  .replaceAll('import.meta.url', '"chrome-extension://test/viewer/jotlayer-promo.js"');

function assertStoreLink(dialog, campaign) {
  const href = dialog.innerHTML.match(/<a [^>]*href="([^"]+)"/)?.[1];
  const url = new URL(href);
  assert.equal(url.origin + url.pathname, store);
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    utm_source:'sidepdf', utm_medium:'extension', utm_campaign:campaign,
  });
}

function profile({blockWrites = false} = {}) {
  const installedAt = Date.parse('2026-11-01T00:00:00Z');
  let now = installedAt;
  let pending = Promise.resolve();
  const timers = new Map();
  const local = new Map();
  const locks = {request(name, action) {
    assert.equal(name, key);
    const result = pending.then(action);
    pending = result.catch(() => {});
    return result;
  }};

  function editor() {
    let visible = null;
    let busy = false;
    let focused = true;
    const window = new EventTarget();
    const rating = {hidden:true};
    const document = Object.assign(new EventTarget(), {
      visibilityState:'visible', hasFocus:() => focused,
      querySelector:() => visible,
      getElementById:() => rating,
      createElement() {
        let onClose;
        return {
          querySelector:() => ({addEventListener() {}}), setAttribute() {},
          addEventListener(type, action) { if (type === 'close') onClose = action; },
          showModal() { visible = this; }, close() { onClose(); }, remove() { visible = null; },
        };
      },
      body:{append() {}},
    });
    const context = vm.createContext({
      window, document, URL, AbortController,
      chrome:{runtime:{id:'test'}}, navigator:{locks}, editorBusy:() => busy,
      videoNotebooks:{async getInstallation() { return {createdAt:installedAt}; }},
      Date: {now:() => now},
      localStorage:{
        getItem: name => local.get(name),
        setItem(name, value) { if (blockWrites) throw Error('Blocked'); local.set(name, value); },
      },
      setTimeout(action, delay) { const id = Symbol(); timers.set(id, {action, at:now+delay}); return id; },
      clearTimeout: id => timers.delete(id),
    });
    vm.runInContext(source, context);
    return {
      start: () => context.scheduleJotLayerPromo(() => false),
      manual: () => context.openJotLayerPromo(),
      visible: () => visible,
      dismiss: () => visible.close(),
      setBusy: value => { busy = value; },
      setFocus(value) { focused = value; if (value) window.dispatchEvent(new Event('focus')); },
      rating,
    };
  }

  async function advance(ms) {
    now += ms;
    const ready = [...timers].filter(([, timer]) => timer.at <= now);
    await Promise.all(ready.map(([id, timer]) => {
      if (timers.delete(id)) return timer.action();
    }));
  }
  return {editor, advance, local};
}

test('the automatic JotLayer introduction waits ten days and only one editor can show it', async () => {
  const p = profile();
  const editors = [p.editor(), p.editor()];
  await Promise.all(editors.map(editor => editor.start()));
  await p.advance(10 * day - 1);
  assert.equal(editors.some(editor => editor.visible()), false);
  await p.advance(1);
  const showing = editors.filter(editor => editor.visible());
  assert.equal(showing.length, 1);
  assertStoreLink(showing[0].visible(), 'jotlayer_promo_day_10');
  assert.equal(p.local.get(key), '1');
  showing[0].dismiss();
  const reopened = p.editor();
  await reopened.start();
  await p.advance(day);
  assert.equal(reopened.visible(), null);
});

test('the introduction waits for an idle, focused editor and an existing review prompt to close', async () => {
  const p = profile();
  const editor = p.editor();
  editor.setFocus(false);
  await editor.start();
  await p.advance(10 * day);
  assert.equal(editor.visible(), null);
  editor.setFocus(true);
  editor.setBusy(true);
  await p.advance(5000);
  assert.equal(editor.visible(), null);
  editor.setBusy(false);
  editor.rating.hidden = false;
  await p.advance(5000);
  assert.equal(editor.visible(), null);
  editor.rating.hidden = true;
  await p.advance(5000);
  assert(editor.visible());
});

test('a manual preview links to the store and skips the later automatic introduction', async () => {
  const p = profile();
  const editor = p.editor();
  await editor.start();
  editor.manual();
  const dialog = editor.visible().innerHTML;
  assert(dialog.includes('Draw directly on Notion pages without embedding any links'));
  assert(dialog.includes('jotlayer-drawing-hero.png'));
  assert(dialog.includes('chrome-store-icon.png'));
  assertStoreLink(editor.visible(), 'jotlayer_promo_manual');
  editor.dismiss();
  await p.advance(10 * day);
  assert.equal(editor.visible(), null);
  editor.manual();
  assert(editor.visible());
});

test('blocked local storage suppresses automatic opening while keeping manual access', async () => {
  const p = profile({blockWrites:true});
  const editor = p.editor();
  await editor.start();
  await p.advance(10 * day);
  assert.equal(editor.visible(), null);
  editor.manual();
  assert(editor.visible());
});
