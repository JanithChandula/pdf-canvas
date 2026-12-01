const encoder = new TextEncoder();

export async function verifyPaddle(raw, header, secret, now = Date.now()) {
  if (!secret || !header) return false;
  const parts = header.split(';').map(part => part.trim().split('='));
  const timestamp = parts.find(([key]) => key === 'ts')?.[1];
  if (!/^\d+$/.test(timestamp || '') || Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const signatures = parts.filter(([key, value]) => key === 'h1' && /^[a-f0-9]{64}$/i.test(value));
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['verify']);
  const message = encoder.encode(timestamp + ':' + raw);
  for (const [, hex] of signatures) {
    const bytes = Uint8Array.from(hex.match(/../g), part => Number.parseInt(part, 16));
    if (await crypto.subtle.verify('HMAC', key, bytes, message)) return true;
  }
  return false;
}

export function checkoutPlan(body, prices) {
  if (!body || typeof body !== 'object') return null;
  const byPrice = Object.keys(prices).find(plan => prices[plan] === body.priceId);
  if (body.priceId !== undefined && !byPrice) return null;
  if (body.plan !== undefined && (typeof body.plan !== 'string' || !Object.hasOwn(prices, body.plan) || (byPrice && byPrice !== body.plan))) return null;
  return body.plan ?? byPrice ?? null;
}

export function attribution(body) {
  const result = {};
  for (const field of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
    const value = body.utm?.[field] ?? body[field];
    if (typeof value === 'string' && value.trim()) result[field] = value.trim().slice(0, 160);
  }
  return result;
}

// Older SidePDF checkouts used the shared app_user_id field.
export function purchaseOwner(transaction) {
  return transaction.custom_data?.sidepdf_user_id ?? transaction.custom_data?.app_user_id;
}

export function purchasedPlan(transaction, prices) {
  if (transaction.status !== 'completed' || transaction.custom_data?.app !== 'sidepdf') return null;
  if (!['api', 'web', 'subscription_recurring', 'subscription_update'].includes(transaction.origin)) return null;
  const items = transaction.items;
  if (!Array.isArray(items) || items.length !== 1 || items[0].quantity !== 1) return null;
  const price = items[0].price;
  const plan = Object.keys(prices).find(key => prices[key] === price?.id);
  if (!plan) return null;
  if (plan === 'lifetime') {
    if (price.billing_cycle !== null || transaction.subscription_id) throw Error('Invalid lifetime price or subscription');
  } else {
    const interval = plan === 'monthly' ? 'month' : 'year';
    if (price.billing_cycle?.interval !== interval || price.billing_cycle.frequency !== 1) throw Error('Unexpected billing cycle');
    if (!/^sub_[a-z0-9]{26}$/.test(transaction.subscription_id || '')) throw Error('Missing subscription ID');
  }
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(purchaseOwner(transaction) || '')) {
    throw Error('Missing purchase owner');
  }
  return plan;
}

// Only final adjustments affect a completed payment. A won dispute can restore it.
export function isRevoked(adjustments) {
  const approved = adjustments.filter(row => row.status === 'approved');
  if (approved.some(row => row.action === 'refund')) return true;
  const disputes = approved.filter(row => ['chargeback', 'chargeback_reverse'].includes(row.action));
  disputes.sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
  return disputes.at(-1)?.action === 'chargeback';
}
