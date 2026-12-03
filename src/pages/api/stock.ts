// GET /api/stock — availability for live products: { [slug]: 'in_stock' | 'low' | 'sold_out' }.
// Never exact counts. Cached briefly at the edge; checkout re-validates stock regardless.
// Without Supabase it returns {}, and the storefront treats every candle as available.
import type { APIRoute } from 'astro';
import { liveProducts } from '../../data/catalog';
import { publicClient, supabaseConfigured } from '../../lib/server/supabase';

export const prerender = false;

export type StockState = 'in_stock' | 'low' | 'sold_out';

export const GET: APIRoute = async () => {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=30' };
  if (!supabaseConfigured()) return new Response('{}', { headers });

  const { data, error } = await publicClient().rpc('stock_levels');
  if (error) {
    console.error('stock_levels failed', error);
    return new Response('{}', { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }

  const levels = new Map(data.map((row) => [row.product_slug, row.state as StockState]));
  // A live product without a stock row can't be bought, so it reads as sold out.
  const stock = Object.fromEntries(liveProducts.map((p) => [p.slug, levels.get(p.slug) ?? 'sold_out']));
  return new Response(JSON.stringify(stock), { headers });
};
