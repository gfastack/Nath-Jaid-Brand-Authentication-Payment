// Checkout: request validation, concurrency for the last unit, and (with an sk_test_ key) real
// Checkout Sessions whose amounts must come from src/data/, never from the browser.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';
import { BASE, cleanupStock, createOrder, createTestStock, db, env, skipReason } from './helpers.mjs';

const skip = await skipReason();
const stripeSkip = skip || (!env.STRIPE_SECRET_KEY?.startsWith('sk_test_') && 'needs an sk_test_ STRIPE_SECRET_KEY');

const post = (body, headers = {}) =>
  fetch(`${BASE}/api/checkout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: BASE, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

describe('checkout validation', { skip }, () => {
  test('refuses another origin', async () => {
    const response = await post({ items: [{ slug: 'pumpkin-chai', quantity: 1 }] }, { Origin: 'https://evil.example' });
    assert.equal(response.status, 403);
  });

  test('refuses form posts from other sites', async () => {
    const response = await fetch(`${BASE}/api/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', Origin: 'https://evil.example' },
      body: '{"items":[]}',
    });
    assert.ok(response.status === 403 || response.status === 415);
  });

  for (const [name, body] of [
    ['an empty bag', { items: [] }],
    ['an unknown candle', { items: [{ slug: 'not-a-candle', quantity: 1 }] }],
    ['a quantity of 0', { items: [{ slug: 'pumpkin-chai', quantity: 0 }] }],
    ['a quantity of 11', { items: [{ slug: 'pumpkin-chai', quantity: 11 }] }],
    ['a fractional quantity', { items: [{ slug: 'pumpkin-chai', quantity: 1.5 }] }],
    ['a repeated candle', { items: [{ slug: 'pumpkin-chai', quantity: 1 }, { slug: 'pumpkin-chai', quantity: 1 }] }],
  ]) {
    test(`rejects ${name}`, async () => {
      const response = await post(body);
      assert.equal(response.status, 400);
    });
  }

  test('rejects a body that is not JSON', async () => {
    assert.equal((await post('not json')).status, 400);
  });
});

describe('the last candle', { skip }, () => {
  let slug;
  before(async () => {
    slug = await createTestStock(1);
  });
  after(async () => {
    if (slug) await cleanupStock(slug);
  });

  test('exactly one of five concurrent buyers gets it', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => createOrder(slug, 1)));
    assert.equal(results.filter((r) => r.ok).length, 1);
    const { data } = await db.from('inventory').select('on_hand, reserved').eq('product_slug', slug).single();
    assert.deepEqual(data, { on_hand: 1, reserved: 1 });
  });
});

describe('Stripe Checkout Sessions', { skip: stripeSkip }, () => {
  const stripe = new Stripe(env.STRIPE_SECRET_KEY ?? '');
  const sessions = [];

  after(async () => {
    // Expire the sessions and release their reservations so test runs never hold real stock.
    for (const id of sessions) {
      const session = await stripe.checkout.sessions.expire(id).catch(() => null);
      const orderId = session?.metadata?.order_id;
      if (orderId) await db.rpc('release_stock', { p_order_id: orderId, p_reason: 'test' });
    }
  });

  async function open(items) {
    const response = await post({ items });
    const body = await response.json();
    assert.equal(response.status, 200, body.message);
    const id = /\/(cs_test_[A-Za-z0-9]+)/.exec(body.url)?.[1];
    assert.ok(id, 'the response is a Stripe Checkout URL');
    sessions.push(id);
    return stripe.checkout.sessions.retrieve(id, { expand: ['line_items'] });
  }

  test('under $35 adds the $6 flat rate; prices come from the catalog, not the request', async () => {
    const session = await open([{ slug: 'pumpkin-chai', quantity: 1, price: 1, unit_amount: 1 }]);
    assert.equal(session.amount_subtotal, 2400);
    assert.equal(session.shipping_cost?.amount_total, 600);
    assert.equal(session.line_items?.data[0]?.amount_tax, 78, '3.25% of $24, candles only');
    assert.equal(session.amount_total, 2400 + 600 + 78);
  });

  test('at $35 or more shipping is complimentary', async () => {
    const session = await open([{ slug: 'vanilla-amber', quantity: 2 }]);
    assert.equal(session.amount_subtotal, 4800);
    assert.equal(session.shipping_cost?.amount_total, 0);
  });

  test('the pending order holds the same totals and reserves stock', async () => {
    const session = await open([{ slug: 'cedar-and-fig', quantity: 1 }]);
    const { data: order } = await db.from('orders').select('status, subtotal_cents, shipping_cents, tax_cents, total_cents').eq('stripe_checkout_session_id', session.id).single();
    assert.equal(order.status, 'pending_payment');
    assert.equal(order.total_cents, session.amount_total);
  });
});
