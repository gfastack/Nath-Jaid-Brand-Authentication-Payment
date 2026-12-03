// Stripe event handling. Webhooks are the source of truth for payment: an order becomes paid only here.
// Each event is passed to one database function that records the event ID and applies its effects in
// a single transaction, so a duplicate delivery changes nothing and a failed one is safely retried.
import type Stripe from 'stripe';
import { serviceClient } from './supabase';

/** Subscribe the Stripe webhook endpoint to exactly these events. */
export const handledEvents = [
  'checkout.session.completed',
  'checkout.session.expired',
  'charge.refunded',
  'charge.dispute.created',
] as const;

export type WebhookOutcome = 'processed' | 'duplicate' | 'ignored';

const idOf = (value: string | { id: string } | null | undefined) => (typeof value === 'string' ? value : value?.id ?? null);

function orderIdOf(session: Stripe.Checkout.Session): string | null {
  return session.metadata?.order_id ?? session.client_reference_id ?? null;
}

async function call(fn: Parameters<ReturnType<typeof serviceClient>['rpc']>[0], args: object): Promise<WebhookOutcome> {
  const { data, error } = await serviceClient().rpc(fn, args as never);
  if (error) throw new Error(`${fn} failed: ${error.message}`);
  return data as unknown as WebhookOutcome;
}

export async function handleEvent(event: Stripe.Event): Promise<WebhookOutcome> {
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object;
      const orderId = orderIdOf(session);
      // Card and wallet payments are always paid on completion; anything else isn't ours to fulfil.
      if (!orderId || session.payment_status !== 'paid') return 'ignored';
      const shipping = session.collected_information?.shipping_details;
      return call('handle_checkout_completed', {
        p_event_id: event.id,
        p_order_id: orderId,
        p_session_id: session.id,
        p_payment_intent_id: idOf(session.payment_intent),
        p_customer_id: idOf(session.customer),
        p_email: session.customer_details?.email ?? null,
        p_subtotal_cents: session.amount_subtotal ?? 0,
        p_shipping_cents: session.total_details?.amount_shipping ?? 0,
        p_tax_cents: session.total_details?.amount_tax ?? 0,
        p_total_cents: session.amount_total ?? 0,
        p_currency: session.currency ?? 'usd',
        p_shipping_address: shipping ? { name: shipping.name, ...shipping.address } : null,
      });
    }

    case 'checkout.session.expired': {
      const orderId = orderIdOf(event.data.object);
      if (!orderId) return 'ignored';
      return call('handle_checkout_expired', { p_event_id: event.id, p_order_id: orderId });
    }

    case 'charge.refunded': {
      const charge = event.data.object;
      const paymentIntent = idOf(charge.payment_intent);
      if (!paymentIntent) return 'ignored';
      return call('handle_charge_refunded', {
        p_event_id: event.id,
        p_payment_intent_id: paymentIntent,
        p_amount_refunded_cents: charge.amount_refunded,
        p_amount_cents: charge.amount,
      });
    }

    case 'charge.dispute.created': {
      const dispute = event.data.object;
      const paymentIntent = idOf(dispute.payment_intent);
      if (!paymentIntent) return 'ignored';
      return call('handle_dispute_created', {
        p_event_id: event.id,
        p_payment_intent_id: paymentIntent,
        p_dispute: { dispute_id: dispute.id, reason: dispute.reason, amount_cents: dispute.amount, status: dispute.status },
      });
    }

    default:
      return 'ignored';
  }
}
