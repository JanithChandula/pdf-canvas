import { adjustments, env, handler, json, paddle, prices, rest } from '../_shared/server.ts';
import { isRevoked, purchasedPlan, purchaseOwner, verifyPaddle } from '../_shared/licensing.mjs';

type Transaction = {
  id: string; origin: string; subscription_id?: string; billed_at?: string; billing_period?: {ends_at: string};
};

async function checkoutTransaction(transaction: Transaction) {
  if (!transaction.subscription_id || ['api', 'web'].includes(transaction.origin)) return transaction.id;
  // Paddle links every renewal to its original checkout through the subscription.
  // This works even when a renewal notification arrives before the first notification.
  const params = new URLSearchParams({subscription_id: transaction.subscription_id, status: 'completed', order_by: 'id[ASC]', per_page: '1'});
  const original = (await paddle('transactions?' + params)).data[0];
  if (!original || original.subscription_id !== transaction.subscription_id) throw Error('Missing original subscription checkout');
  return original.id;
}

async function paidThrough(transaction: Transaction, plan: string) {
  if (plan === 'lifetime') return null;
  let end = transaction.billing_period?.ends_at;
  if (!end) {
    // Some initial transactions omit billing_period. Never attribute a newer
    // subscription period to a delayed notification for an older payment.
    const rows = await rest('sidepdf_purchases?select=valid_until&transaction_id=eq.' + transaction.id);
    end = rows[0]?.valid_until;
    if (!end) {
      const sub = (await paddle('subscriptions/' + transaction.subscription_id)).data;
      const period = sub.current_billing_period;
      const billed = Date.parse(transaction.billed_at || '');
      if (period && billed >= Date.parse(period.starts_at) - 60000 && billed < Date.parse(period.ends_at)) end = period.ends_at;
    }
  }
  if (!end || !Number.isFinite(Date.parse(end))) throw Error('Missing paid billing period');
  return end;
}

handler(async req => {
  const raw = await req.text();
  if (new TextEncoder().encode(raw).length > 1024 * 1024) return json(req, {error: 'Payload too large'}, 413);
  if (!await verifyPaddle(raw, req.headers.get('paddle-signature'), env('SIDEPDF_PADDLE_WEBHOOK_SECRET'))) {
    return json(req, {error: 'Invalid signature'}, 401);
  }

  let event;
  try { event = JSON.parse(raw); } catch { return json(req, {error: 'Invalid JSON'}, 400); }
  if (!/^evt_[a-z0-9]{26}$/.test(event?.event_id || '') || !Number.isFinite(Date.parse(event.occurred_at))) {
    return json(req, {error: 'Invalid event'}, 400);
  }
  if (!['transaction.completed', 'adjustment.created', 'adjustment.updated'].includes(event.event_type)) return json(req, {ignored: true});
  if (event.event_type === 'transaction.completed' && event.data?.custom_data?.app !== 'sidepdf') return json(req, {ignored: true});
  const id = event.event_type === 'transaction.completed' ? event.data?.id : event.data?.transaction_id;
  if (!/^txn_[a-z0-9]{26}$/.test(id || '')) return json(req, {error: 'Invalid transaction'}, 400);

  const transaction = (await paddle('transactions/' + id)).data;
  if (transaction.id !== id) throw Error('Unexpected Paddle transaction');
  const plan = purchasedPlan(transaction, prices());
  if (!plan) return json(req, {ignored: true});
  const [checkoutId, validUntil, currentAdjustments] = await Promise.all([
    checkoutTransaction(transaction), paidThrough(transaction, plan), adjustments(id),
  ]);
  await rest('rpc/sidepdf_record_purchase', {method: 'POST', body: JSON.stringify({
    p_event_id: event.event_id, p_event_type: event.event_type,
    p_purchase: {transaction_id: id, checkout_transaction_id: checkoutId, user_id: purchaseOwner(transaction),
      plan, valid_until: validUntil, revoked: isRevoked(currentAdjustments), occurred_at: event.occurred_at},
  })});
  return json(req, {ok: true});
});
