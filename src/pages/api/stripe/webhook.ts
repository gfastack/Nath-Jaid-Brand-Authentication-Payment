// POST /api/stripe/webhook — verifies the Stripe signature on the raw body, then handles the event.
// 400 for anything unverified; 500 lets Stripe retry when processing fails.
import type { APIRoute } from 'astro';
import { stripeConfigured, verifyWebhook } from '../../../lib/server/stripe';
import { supabaseConfigured } from '../../../lib/server/supabase';
import { handleEvent } from '../../../lib/server/webhook';

export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export const POST: APIRoute = async ({ request }) => {
  if (!stripeConfigured() || !supabaseConfigured()) return json({ error: 'Commerce is not configured' }, 503);

  const rawBody = await request.text();
  let event;
  try {
    event = await verifyWebhook(rawBody, request.headers.get('stripe-signature'));
  } catch {
    return json({ error: 'Invalid signature' }, 400);
  }

  try {
    const outcome = await handleEvent(event);
    return json({ received: true, outcome });
  } catch (error) {
    console.error(`Webhook ${event.type} (${event.id}) failed`, error);
    return json({ error: 'Processing failed' }, 500);
  }
};
