// Checkout session creation: validate the bag against src/data/, reserve stock with a pending
// order, then open a Stripe Checkout Session. Prices and totals never come from the browser.
import type { User } from '@supabase/supabase-js';
import { getImage } from 'astro:assets';
import { liveProducts } from '../../data/catalog';
import type { Product } from '../../data/types';
import { isValidQuantity, shippingCents, taxCents, toCents } from '../commerce';
import { serviceClient, supabaseConfigured } from './supabase';
import { buildCheckoutSession, salesTaxRate, stripe, stripeConfigured, type CheckoutLine } from './stripe';

/** Stripe needs at least 30 minutes; the extra minute absorbs the time the request takes. */
const SESSION_MINUTES = 31;

export function commerceConfigured(): boolean {
  return supabaseConfigured() && stripeConfigured();
}

export interface BagItem {
  slug: string;
  quantity: number;
}

export interface Shortage {
  slug: string;
  name: string;
  available: number;
  message: string;
}

export type CheckoutResult =
  | { ok: true; url: string; orderNumber: string }
  | { ok: false; status: number; error: 'invalid' | 'stock' | 'payment'; message: string; shortages?: Shortage[] };

const invalid = (message: string): CheckoutResult => ({ ok: false, status: 400, error: 'invalid', message });

/** Accepts only `{ items: [{ slug, quantity }] }` with live slugs, 1–10 of each, and no repeats. */
export function parseBag(body: unknown): { items: { product: Product; quantity: number }[] } | { error: string } {
  const items = (body as { items?: unknown } | null)?.items;
  if (!Array.isArray(items) || items.length === 0) return { error: 'Your bag is empty.' };
  if (items.length > liveProducts.length) return { error: 'Your bag has items we could not recognise.' };

  const seen = new Set<string>();
  const parsed: { product: Product; quantity: number }[] = [];
  for (const item of items) {
    const { slug, quantity } = (item ?? {}) as Partial<BagItem>;
    const product = typeof slug === 'string' ? liveProducts.find((p) => p.slug === slug) : undefined;
    if (!product || seen.has(product.slug)) return { error: 'Your bag has items we could not recognise.' };
    if (!isValidQuantity(quantity)) return { error: 'Each candle can be ordered in quantities of 1 to 10.' };
    seen.add(product.slug);
    parsed.push({ product, quantity });
  }
  return { items: parsed };
}

function shortageMessage(name: string, available: number): string {
  return available > 0
    ? `Only ${available} ${name} left — we've kept your bag as it was. Update the quantity to continue.`
    : `${name} has just sold out — remove it to continue.`;
}

/** An absolute image URL for Stripe's page, only when the site is served over https. */
async function productImageUrl(product: Product, origin: string): Promise<string | undefined> {
  const primary = product.images[0];
  if (!primary || !origin.startsWith('https://')) return undefined;
  try {
    const image = await getImage({ src: primary.src, width: 640, format: 'jpeg' });
    return new URL(image.src, origin).href;
  } catch {
    return undefined;
  }
}

async function stripeCustomerFor(user: User): Promise<string> {
  const db = serviceClient();
  const { data: profile } = await db.from('profiles').select('stripe_customer_id, full_name').eq('id', user.id).single();
  if (profile?.stripe_customer_id) return profile.stripe_customer_id;

  const customer = await stripe().customers.create(
    { email: user.email, name: profile?.full_name || undefined, metadata: { user_id: user.id } },
    { idempotencyKey: `customer-${user.id}` },
  );
  await db.from('profiles').update({ stripe_customer_id: customer.id }).eq('id', user.id).is('stripe_customer_id', null);
  return customer.id;
}

export async function createCheckout(body: unknown, user: User | null, origin: string): Promise<CheckoutResult> {
  const bag = parseBag(body);
  if ('error' in bag) return invalid(bag.error);

  const lines = bag.items.map(({ product, quantity }) => ({
    product,
    quantity,
    unitCents: toCents(product.price),
  }));
  const subtotal = lines.reduce((sum, line) => sum + line.unitCents * line.quantity, 0);
  const shipping = shippingCents(subtotal);
  const tax = taxCents(lines.map((line) => line.unitCents * line.quantity));
  const expiresAt = new Date(Date.now() + SESSION_MINUTES * 60 * 1000);

  const db = serviceClient();
  const { data, error } = await db.rpc('create_pending_order', {
    p_user_id: user?.id ?? null,
    p_email: user?.email ?? null,
    p_items: lines.map((line) => ({
      slug: line.product.slug,
      name: line.product.name,
      unit_price_cents: line.unitCents,
      quantity: line.quantity,
    })),
    p_subtotal_cents: subtotal,
    p_shipping_cents: shipping,
    p_tax_cents: tax,
    p_expires_at: expiresAt.toISOString(),
  });
  if (error) throw new Error(`create_pending_order failed: ${error.message}`);

  const result = data as
    | { ok: true; order_id: string; number: string }
    | { ok: false; shortages: { slug: string; available: number }[] };

  if (!result.ok) {
    const shortages = result.shortages.map(({ slug, available }) => {
      const name = liveProducts.find((p) => p.slug === slug)?.name ?? slug;
      return { slug, name, available, message: shortageMessage(name, available) };
    });
    return { ok: false, status: 409, error: 'stock', message: shortages.map((s) => s.message).join(' '), shortages };
  }

  try {
    const [taxRateId, customerId, images] = await Promise.all([
      salesTaxRate(),
      user ? stripeCustomerFor(user) : Promise.resolve(undefined),
      Promise.all(lines.map((line) => productImageUrl(line.product, origin))),
    ]);
    const stripeLines: CheckoutLine[] = lines.map((line, index) => ({
      name: line.product.name,
      unitAmountCents: line.unitCents,
      quantity: line.quantity,
      imageUrl: images[index],
    }));

    const session = await stripe().checkout.sessions.create(
      buildCheckoutSession({
        orderId: result.order_id,
        orderNumber: result.number,
        lines: stripeLines,
        shippingCents: shipping,
        taxRateId,
        expiresAt,
        origin,
        customerId,
      }),
      { idempotencyKey: `checkout-${result.order_id}` },
    );

    const { error: attachError } = await db.rpc('attach_checkout_session', {
      p_order_id: result.order_id,
      p_session_id: session.id,
    });
    if (attachError) throw new Error(`attach_checkout_session failed: ${attachError.message}`);
    if (!session.url) throw new Error('Stripe returned no checkout URL');

    return { ok: true, url: session.url, orderNumber: result.number };
  } catch (cause) {
    // Give the reserved candles back straight away rather than waiting for the reservation to lapse.
    await db.rpc('release_stock', { p_order_id: result.order_id, p_reason: 'checkout_failed' });
    console.error('Checkout session could not be created', cause);
    return {
      ok: false,
      status: 502,
      error: 'payment',
      message: "We couldn't open checkout just now. Your bag is safe — please try again in a moment.",
    };
  }
}
