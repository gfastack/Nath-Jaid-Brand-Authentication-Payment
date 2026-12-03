// Money and shipping rules shared by the bag estimate (browser) and the checkout API (server).
// Rates come from src/data/company.ts; amounts are integer cents everywhere except display.
import { company } from '../data/company';
import { MAX_QUANTITY } from '../scripts/bag';

export { MAX_QUANTITY };

export function toCents(dollars: number): number {
  return Math.round(dollars * 100);
}

/** "$24", "$24.78" — whole dollars drop the cents, matching formatPrice in src/data/catalog.ts. */
export function formatCents(cents: number): string {
  const dollars = cents / 100;
  return `$${Number.isInteger(dollars) ? dollars : dollars.toFixed(2)}`;
}

export function qualifiesForFreeShipping(subtotalCents: number): boolean {
  return subtotalCents >= toCents(company.freeShippingThreshold);
}

export function shippingCents(subtotalCents: number): number {
  return qualifiesForFreeShipping(subtotalCents) ? 0 : toCents(company.shippingFlatRate);
}

/** Sales tax on candles only, rounded per line the way Stripe applies a tax rate to each line item. */
export function taxCents(lineTotalsCents: number[]): number {
  return lineTotalsCents.reduce((sum, line) => sum + Math.round((line * company.salesTaxPercent) / 100), 0);
}

export function isValidQuantity(quantity: unknown): quantity is number {
  return typeof quantity === 'number' && Number.isInteger(quantity) && quantity >= 1 && quantity <= MAX_QUANTITY;
}
