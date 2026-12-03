-- Stock and order functions: reservations, expiry, payment, refunds, restocking, and the
-- status rules. Runs in a transaction that is rolled back.
begin;
select plan(31);

insert into public.inventory (product_slug, on_hand, low_stock_threshold) values ('test-candle', 2, 1), ('other-candle', 10, 5);

create temporary table t (key text primary key, val jsonb);

-- Reserving
insert into t values ('a', public.create_pending_order(null, null,
  '[{"slug": "test-candle", "name": "Test", "unit_price_cents": 2400, "quantity": 2}]', 4800, 0, 156, now() + interval '30 minutes'));
select ok((select (val ->> 'ok')::boolean from t where key = 'a'), 'an order for the last two candles is accepted');
select ok((select val ->> 'number' from t where key = 'a') ~ '^NJ-1\d{5}$', 'orders get an NJ- number');
select is((select reserved from public.inventory where product_slug = 'test-candle'), 2, 'its stock is reserved');
select is((select total_cents from public.orders where id = (select (val ->> 'order_id')::uuid from t where key = 'a')), 4956,
  'the pending total includes the tax estimate');
select is((select state from public.stock_levels() where product_slug = 'test-candle'), 'sold_out',
  'fully reserved stock shows as sold out');

insert into t values ('b', public.create_pending_order(null, null,
  '[{"slug": "test-candle", "name": "Test", "unit_price_cents": 2400, "quantity": 1}]', 2400, 600, 78, now() + interval '30 minutes'));
select ok(not (select (val ->> 'ok')::boolean from t where key = 'b'), 'a second buyer is refused');
select is((select val -> 'shortages' -> 0 ->> 'available' from t where key = 'b'), '0', 'the refusal says how many are left');
select is((select count(*)::int from public.orders), 1, 'a refused checkout creates no order');

select throws_ok($$ select public.create_pending_order(null, null,
  '[{"slug": "other-candle", "name": "Other", "unit_price_cents": 2400, "quantity": 1}]', 100, 0, 0, now()) $$,
  '23514', null, 'a subtotal that does not match the items is rejected');
select is((select (val ->> 'ok')::boolean from (select public.create_pending_order(null, null,
  '[{"slug": "unknown-candle", "name": "Unknown", "unit_price_cents": 2400, "quantity": 1}]', 2400, 600, 0, now()) as val) s),
  false, 'a product with no stock row cannot be bought');

-- Expiry releases the reservation, once
select ok(public.release_stock((select (val ->> 'order_id')::uuid from t where key = 'a')), 'an abandoned checkout is released');
select is((select reserved from public.inventory where product_slug = 'test-candle'), 0, 'its reservation is returned');
select is((select status::text from public.orders where id = (select (val ->> 'order_id')::uuid from t where key = 'a')), 'expired',
  'the order is marked expired');
select ok(not public.release_stock((select (val ->> 'order_id')::uuid from t where key = 'a')), 'releasing twice does nothing');

-- Payment commits stock, once
insert into t values ('c', public.create_pending_order(null, null,
  '[{"slug": "test-candle", "name": "Test", "unit_price_cents": 2400, "quantity": 2}]', 4800, 0, 156, now() + interval '30 minutes'));
do $$ begin perform public.attach_checkout_session((select (val ->> 'order_id')::uuid from t where key = 'c'), 'cs_test_c'); end $$;
select is(public.handle_checkout_completed('evt_c1', (select (val ->> 'order_id')::uuid from t where key = 'c'), 'cs_test_c',
  'pi_c', null, 'guest@example.test', 4800, 0, 156, 4956, 'usd', '{"name": "Guest"}'), 'processed', 'a paid checkout is processed');
select is((select on_hand from public.inventory where product_slug = 'test-candle'), 0, 'paid stock leaves on-hand');
select is((select reserved from public.inventory where product_slug = 'test-candle'), 0, 'and leaves reserved');
select is((select sum(delta)::int from public.inventory_movements where product_slug = 'test-candle' and reason = 'sale'), -2,
  'the sale is in the ledger');
select is(public.handle_checkout_completed('evt_c1', (select (val ->> 'order_id')::uuid from t where key = 'c'), 'cs_test_c',
  'pi_c', null, 'guest@example.test', 4800, 0, 156, 4956, 'usd', '{}'), 'duplicate', 'a duplicate delivery is recognised');
select is((select count(*)::int from public.inventory_movements where product_slug = 'test-candle'), 1,
  'a duplicate delivery changes nothing');
select throws_ok($$ select public.handle_checkout_completed('evt_c2', (select (val ->> 'order_id')::uuid from t where key = 'c'),
  'cs_other', 'pi_c', null, null, 0, 0, 0, 0, 'usd', null) $$, null, null, 'an event for another session is rejected');

-- Status rules
select throws_ok($$ update public.orders set status = 'pending_payment' where stripe_checkout_session_id = 'cs_test_c' $$,
  '23514', null, 'a paid order cannot go back to pending');

-- Refunds
select is(public.handle_charge_refunded('evt_r1', 'pi_c', 1000, 4956), 'processed', 'a partial refund is processed');
select is((select status::text from public.orders where stripe_payment_intent_id = 'pi_c'), 'partially_refunded',
  'a partial refund marks the order partly refunded');
select is(public.handle_charge_refunded('evt_r2', 'pi_c', 4956, 4956), 'processed', 'a full refund is processed');
select is((select status::text from public.orders where stripe_payment_intent_id = 'pi_c'), 'refunded', 'a full refund marks the order refunded');

-- Restocking happens once
select ok(public.restock_order((select (val ->> 'order_id')::uuid from t where key = 'c')), 'a refunded order can be restocked');
select is((select on_hand from public.inventory where product_slug = 'test-candle'), 2, 'its candles return to stock');
select ok(not public.restock_order((select (val ->> 'order_id')::uuid from t where key = 'c')), 'restocking twice does nothing');

-- The constraint holds even for the service role
select throws_ok($$ update public.inventory set reserved = on_hand + 1 where product_slug = 'other-candle' $$,
  '23514', null, 'reserved stock can never exceed on-hand stock');

-- Stale reservations are swept by the next checkout
insert into t values ('d', public.create_pending_order(null, null,
  '[{"slug": "other-candle", "name": "Other", "unit_price_cents": 2400, "quantity": 3}]', 7200, 0, 234, now() - interval '1 hour'));
do $$ begin perform public.create_pending_order(null, null,
  '[{"slug": "other-candle", "name": "Other", "unit_price_cents": 2400, "quantity": 1}]', 2400, 600, 78, now() + interval '30 minutes'); end $$;
select is((select status::text from public.orders where id = (select (val ->> 'order_id')::uuid from t where key = 'd')), 'expired',
  'a reservation past its expiry is released by the next checkout');

select * from finish();
rollback;
