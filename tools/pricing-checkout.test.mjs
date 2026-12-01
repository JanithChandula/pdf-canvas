import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { requestSidePDFTransaction } from '../integrations/sidepdf-payments.mjs';

const script = name => readFileSync(new URL('../video/' + name + '.js', import.meta.url), 'utf8');
const origin = 'https://jotlayer.com';
const price = 'pri_01m4je427tdrymax9f8jycxvf3';
const transactionId = 'txn_01m4je427tdrymax9f8jycxvf3';
const pricing = origin + '/sidepdf/pricing?uid=owner&utm_source=edge_extension&utm_content=favourite_sizes_feature_pitch&private=omit';

function worker(createCheckout) {
  let receive;
  const polls = [];
  const ctx = vm.createContext({
    URL, chrome:{runtime:{onMessage:{addListener:fn => { receive = fn; }}}},
    sidePDFAccount:{createCheckout}, sidePDFPurchasePolling:{start:async uid => polls.push(uid)},
  });
  vm.runInContext(script('upgrade-attribution'), ctx);
  vm.runInContext(script('pricing-checkout'), ctx);
  return {
    polls,
    send:(data, sender = {url:pricing, frameId:0, tab:{id:1}}) => new Promise(resolve => receive(data, sender, resolve)),
  };
}

function mountPage(t, backend) {
  let receive;
  const location = new URL(pricing);
  const page = {
    location, addEventListener:(_, handler) => { receive = handler; },
    postMessage(data, target, ports) {
      assert.equal(target, origin);
      receive({data, ports, source:page, origin});
    },
  };
  page.top = page;
  vm.runInNewContext(script('pricing-page'), {
    window:page, location, chrome:{runtime:{sendMessage:backend.send}},
  });
  t.after(() => { delete globalThis.window; });
  globalThis.window = page;
  return receive;
}

test('the pricing page asks the signed-in extension for the selected transaction and starts polling its owner', async t => {
  let request;
  const backend = worker(async value => { request = value; return {transactionId}; });
  mountPage(t, backend);
  assert.equal(await requestSidePDFTransaction(price), transactionId);
  assert.deepEqual(JSON.parse(JSON.stringify(request)), {
    uid:'owner', priceId:price, utm:{utm_source:'edge_extension', utm_content:'favourite_sizes_feature_pitch'},
  });
  assert.deepEqual(backend.polls, ['owner']);
});

test('a checkout error reaches the pricing button without starting purchase polling', async t => {
  const backend = worker(async () => { throw Error('Sign in to the same SidePDF account to continue.'); });
  mountPage(t, backend);
  await assert.rejects(requestSidePDFTransaction(price), /same SidePDF account/);
  assert.deepEqual(backend.polls, []);
});

test('the worker only accepts a signed-in pricing URL in its top-level tab', async () => {
  const backend = worker(() => assert.fail('unexpected checkout'));
  const data = {type:'sidepdf-create-checkout', priceId:price};
  for (const [url, frameId] of [
    ['https://other.example/sidepdf/pricing?uid=owner', 0], [pricing, 1],
    [origin+'/sidepdf/pricing-copy?uid=owner', 0], [origin+'/sidepdf/pricing', 0],
  ]) {
    assert.equal((await backend.send(data, {tab:{id:1}, url, frameId})).ok, false);
  }
  assert.deepEqual(backend.polls, []);
});
