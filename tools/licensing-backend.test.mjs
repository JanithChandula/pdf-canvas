import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {verifyPaddle, purchasedPlan, purchaseOwner, isRevoked} from '../supabase/functions/_shared/licensing.mjs';

const user = '12345678-1234-1234-1234-123456789012';
const prices = {monthly: 'pri_month', annual: 'pri_year', lifetime: 'pri_life'};
const sub = 'sub_' + 'c'.repeat(26);
const firstId = 'txn_' + 'a'.repeat(26);
const renewalId = 'txn_' + 'b'.repeat(26);
const subscription = {
  id: firstId, origin: 'api', status: 'completed', subscription_id: sub, custom_data: {app:'sidepdf', sidepdf_user_id:user},
  items: [{quantity:1, price: {id: prices.monthly, billing_cycle: {interval:'month', frequency:1}}}],
  billed_at:'2026-01-15T12:00:00Z', billing_period: {ends_at:'2026-02-15T12:00:00Z'},
};
const lifetime = {...subscription, subscription_id:null, billing_period:null, items:[{quantity:1, price:{id:prices.lifetime,billing_cycle:null}}]};
const settings = {
  SUPABASE_URL:'https://database.test', SUPABASE_SERVICE_ROLE_KEY:'service-test',
  SIDEPDF_PADDLE_API_KEY:'paddle-test', SIDEPDF_PADDLE_ENVIRONMENT:'sandbox', SIDEPDF_PADDLE_WEBHOOK_SECRET:'webhook-test',
  SIDEPDF_MONTHLY_PRICE_ID:prices.monthly, SIDEPDF_ANNUAL_PRICE_ID:prices.annual, SIDEPDF_LIFETIME_PRICE_ID:prices.lifetime,
};
let registered;
globalThis.Deno = {env:{get:key => settings[key]}, serve:handler => { registered = handler; }};
await import('../supabase/functions/sidepdf-checkout/index.ts');
const checkout = registered;
await import('../supabase/functions/sidepdf-webhook/index.ts');
const webhook = registered;

const response = (value, status = 200) => Response.json(value, {status});
const request = (body, headers) => new Request('https://fn.test', {method:'POST', headers, body});
function signature(body, ts = Math.floor(Date.now() / 1000)) {
  return 'ts=' + ts + ';h1=' + createHmac('sha256', 'webhook-test').update(ts + ':' + body).digest('hex');
}
function notify(type, data) {
  const raw = JSON.stringify({event_id:'evt_' + 'd'.repeat(26), event_type:type, occurred_at:'2026-01-15T12:02:00Z', data});
  return webhook(request(raw, {'paddle-signature':signature(raw)}));
}
function paddleNetwork(t, transaction, adjustments = []) {
  const written = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const {pathname, searchParams} = new URL(url);
    if (pathname === '/transactions/' + transaction.id) return response({data:transaction});
    if (pathname === '/transactions') {
      assert.equal(searchParams.get('subscription_id'), sub);
      assert.equal(searchParams.get('order_by'), 'id[ASC]');
      return response({data:[subscription]});
    }
    if (pathname === '/adjustments') {
      assert.equal(searchParams.get('transaction_id'), transaction.id);
      return response({data:adjustments, meta:{pagination:{has_more:false}}});
    }
    if (pathname === '/rest/v1/sidepdf_purchases') return response([]);
    if (pathname === '/subscriptions/' + sub) return response({data:{current_billing_period:{starts_at:subscription.billed_at, ends_at:subscription.billing_period.ends_at}}});
    if (pathname === '/rest/v1/rpc/sidepdf_record_purchase') {
      written.push(JSON.parse(init.body));
      return response(null);
    }
    throw Error('Unexpected URL');
  });
  return written;
}

test('exact signed bytes, timestamp limit and rotated signing secrets', async () => {
  const raw = '{"a":1}';
  assert.equal(await verifyPaddle(raw, signature(raw), 'webhook-test'), true);
  assert.equal(await verifyPaddle(raw, signature(raw) + ';h1=' + '0'.repeat(64), 'webhook-test'), true);
  assert.equal(await verifyPaddle('{"a": 1}', signature(raw), 'webhook-test'), false);
  assert.equal(await verifyPaddle(raw, signature(raw, 1), 'webhook-test'), false);
  assert.equal((await webhook(request(raw))).status, 401);
});

test('checkout binds Paddle and its database registry to the bearer token, retains attribution and ignores a caller UID', async t => {
  let custom, order;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('/auth/v1/user')) return response({id:user});
    if (url.endsWith('/transactions')) {
      const body = JSON.parse(init.body);
      assert.deepEqual(body.items, [{price_id:prices.annual, quantity:1}]);
      custom = body.custom_data;
      return response({data:{id:firstId, checkout:{url:'https://checkout.test'}}});
    }
    if (url.endsWith('/sidepdf_checkouts')) { order = JSON.parse(init.body); return response(null); }
    throw Error('Unexpected URL');
  });
  assert.equal((await checkout(request('{}'))).status, 401);
  const headers = {Authorization:'Bearer valid'};
  for (const body of [{priceId:'pri_other'}, {plan:'bogus'}, {plan:'monthly',priceId:prices.annual}, {plan:['monthly']}]) {
    assert.equal((await checkout(request(JSON.stringify(body), headers))).status, 400);
  }
  const body = {priceId:prices.annual, uid:'untrusted', utm:{app:'other', app_user_id:'e', utm_source:'edge', utm_term:'video'}, utm_campaign:'pro'};
  const result = await checkout(request(JSON.stringify(body), headers));
  assert.deepEqual(await result.json(), {transactionId:firstId, checkoutUrl:'https://checkout.test'});
  assert.deepEqual(custom, {app:'sidepdf', sidepdf_user_id:user, utm_source:'edge', utm_term:'video', utm_campaign:'pro'});
  assert.deepEqual(order, {transaction_id:firstId, user_id:user, plan:'annual'});
});

test('only completed single-unit purchases of the configured SidePDF plan qualify', () => {
  assert.equal(purchasedPlan(subscription,prices), 'monthly');
  assert.equal(purchasedPlan(lifetime,prices), 'lifetime');
  for (const override of [{status:'paid'}, {custom_data:{app:'jotlayer'}}, {items:[]}, {items:[...subscription.items,...subscription.items]},
    {items:[{...subscription.items[0],quantity:2}]}, {origin:'subscription_payment_method_change'}]) {
    assert.equal(purchasedPlan({...subscription,...override},prices), null);
  }
  assert.equal(purchasedPlan({...subscription,items:[{quantity:1,price:{id:'pri_other'}}]},prices), null);
  const annual = {...subscription, items:[{quantity:1,price:{id:prices.annual,billing_cycle:{interval:'year',frequency:1}}}]};
  assert.equal(purchasedPlan(annual, prices), 'annual');
  assert.throws(() => purchasedPlan({...annual, prices, items:subscription.items.map(item => ({...item,price:{...item.price,id:prices.annual}}))}, prices));
  assert.equal(purchaseOwner({...subscription,custom_data:{app:'sidepdf',app_user_id:user}}), user);
});

test('pending refunds and reversals, including a successfully contested chargeback', () => {
  assert.equal(isRevoked([{action:'refund',status:'pending_approval'}]), false);
  assert.equal(isRevoked([{action:'refund',status:'approved'}]), true);
  const dispute = {action:'chargeback',status:'approved',created_at:'2026-02-01T12:00:00Z'};
  assert.equal(isRevoked([dispute]), true);
  assert.equal(isRevoked([{action:'chargeback_reverse',status:'approved',created_at:'2026-02-03T12:00:00Z'}, dispute]), false);
});

test('initial lifetime checkout grants only its registered transaction with unlimited term', async t => {
  const written = paddleNetwork(t, lifetime);
  assert.equal((await notify('transaction.completed', lifetime)).status, 200);
  assert.deepEqual(written[0].p_purchase, {
    transaction_id:firstId, checkout_transaction_id:firstId, user_id:user, plan:'lifetime', valid_until:null, revoked:false, occurred_at:'2026-01-15T12:02:00Z',
  });
});

test('renewal/refund traces the subscription back to the original registered checkout', async t => {
  const renewal = {...subscription,id:renewalId,origin:'subscription_recurring',billing_period:{ends_at:'2026-03-15T12:00:00Z'}};
  const written = paddleNetwork(t, renewal, [{action:'refund',status:'approved'}]);
  assert.equal((await notify('adjustment.updated', {transaction_id:renewalId})).status, 200);
  assert.equal(written[0].p_purchase.transaction_id, renewalId);
  assert.equal(written[0].p_purchase.checkout_transaction_id, firstId);
  assert.equal(written[0].p_purchase.valid_until, renewal.billing_period.ends_at);
  assert.equal(written[0].p_purchase.revoked, true);
});

test('initial subscription without a transaction billing period uses its own paid period', async t => {
  const txn = {...subscription,billing_period:null};
  const written = paddleNetwork(t, txn);
  assert.equal((await notify('transaction.completed',txn)).status, 200);
  assert.equal(written[0].p_purchase.valid_until, subscription.billing_period.ends_at);
});

test('other product webhooks leave SidePDF grants alone', async t => {
  const other = {...subscription, custom_data:{app:'other'}};
  const written = paddleNetwork(t, other);
  assert.deepEqual(await (await notify('transaction.completed',other)).json(), {ignored:true});
  assert.deepEqual(await (await notify('adjustment.created',{transaction_id:firstId})).json(), {ignored:true});
  assert.deepEqual(written, []);
});
