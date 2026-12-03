// Authentication and account security against the running dev server.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { BASE, Browser, cleanupStock, createCustomer, createOrder, createTestStock, db, deleteCustomer, env, skipReason } from './helpers.mjs';

const skip = await skipReason();

const nextValue = (html) => /name="next" value="([^"]*)"/.exec(html)?.[1];

async function signIn(customer) {
  const browser = new Browser();
  const response = await browser.post('/account/sign-in', { intent: 'password', email: customer.email, password: customer.password, next: '/account' });
  assert.equal(response.status, 303, 'signing in redirects');
  return browser;
}

async function session(browser) {
  return (await browser.fetch('/api/session')).json();
}

describe('signed-out visitors', { skip: await skipReason({ needsDb: false }) }, () => {
  test('/account sends them to sign in and back', async () => {
    const response = await new Browser().fetch('/account');
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/account/sign-in?next=%2Faccount');
  });

  test('/admin sends them to sign in', async () => {
    const response = await new Browser().fetch('/admin/orders');
    assert.equal(response.status, 302);
    assert.match(response.headers.get('location') ?? '', /^\/account\/sign-in/);
  });

  test('/api/session is null and never cached', async () => {
    const response = await new Browser().fetch('/api/session');
    assert.equal(await response.json(), null);
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
  });

  // Browsers strip literal tabs and newlines, so "/\t/evil.example" would become "//evil.example".
  // (Percent-encoded forms such as "/%09/x" stay on this site and are allowed.)
  for (const payload of ['//evil.example', '/\\evil.example', 'https://evil.example', '/\t/evil.example', '/\n/evil.example', 'javascript:alert(1)', '\\\\evil.example', '/account/sign-out']) {
    test(`ignores the return path ${JSON.stringify(payload)}`, async () => {
      const response = await new Browser().fetch(`/account/sign-in?next=${encodeURIComponent(payload)}`);
      assert.equal(nextValue(await response.text()), '/account');
    });
  }

  test('keeps a same-site return path', async () => {
    const response = await new Browser().fetch(`/account/sign-in?next=${encodeURIComponent('/bag?x=1')}`);
    assert.equal(nextValue(await response.text()), '/bag?x=1');
  });

  test('refuses a sign-in form posted from another site', async () => {
    const response = await fetch(`${BASE}/account/sign-in`, {
      method: 'POST',
      redirect: 'manual',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'email=a%40b.co&password=x',
    });
    assert.equal(response.status, 403);
  });
});

describe('signed-in customers', { skip }, () => {
  let alice;
  let bob;
  let slug;
  let bobOrder;

  before(async () => {
    [alice, bob] = await Promise.all([createCustomer({ fullName: 'Alice Test' }), createCustomer({ fullName: 'Bob Test' })]);
    slug = await createTestStock(5);
    bobOrder = await createOrder(slug, 1, { userId: bob.id, email: bob.email });
  });

  after(async () => {
    if (slug) await cleanupStock(slug);
    await Promise.all([deleteCustomer(alice?.id), deleteCustomer(bob?.id)]);
  });

  test('a wrong password is refused with the brand message', async () => {
    const response = await new Browser().post('/account/sign-in', { intent: 'password', email: alice.email, password: 'wrong-password', next: '/account' });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /That email and password don.t match/);
  });

  test('signing in returns to the requested page and sets the marker cookie', async () => {
    const browser = new Browser();
    const response = await browser.post('/account/sign-in', { intent: 'password', email: alice.email, password: alice.password, next: '/bag' });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), '/bag');
    assert.equal(browser.cookies.get('nj-session'), '1');
  });

  test('the header only ever shows your own identity', async () => {
    const browser = await signIn(alice);
    assert.deepEqual(await session(browser), { id: alice.id, firstName: 'Alice', email: alice.email });
  });

  test("a customer cannot open another customer's order", async () => {
    const browser = await signIn(alice);
    const response = await browser.fetch(`/account/orders/${bobOrder.number}`);
    assert.equal(response.status, 404);
  });

  test('a customer cannot reach /admin', async () => {
    const browser = await signIn(alice);
    for (const path of ['/admin', '/admin/orders', `/admin/orders/${bobOrder.number}`, '/admin/inventory']) {
      assert.equal((await browser.fetch(path)).status, 404, path);
    }
  });

  test('a customer cannot change protected profile fields or orders through the API', async () => {
    const client = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
    await client.auth.signInWithPassword({ email: alice.email, password: alice.password });
    const profile = await client.from('profiles').update({ stripe_customer_id: 'cus_forged' }).eq('id', alice.id);
    assert.ok(profile.error, 'stripe_customer_id is not writable');
    const orders = await client.from('orders').select('id').eq('id', bobOrder.order_id);
    assert.deepEqual(orders.data, [], "Bob's order is invisible");
    const update = await client.from('orders').update({ status: 'paid' }).eq('id', bobOrder.order_id);
    assert.ok(update.error, 'orders are not writable');
    const admin = await client.rpc('admin_set_stock', { p_slug: slug, p_on_hand: 999, p_low_stock_threshold: 1 });
    assert.ok(admin.error, 'admin functions refuse customers');
  });

  test('a forged session cookie is ignored', async () => {
    const browser = new Browser();
    const ref = new URL(env.SUPABASE_URL).hostname.split('.')[0];
    browser.cookies.set(`sb-${ref}-auth-token`, `base64-${Buffer.from(JSON.stringify({ access_token: 'forged', user: { id: alice.id } })).toString('base64url')}`);
    browser.cookies.set('nj-session', '1');
    assert.equal(await session(browser), null);
    assert.equal((await browser.fetch('/account')).status, 302);
  });

  test('a signed-out cookie cannot be reused', async () => {
    const browser = await signIn(alice);
    const saved = new Map(browser.cookies);
    const response = await browser.post('/account/sign-out', {});
    assert.equal(response.status, 303);
    assert.equal(browser.cookies.has('nj-session'), false);

    browser.cookies = saved;
    assert.equal(await session(browser), null, 'the old session no longer works');
  });

  test('a customer can rename themselves', async () => {
    const browser = await signIn(alice);
    const response = await browser.post('/account', { intent: 'profile', full_name: 'Alice Renamed' });
    assert.equal(response.status, 200);
    const { data } = await db.from('profiles').select('full_name').eq('id', alice.id).single();
    assert.equal(data.full_name, 'Alice Renamed');
  });
});
