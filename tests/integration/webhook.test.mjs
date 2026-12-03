// Webhook: signature checks, payment, duplicate delivery, expiry, and refunds.
// Events are signed with STRIPE_WEBHOOK_SECRET, which the dev server must share.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';
import { BASE, cleanupStock, createOrder, createTestStock, db, env, skipReason, tag } from './helpers.mjs';

const skip = (await skipReason()) || (!env.STRIPE_WEBHOOK_SECRET && 'STRIPE_WEBHOOK_SECRET not set');
const stripe = new Stripe(env.STRIPE_SECRET_KEY || 'sk_test_placeholder');

function send(event, { secret = env.STRIPE_WEBHOOK_SECRET, tamper = false } = {}) {
  const payload = JSON.stringify(event);
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
  return fetch(`${BASE}/api/stripe/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Stripe-Signature': signature },
    body: tamper ? payload.replace('"paid"', '"unpaid"') : payload,
  });
}

const event = (type, object) => ({
  id: `evt_test_${tag()}${tag()}`,
  object: 'event',
  type,
  api_version: '2026-09-30.endive',
  created: Math.floor(Date.now() / 1000),
  data: { object },
  livemode: false,
  pending_webhooks: 1,
  request: { id: null, idempotency_key: null },
});

const session = (orderId, sessionId, overrides = {}) => ({
  id: sessionId,
  object: 'checkout.session',
  client_reference_id: orderId,
  metadata: { order_id: orderId },
  payment_status: 'paid',
  status: 'complete',
  payment_intent: `pi_test_${tag()}`,
  customer: null,
  customer_details: { email: 'guest@example.test' },
  amount_subtotal: 4800,
  amount_total: 4956,
  currency: 'usd',
  total_details: { amount_shipping: 0, amount_tax: 156, amount_discount: 0 },
  collected_information: {
    shipping_details: { name: 'Guest Buyer', address: { line1: '1 Test St', city: 'Austin', state: 'TX', postal_code: '78701', country: 'US' } },
  },
  ...overrides,
});

const stockOf = async (slug) => (await db.from('inventory').select('on_hand, reserved').eq('product_slug', slug).single()).data;
const orderOf = async (id) => (await db.from('orders').select('*').eq('id', id).single()).data;

describe('Stripe webhook', { skip }, () => {
  let slug;
  before(async () => {
    slug = await createTestStock(3);
  });
  after(async () => {
    if (slug) await cleanupStock(slug);
  });

  test('rejects a request without a signature', async () => {
    const response = await fetch(`${BASE}/api/stripe/webhook`, { method: 'POST', body: '{}' });
    assert.equal(response.status, 400);
  });

  test('rejects a request signed with another secret', async () => {
    const response = await send(event('checkout.session.completed', {}), { secret: 'whsec_wrong' });
    assert.equal(response.status, 400);
  });

  test('rejects a tampered body', async () => {
    const order = await createOrder(slug, 1);
    const response = await send(event('checkout.session.completed', session(order.order_id, `cs_test_${tag()}`)), { tamper: true });
    assert.equal(response.status, 400);
    await db.rpc('release_stock', { p_order_id: order.order_id });
  });

  test('a paid checkout marks the order paid and commits stock exactly once', async () => {
    const order = await createOrder(slug, 2);
    const sessionId = `cs_test_${tag()}`;
    await db.rpc('attach_checkout_session', { p_order_id: order.order_id, p_session_id: sessionId });
    const before = await stockOf(slug);

    const paid = event('checkout.session.completed', session(order.order_id, sessionId));
    const first = await send(paid);
    assert.equal(first.status, 200);
    assert.equal((await first.json()).outcome, 'processed');

    const row = await orderOf(order.order_id);
    assert.equal(row.status, 'paid');
    assert.equal(row.total_cents, 4956);
    assert.equal(row.email, 'guest@example.test');
    assert.equal(row.shipping_address.city, 'Austin');
    const afterPaid = await stockOf(slug);
    assert.equal(afterPaid.on_hand, before.on_hand - 2);
    assert.equal(afterPaid.reserved, before.reserved - 2);

    const again = await send(paid);
    assert.equal(again.status, 200);
    assert.equal((await again.json()).outcome, 'duplicate');
    assert.deepEqual(await stockOf(slug), afterPaid, 'a duplicate delivery changes nothing');

    // Refunds: partial, then full.
    const pi = row.stripe_payment_intent_id;
    const partial = await send(event('charge.refunded', { id: `ch_${tag()}`, object: 'charge', payment_intent: pi, amount: 4956, amount_refunded: 1000 }));
    assert.equal((await partial.json()).outcome, 'processed');
    assert.equal((await orderOf(order.order_id)).status, 'partially_refunded');
    const full = await send(event('charge.refunded', { id: `ch_${tag()}`, object: 'charge', payment_intent: pi, amount: 4956, amount_refunded: 4956 }));
    assert.equal((await full.json()).outcome, 'processed');
    assert.equal((await orderOf(order.order_id)).status, 'refunded');

    // A dispute flags the order.
    const dispute = await send(event('charge.dispute.created', { id: `dp_${tag()}`, object: 'dispute', payment_intent: pi, amount: 4956, reason: 'fraudulent', status: 'needs_response' }));
    assert.equal((await dispute.json()).outcome, 'processed');
    assert.equal((await orderOf(order.order_id)).needs_attention, true);
  });

  test('an expired checkout releases its reservation', async () => {
    const order = await createOrder(slug, 1);
    const sessionId = `cs_test_${tag()}`;
    await db.rpc('attach_checkout_session', { p_order_id: order.order_id, p_session_id: sessionId });
    const reserved = (await stockOf(slug)).reserved;

    const response = await send(event('checkout.session.expired', session(order.order_id, sessionId, { status: 'expired', payment_status: 'unpaid' })));
    assert.equal(response.status, 200);
    assert.equal((await orderOf(order.order_id)).status, 'expired');
    assert.equal((await stockOf(slug)).reserved, reserved - 1);
  });

  test('ignores events it does not handle', async () => {
    const response = await send(event('customer.created', { id: 'cus_x', object: 'customer' }));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).outcome, 'ignored');
  });
});
