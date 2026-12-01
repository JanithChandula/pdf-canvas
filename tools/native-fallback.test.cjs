const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
function setup() {
  const listeners = {};
  let rules = [];
  const navigations = [];
  const event = name => ({ addListener: fn => listeners[name] = fn });
  const chrome = {
    runtime: { id: 'test', getURL: p => 'chrome-extension://test/' + p,
      onInstalled: event('install'), onMessage: event('message'), setUninstallURL() {} },
    declarativeNetRequest: {
      async updateDynamicRules() {},
      async updateSessionRules({ removeRuleIds = [], addRules = [] }) {
        rules = rules.filter(r => !removeRuleIds.includes(r.id)).concat(addRules);
      },
      async getSessionRules() { return rules; },
    },
    tabs: { onUpdated: event('updated'), onRemoved: event('removed'),
      async update(id, info) { navigations.push({ id, ...info }); }, create() {} },
    action: { onClicked: event('clicked') },
  };
  vm.runInNewContext(fs.readFileSync('background.js', 'utf8'), { chrome, URL });
  const sender = { id: 'test', frameId: 0, tab: { id: 7 }, url: chrome.runtime.getURL('viewer/viewer.html') + '?file=x' };
  const send = (url, from = sender) => new Promise(resolve => listeners.message({ type: 'open-native-pdf', url }, from, resolve));
  return { listeners, rules: () => rules, navigations, send, sender };
}
test('fallback allows only exact URL in originating tab, persists across reload, cleans up on close', async () => {
  const h = setup();
  const url = 'https://example.com/a.pdf?x=1&y=a+b#page=8';
  assert.equal((await h.send(url)).ok, true);
  const rule = h.rules()[0];
  assert.equal(rule.action.type, 'allow');
  assert.equal(rule.priority, 2);
  assert.deepEqual(Array.from(rule.condition.tabIds), [7]);
  const matches = new RegExp(rule.condition.regexFilter);
  assert(matches.test(url.split('#')[0]));
  assert(!matches.test('https://example.com/a.pdf?x=1&y=ab'));
  assert(!matches.test('https://example.com/b.pdf?x=1&y=a+b'));
  assert.equal(h.navigations[0].url, url);
  await h.send(url);
  assert.equal(h.rules().length, 1);
  h.listeners.removed(7);
  assert.equal(h.rules().length, 0);
});
test('file listener honors fallback only for failed file and tab', async () => {
  const h = setup();
  await h.send('file:///tmp/example.pdf');
  await h.listeners.updated(7, { url: 'file:///tmp/example.pdf' });
  assert.equal(h.navigations.length, 1);
  await h.listeners.updated(8, { url: 'file:///tmp/example.pdf' });
  await h.listeners.updated(7, { url: 'file:///tmp/other.pdf' });
  assert.equal(h.navigations.length, 3);
  assert(h.navigations[1].url.startsWith('chrome-extension://test/viewer/'));
});
test('rejects external senders and unsafe navigation schemes', async () => {
  const h = setup();
  assert.equal((await h.send('https://example.com/a.pdf', { ...h.sender, url: 'https://evil.test/' })).ok, false);
  assert.equal((await h.send('javascript:alert(1)')).ok, false);
  assert.equal(h.rules().length, 0);
  assert.equal(h.navigations.length, 0);
});
