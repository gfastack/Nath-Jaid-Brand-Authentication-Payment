// Shared setup for the integration tests: they need the dev server (`npm run dev`) and a Supabase
// project with the migrations applied. Tests skip themselves when either is missing.
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { loadEnv } from '../../scripts/lib/env.mjs';

export const env = loadEnv();
export const BASE = (process.env.TEST_BASE_URL ?? env.TEST_BASE_URL ?? 'http://localhost:4321').replace(/\/$/, '');

export const db =
  env.SUPABASE_URL && env.SUPABASE_SECRET_KEY
    ? createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;

async function serverUp() {
  try {
    const response = await fetch(`${BASE}/api/stock`, { signal: AbortSignal.timeout(5000) });
    return response.status < 500 || response.status === 503;
  } catch {
    return false;
  }
}

async function schemaReady() {
  if (!db) return false;
  const { error } = await db.rpc('stock_levels');
  return !error;
}

/** A reason to skip, or false when the server and database are ready. */
export async function skipReason({ needsDb = true } = {}) {
  if (!(await serverUp())) return `dev server not reachable at ${BASE} (run npm run dev)`;
  if (needsDb && !db) return 'SUPABASE_URL / SUPABASE_SECRET_KEY not set';
  if (needsDb && !(await schemaReady())) return 'migrations not applied (run npm run db:connect -- --seed)';
  return false;
}

export const tag = () => randomUUID().slice(0, 8);

/** A minimal cookie jar for fetch. */
export class Browser {
  cookies = new Map();

  header() {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  store(response) {
    for (const cookie of response.headers.getSetCookie()) {
      const [pair, ...attrs] = cookie.split(';');
      const index = pair.indexOf('=');
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      const expired = attrs.some((a) => /max-age=0\b/i.test(a)) || attrs.some((a) => /expires=thu, 01 jan 1970/i.test(a));
      if (expired || value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  async fetch(path, init = {}) {
    const response = await fetch(`${BASE}${path}`, {
      redirect: 'manual',
      ...init,
      headers: { Cookie: this.header(), ...(init.headers ?? {}) },
    });
    this.store(response);
    return response;
  }

  /** Submits a form the way a browser does (same-origin, so Astro's origin check passes). */
  post(path, fields) {
    return this.fetch(path, {
      method: 'POST',
      headers: { Origin: BASE, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
    });
  }
}

/** Creates a confirmed customer (no email is sent) and returns their credentials. */
export async function createCustomer(fields = {}) {
  const email = `itest-${tag()}@example.test`;
  const password = `pw-${randomUUID()}`;
  const { data, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fields.fullName ?? 'Test Customer' },
    app_metadata: fields.admin ? { role: 'admin' } : {},
  });
  if (error) throw error;
  return { id: data.user.id, email, password };
}

export async function deleteCustomer(id) {
  if (id) await db.auth.admin.deleteUser(id);
}

/** A stock row for a throwaway product slug, so tests never touch real stock. */
export async function createTestStock(onHand) {
  const slug = `itest-${tag()}`;
  const { error } = await db.from('inventory').insert({ product_slug: slug, on_hand: onHand });
  if (error) throw error;
  return slug;
}

export async function createOrder(slug, quantity, { userId = null, email = null } = {}) {
  const { data, error } = await db.rpc('create_pending_order', {
    p_user_id: userId,
    p_email: email,
    p_items: [{ slug, name: 'Integration Test Candle', unit_price_cents: 2400, quantity }],
    p_subtotal_cents: 2400 * quantity,
    p_shipping_cents: 0,
    p_tax_cents: 0,
    p_expires_at: new Date(Date.now() + 31 * 60 * 1000).toISOString(),
  });
  if (error) throw error;
  return data;
}

export async function cleanupStock(slug) {
  const { data: items } = await db.from('order_items').select('order_id').eq('product_slug', slug);
  const orderIds = [...new Set((items ?? []).map((i) => i.order_id))];
  await db.from('inventory_movements').delete().eq('product_slug', slug);
  if (orderIds.length) await db.from('orders').delete().in('id', orderIds);
  await db.from('inventory').delete().eq('product_slug', slug);
}
