export function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw Error('Missing server configuration: ' + name);
  return value;
}

export function prices() {
  const configured = {monthly: env('SIDEPDF_MONTHLY_PRICE_ID'), annual: env('SIDEPDF_ANNUAL_PRICE_ID'), lifetime: env('SIDEPDF_LIFETIME_PRICE_ID')};
  if (new Set(Object.values(configured)).size !== 3) throw Error('Each plan needs its own Paddle price');
  return configured;
}

function cors(req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  const allowed = (Deno.env.get('SIDEPDF_ALLOWED_ORIGINS') || 'https://jotlayer.com').split(',').map(s => s.trim());
  return {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Vary': 'Origin',
    ...(origin && allowed.includes(origin) ? {'Access-Control-Allow-Origin': origin} : {}),
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
}

export function json(req: Request, value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {status, headers: cors(req)});
}

export async function rest(path: string, init: RequestInit = {}) {
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  const response = await fetch(env('SUPABASE_URL') + '/rest/v1/' + path, {
    ...init, headers: {apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', ...init.headers},
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error('Database request failed (' + response.status + ')');
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

export async function userId(req: Request) {
  const authorization = req.headers.get('authorization') || '';
  if (!/^Bearer \S+$/i.test(authorization)) return null;
  const result = await fetch(env('SUPABASE_URL') + '/auth/v1/user', {
    headers: {authorization, apikey: env('SUPABASE_SERVICE_ROLE_KEY')}, signal: AbortSignal.timeout(10000),
  });
  if (result.status === 401 || result.status === 403) return null;
  if (!result.ok) throw Error('Supabase Auth request failed (' + result.status + ')');
  return (await result.json()).id as string;
}

export async function paddle(path: string, init: RequestInit = {}) {
  const mode = Deno.env.get('SIDEPDF_PADDLE_ENVIRONMENT') || 'sandbox';
  if (!['sandbox', 'production'].includes(mode)) throw Error('Invalid Paddle environment');
  const base = mode === 'production' ? 'https://api.paddle.com/' : 'https://sandbox-api.paddle.com/';
  const response = await fetch(base + path, {
    ...init, headers: {Authorization: 'Bearer ' + env('SIDEPDF_PADDLE_API_KEY'), 'Content-Type': 'application/json', ...init.headers},
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error('Paddle request failed (' + response.status + ')');
  return response.json();
}

export async function adjustments(transaction: string) {
  const all = [];
  let cursor = '';
  do {
    const params = new URLSearchParams({transaction_id: transaction, per_page: '50'});
    if (cursor) params.set('after', cursor);
    const result = await paddle('adjustments?' + params);
    all.push(...result.data);
    if (!result.meta.pagination.has_more) return all;
    const next = result.data.at(-1)?.id;
    if (!next || next === cursor) throw Error('Incomplete adjustment list');
    cursor = next;
  } while (true);
}

export function handler(run: (req: Request) => Promise<Response>) {
  Deno.serve(async req => {
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors(req)});
    if (req.method !== 'POST') return json(req, {error: 'Method not allowed'}, 405);
    try {
      return await run(req);
    } catch (error) {
      console.error('SidePDF endpoint failed', error instanceof Error ? error.message : 'Unknown error');
      return json(req, {error: 'Request failed. Please try again.'}, 500);
    }
  });
}
