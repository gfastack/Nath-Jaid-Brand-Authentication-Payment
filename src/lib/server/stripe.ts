// Stripe client, checkout-session builder, and webhook verification. Server only.
import Stripe from 'stripe';
import { STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET } from 'astro:env/server';
import { company } from '../../data/company';

let client: Stripe | undefined;

export function stripeConfigured(): boolean {
  return Boolean(STRIPE_SECRET_KEY && STRIPE_WEBHOOK_SECRET);
}

export function stripe(): Stripe {
  client ??= new Stripe(STRIPE_SECRET_KEY!, {
    maxNetworkRetries: 2,
    appInfo: { name: 'nath-jaid-website' },
  });
  return client;
}

/** Verifies the signature against the raw body. Throws on anything unverified. */
export function verifyWebhook(rawBody: string, signature: string | null): Promise<Stripe.Event> {
  if (!signature) throw new Error('Missing Stripe-Signature header');
  return stripe().webhooks.constructEventAsync(rawBody, signature, STRIPE_WEBHOOK_SECRET!);
}

const TAX_RATE_TAG = 'nathjaid-sales-tax';
let taxRateId: string | undefined;

/** Finds the sales-tax rate from src/data/company.ts in Stripe, creating it the first time. */
export async function salesTaxRate(): Promise<string> {
  if (taxRateId) return taxRateId;
  const percentage = company.salesTaxPercent;
  for await (const rate of stripe().taxRates.list({ active: true, limit: 100 })) {
    if (rate.metadata?.tag === TAX_RATE_TAG && rate.percentage === percentage && !rate.inclusive) {
      taxRateId = rate.id;
      return rate.id;
    }
  }
  const created = await stripe().taxRates.create(
    {
      display_name: 'Sales tax',
      percentage,
      inclusive: false,
      country: 'US',
      description: `${percentage}% on candles, not shipping`,
      metadata: { tag: TAX_RATE_TAG },
    },
    { idempotencyKey: `${TAX_RATE_TAG}-${percentage}` },
  );
  taxRateId = created.id;
  return created.id;
}

export interface CheckoutLine {
  name: string;
  unitAmountCents: number;
  quantity: number;
  imageUrl?: string;
}

export interface CheckoutSessionInput {
  orderId: string;
  orderNumber: string;
  lines: CheckoutLine[];
  shippingCents: number;
  taxRateId: string;
  expiresAt: Date;
  origin: string;
  /** Signed-in customers reuse their Stripe Customer; guests enter their email on Stripe's page. */
  customerId?: string;
}

export function buildCheckoutSession(input: CheckoutSessionInput): Stripe.Checkout.SessionCreateParams {
  const shippingName = input.shippingCents === 0 ? 'Complimentary shipping' : 'Standard shipping';
  return {
    mode: 'payment',
    // Cards, plus the wallets (Apple Pay, Google Pay) that run on them.
    allowed_payment_method_types: ['card'],
    client_reference_id: input.orderId,
    metadata: { order_id: input.orderId, order_number: input.orderNumber },
    payment_intent_data: { metadata: { order_id: input.orderId, order_number: input.orderNumber } },
    line_items: input.lines.map((line) => ({
      quantity: line.quantity,
      tax_rates: [input.taxRateId],
      price_data: {
        currency: company.currency,
        unit_amount: line.unitAmountCents,
        product_data: { name: line.name, ...(line.imageUrl ? { images: [line.imageUrl] } : {}) },
      },
    })),
    shipping_address_collection: {
      allowed_countries: company.shipToCountries as Stripe.Checkout.SessionCreateParams.ShippingAddressCollection.AllowedCountry[],
    },
    shipping_options: [
      {
        shipping_rate_data: {
          type: 'fixed_amount',
          display_name: shippingName,
          fixed_amount: { amount: input.shippingCents, currency: company.currency },
        },
      },
    ],
    ...(input.customerId ? { customer: input.customerId } : { customer_creation: 'if_required' as const }),
    expires_at: Math.floor(input.expiresAt.getTime() / 1000),
    success_url: `${input.origin}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${input.origin}/bag?checkout=cancelled`,
  };
}
