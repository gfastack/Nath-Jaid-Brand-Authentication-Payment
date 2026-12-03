// POST /api/checkout — { items: [{ slug, quantity }] } → { url } for Stripe Checkout.
// The server re-validates everything; prices and totals come from src/data/ only.
import type { APIRoute } from 'astro';
import { commerceConfigured, createCheckout } from '../../lib/server/checkout';
import { serviceClient } from '../../lib/server/supabase';

export const prerender = false;

const RATE_LIMIT = { limit: 10, windowSeconds: 600 };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

export const POST: APIRoute = async ({ request, url, locals, clientAddress }) => {
  if (!commerceConfigured()) return json({ error: 'unavailable', redirect: '/checkout/unavailable' }, 503);

  // Astro's origin check covers form posts; JSON posts are checked here as well.
  if (request.headers.get('origin') !== url.origin) return json({ error: 'forbidden' }, 403);
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'invalid' }, 415);

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || clientAddress || 'unknown';
  const { data: allowed, error: limitError } = await serviceClient().rpc('check_rate_limit', {
    p_key: `checkout:${ip}`,
    p_limit: RATE_LIMIT.limit,
    p_window_seconds: RATE_LIMIT.windowSeconds,
  });
  if (limitError) console.error('Rate limit check failed', limitError);
  if (allowed === false) {
    return json({ error: 'rate_limited', message: 'Too many checkout attempts. Please wait a few minutes and try again.' }, 429);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid', message: 'Your bag could not be read. Please refresh and try again.' }, 400);
  }

  try {
    const result = await createCheckout(body, locals.user, url.origin);
    if (result.ok) return json({ url: result.url });
    return json({ error: result.error, message: result.message, shortages: result.shortages }, result.status);
  } catch (error) {
    console.error('Checkout failed', error);
    return json({ error: 'server', message: "We couldn't open checkout just now. Your bag is safe — please try again in a moment." }, 500);
  }
};
