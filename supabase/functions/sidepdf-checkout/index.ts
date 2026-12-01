import { handler, json, paddle, prices, rest, userId } from '../_shared/server.ts';
import { attribution, checkoutPlan } from '../_shared/licensing.mjs';

handler(async req => {
  const user = await userId(req);
  if (!user) return json(req, {error: 'Sign in first'}, 401);

  let body;
  try { body = await req.json(); } catch { return json(req, {error: 'Invalid request'}, 400); }
  const allowed = prices();
  const plan = checkoutPlan(body, allowed);
  if (!plan) return json(req, {error: 'Invalid plan'}, 400);
  const result = await paddle('transactions', {method: 'POST', body: JSON.stringify({
    items: [{price_id: allowed[plan as keyof typeof allowed], quantity: 1}],
    collection_mode: 'automatic',
    custom_data: {app: 'sidepdf', sidepdf_user_id: user, ...attribution(body)},
  })});

  const transactionId = result.data.id;
  if (!/^txn_[a-z0-9]{26}$/.test(transactionId)) throw Error('Missing Paddle transaction ID');
  await rest('sidepdf_checkouts', {method: 'POST', body: JSON.stringify({transaction_id: transactionId, user_id: user, plan})});
  return json(req, {transactionId, checkoutUrl: result.data.checkout?.url ?? null});
});
