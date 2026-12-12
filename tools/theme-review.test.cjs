const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');

const key = 'pdfnt.rating.v1';
const themeKey = 'sidepdf.themeReview.v1';
const source = readFileSync('viewer/rating.js', 'utf8')
  .replace(/^import .*;$/gm, '')
  .replaceAll('export ', '');

function profile() {
  const saved = new Map();
  let pending = Promise.resolve();
  const locks = {request(name, task) {
    assert.equal(name, key);
    const result = pending.then(() => task({name}));
    pending = result.catch(() => {});
    return result;
  }};
  function editor({storageBlocked = false} = {}) {
    const timers = new Set(), nodes = new Map(), events = new Map();
    let clock = Date.parse('2026-12-01T12:00:00Z');
    function addEventListener(type, fn) {
      if (!events.has(type)) events.set(type, new Set());
      events.get(type).add(fn);
    }
    const element = () => ({
      open: false, children: [], events: {}, classList: {add(){}, remove(){}, toggle(){}},
      showModal() { this.open = true; },
      close() { this.open = false; },
      addEventListener(type, fn) { this.events[type] = fn; },
      appendChild(child) { this.children.push(child); },
      setAttribute(){}, focus(){},
    });
    const get = id => {
      if (!nodes.has(id)) nodes.set(id, element());
      return nodes.get(id);
    };
    const document = {
      visibilityState: 'visible', activeElement: {tagName:'BODY'},
      hasFocus: () => true, querySelector: () => null, createElement: element,
      getElementById: get,
      addEventListener,
      removeEventListener(type, fn) { events.get(type)?.delete(fn); },
    };
    const ctx = vm.createContext({
      document, window: {addEventListener}, navigator: {locks},
      localStorage: {
        getItem: k => saved.get(k),
        setItem(k, value) {
          if (storageBlocked) throw Error('Storage is blocked');
          saved.set(k, value);
        },
      },
      Date: class extends Date {
        constructor() { super(clock); }
        static now() { return clock; }
      },
      whatsNewBusy: () => false, requestAnimationFrame: fn => fn(),
      setTimeout: (fn, delay) => {
        const timer = {fn, at: clock + delay};
        timers.add(timer);
        return timer;
      },
      clearTimeout: timer => timers.delete(timer),
    });
    vm.runInContext(source, ctx);
    ctx.initRating();
    return {
      ctx, document, now: () => clock,
      fire: (type, event) => { for (const fn of events.get(type) || []) fn(event); },
      showing: () => get('rate-modal').open,
      dismiss: () => get('rate-close').events.click(),
      advance: ms => { clock += ms; },
      async tick(n) {
        for (let i = 0; i < n && timers.size; i++) {
          const timer = [...timers].sort((a, b) => a.at - b.at)[0];
          timers.delete(timer);
          clock = Math.max(clock, timer.at);
          await timer.fn();
        }
      },
    };
  }
  return {saved, editor};
}

function applyTheseThemes(editor, themes = ['blush','winter','ocean']) {
  for (const themeId of themes) editor.ctx.recordThemeApplied({themeId});
}

test('different theme selections count toward 90 idle seconds and share the saved prompt state', async () => {
  const profileState = profile();
  const editor = profileState.editor();
  applyTheseThemes(editor, ['blush','blush','winter']);
  await editor.tick(30);
  assert.equal(editor.showing(),false);
  applyTheseThemes(editor, ['ocean']);
  await editor.tick(17);
  assert.equal(editor.showing(),false);
  await editor.tick(1);
  assert.equal(editor.showing(),true);
  assert.equal(JSON.parse(profileState.saved.get(key)).state,'done');
});

test('background tabs, typing and dialogs pause theme dwell time', async () => {
  const editor = profile().editor();
  applyTheseThemes(editor);
  editor.document.visibilityState = 'hidden';
  await editor.tick(20);
  assert.equal(editor.showing(),false);
  editor.document.visibilityState = 'visible';
  editor.document.activeElement.isContentEditable = true;
  await editor.tick(20);
  assert.equal(editor.showing(),false);
  editor.document.activeElement.isContentEditable = false;
  editor.document.querySelector = selector => selector === 'dialog[open]' ? {} : null;
  await editor.tick(20);
  assert.equal(editor.showing(),false);
  editor.document.querySelector = () => null;
  await editor.tick(18);
  assert.equal(editor.showing(),true);
});

test('concurrent result timers and reopening the editor cannot show a second automatic prompt', async () => {
  const profileState = profile();
  const first = profileState.editor(), second = profileState.editor();
  for (const editor of [first,second]) await editor.ctx.recordSuccessfulPdfResult();
  await Promise.all([first.tick(1),second.tick(1)]);
  assert.equal([first,second].filter(editor=>editor.showing()).length,1);
  assert.deepEqual(JSON.parse(profileState.saved.get(key)),{state:'done',asks:1,seen:[],days:0,lastDay:''});

  const third = profileState.editor();
  await third.ctx.recordSuccessfulPdfResult();
  await third.tick(1);
  assert.equal(third.showing(),false,'closing the first tab without dismissing keeps the claim');
  third.ctx.openRatingManually();
  assert.equal(third.showing(),true);
});

test('legacy dismissals and earlier theme prompts suppress all future automatic asks', async () => {
  for (const [storageKey, value] of [[key,{state:'pending',asks:1}], [themeKey,{asked:true}]]) {
    const profileState = profile();
    profileState.saved.set(storageKey,JSON.stringify(value));
    const editor = profileState.editor();
    await editor.ctx.recordSuccessfulPdfResult();
    applyTheseThemes(editor);
    for (let i = 0; i < 5; i++) await editor.ctx.recordPdfOpened(String(i));
    await editor.tick(30);
    assert.equal(editor.showing(),false);
  }
});

test('the first result waits at least ten seconds and outranks a pending usage prompt', async () => {
  const profileState = profile();
  const editor = profileState.editor();
  const firstResult = editor.now();
  await editor.ctx.recordSuccessfulPdfResult();
  editor.advance(5_000);
  await editor.ctx.recordSuccessfulPdfResult();
  assert.equal(JSON.parse(profileState.saved.get(key)).resultReviewAt, firstResult + 10_000);
  for (let i = 0; i < 5; i++) await editor.ctx.recordPdfOpened(String(i));
  assert.equal(editor.showing(), false);
  await editor.tick(1);
  assert.equal(editor.now(), firstResult + 10_000);
  assert.equal(editor.showing(), true);
});

test('completed results wait for drawing, unrelated dialogs and a visible focused editor', async () => {
  const profileState = profile(), editor = profileState.editor();
  await editor.ctx.recordSuccessfulPdfResult();
  editor.fire('pointerdown',{pointerId:1});
  await editor.tick(1);
  assert.equal(editor.showing(), false);
  editor.fire('pointerup',{pointerId:1});
  editor.document.querySelector = selector => selector === 'dialog[open]' ? {} : null;
  await editor.tick(3);
  assert.equal(editor.showing(), false);
  editor.document.querySelector = () => null;
  editor.document.visibilityState = 'hidden';
  editor.document.hasFocus = () => false;
  await editor.tick(1);
  assert.equal(editor.showing(), false);
  editor.document.visibilityState = 'visible';
  editor.document.hasFocus = () => true;
  editor.fire('focus');
  await editor.tick(1);
  assert.equal(editor.showing(), true);
});

test('an idle PDF Tools result opens the full review over its own dialog', async () => {
  const profileState = profile(), editor = profileState.editor();
  const dialog = {open:true, dataset:{}};
  let waitingForAnotherDialog = true;
  let processing = true;
  editor.document.querySelectorAll = () => waitingForAnotherDialog ? [dialog, {}] : [dialog];
  editor.document.querySelector = selector => {
    if (selector === 'dialog[open]') return dialog;
    if (selector.includes('data-result-review-ready') && dialog.dataset.resultReviewReady && !processing) return dialog;
    return null;
  };

  await editor.ctx.recordSuccessfulPdfResult(dialog);
  await editor.tick(1);
  assert.equal(editor.showing(),false,'waits while processing');
  processing = false;
  await editor.tick(1);
  assert.equal(editor.showing(),false,'waits while another dialog is open');
  waitingForAnotherDialog = false;
  editor.document.activeElement = {tagName:'INPUT'};
  await editor.tick(1);
  assert.equal(editor.showing(),true);
  editor.dismiss();
  assert.equal(editor.showing(),false);
  assert.equal(dialog.open,true);
  assert.equal(JSON.parse(profileState.saved.get(key)).asks,1);

  editor.document.querySelector = () => null;
  await editor.ctx.recordSuccessfulPdfResult();
  await editor.tick(1);
  assert.equal(editor.showing(),false,'dismissal preserves the shared prompt limit');
});

test('a queued review survives closing the editor, but blocked storage leaves it quiet', async () => {
  const profileState = profile(), first = profileState.editor();
  await first.ctx.recordSuccessfulPdfResult();
  const restored = profileState.editor();
  await restored.tick(1);
  assert.equal(restored.showing(), true);
  await first.tick(1);
  assert.equal(first.showing(), false);

  const blocked = profile().editor({storageBlocked:true});
  await blocked.ctx.recordSuccessfulPdfResult();
  await blocked.tick(1);
  assert.equal(blocked.showing(),false);
});

test('dismissing the toolbar dialog leaves the automatic prompt available in a new editor', async () => {
  const profileState = profile(), first = profileState.editor();
  first.ctx.openRatingManually();
  first.dismiss();
  await first.tick(1);
  assert.equal(first.showing(),false);
  assert(!profileState.saved.has(key));

  const second = profileState.editor();
  for (let i = 0; i < 3; i++) {
    await second.ctx.recordSession();
    second.advance(86_400_000);
  }
  await second.tick(1);
  assert.equal(second.showing(),true);
  const third = profileState.editor();
  for (let i = 0; i < 5; i++) await third.ctx.recordPdfOpened(String(i));
  assert.equal(third.showing(),false);
});
