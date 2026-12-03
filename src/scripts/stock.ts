// Stock states for the static storefront, fetched once per page from /api/stock.
// A progressive enhancement: if the request fails, every candle reads as available and
// checkout still re-validates stock on the server. Copy from brand/voice.md ("Stock messages").
export type StockState = 'in_stock' | 'low' | 'sold_out';
export type StockLevels = Record<string, StockState>;

export const stockCopy: Record<Exclude<StockState, 'in_stock'>, string> = {
  low: 'Only a few left',
  sold_out: 'Sold out',
};

let request: Promise<StockLevels> | undefined;

export function loadStock(): Promise<StockLevels> {
  request ??= fetch('/api/stock', { headers: { Accept: 'application/json' } })
    .then((response) => (response.ok ? (response.json() as Promise<StockLevels>) : {}))
    .catch(() => ({}));
  return request;
}

/** Fills every `[data-stock-note="<slug>"]` with the low-stock or sold-out note. */
export async function renderStockNotes(root: ParentNode = document): Promise<StockLevels> {
  const levels = await loadStock();
  root.querySelectorAll<HTMLElement>('[data-stock-note]').forEach((note) => {
    const state = levels[note.dataset.stockNote ?? ''];
    const text = state && state !== 'in_stock' ? stockCopy[state] : '';
    note.textContent = text;
    note.hidden = !text;
  });
  return levels;
}
