-- Opening stock rows for the live Fall Collection (slugs from src/data/collections/fall.ts).
-- Quantities are placeholders for testing; set real stock in /admin/inventory.
-- Existing rows are left alone, so re-running the seed never overwrites real stock.
insert into public.inventory (product_slug, on_hand, low_stock_threshold) values
  ('pumpkin-chai', 24, 5),
  ('apple-cider-hearth', 24, 5),
  ('vanilla-amber', 24, 5),
  ('cedar-and-fig', 24, 5)
on conflict (product_slug) do nothing;
