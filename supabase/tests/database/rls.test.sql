-- Row Level Security: customers see only their own rows, anonymous visitors see nothing,
-- and only admins reach admin data. Runs in a transaction that is rolled back.
begin;
select plan(24);

-- Fixtures: two customers, an admin, an unverified customer, and orders for each.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'alice@example.test', now(), '{"full_name": "Alice Hart"}', '{}'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'bob@example.test', now(), '{"full_name": "Bob Lane"}', '{}'),
  ('cccccccc-0000-0000-0000-000000000003', 'admin@example.test', now(), '{}', '{"role": "admin"}'),
  ('dddddddd-0000-0000-0000-000000000004', 'guest@example.test', null, '{}', '{}');

insert into public.inventory (product_slug, on_hand) values ('rls-candle', 50);

do $$ begin perform public.create_pending_order('aaaaaaaa-0000-0000-0000-000000000001', 'alice@example.test',
  '[{"slug": "rls-candle", "name": "RLS Candle", "unit_price_cents": 2400, "quantity": 1}]', 2400, 600, 78, now() + interval '30 minutes'); end $$;
do $$ begin perform public.create_pending_order('bbbbbbbb-0000-0000-0000-000000000002', 'bob@example.test',
  '[{"slug": "rls-candle", "name": "RLS Candle", "unit_price_cents": 2400, "quantity": 2}]', 4800, 0, 156, now() + interval '30 minutes'); end $$;
do $$ begin perform public.create_pending_order(null, 'guest@example.test',
  '[{"slug": "rls-candle", "name": "RLS Candle", "unit_price_cents": 2400, "quantity": 1}]', 2400, 600, 78, now() + interval '30 minutes'); end $$;

select is((select full_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'Alice Hart',
  'sign-up creates a profile with the name');

-- Anonymous visitors
set local role anon;
select throws_ok($$ select * from public.orders $$, '42501', null, 'anon cannot read orders');
select throws_ok($$ select * from public.order_items $$, '42501', null, 'anon cannot read order items');
select throws_ok($$ select * from public.profiles $$, '42501', null, 'anon cannot read profiles');
select throws_ok($$ select * from public.inventory $$, '42501', null, 'anon cannot read stock counts');
select throws_ok($$ select * from public.rate_limits $$, '42501', null, 'anon cannot read rate limits');
select ok((select count(*) from public.stock_levels() where product_slug = 'rls-candle') = 1, 'anon can read stock states');
select throws_ok($$ select public.create_pending_order(null, null, '[]', 0, 0, 0, now()) $$, '42501', null,
  'anon cannot create orders directly');
reset role;

-- Alice
set local role authenticated;
set local request.jwt.claims to '{"sub": "aaaaaaaa-0000-0000-0000-000000000001", "role": "authenticated", "app_metadata": {}}';
select results_eq($$ select email from public.orders $$, $$ values ('alice@example.test') $$, 'Alice sees only her own order');
select is((select count(*)::int from public.order_items), 1, 'Alice sees only her own order items');
select is_empty($$ select * from public.orders where email = 'bob@example.test' $$, 'Alice cannot read Bob''s order');
select is((select count(*)::int from public.profiles), 1, 'Alice sees only her own profile');
select is_empty($$ select * from public.inventory $$, 'customers cannot read stock counts');
select is_empty($$ select * from public.order_events $$, 'customers cannot read the order audit trail');
select throws_ok($$ update public.orders set status = 'paid' $$, '42501', null, 'customers cannot change orders');
select throws_ok($$ delete from public.orders $$, '42501', null, 'customers cannot delete orders');
select throws_ok($$ update public.profiles set stripe_customer_id = 'cus_fake' $$, '42501', null,
  'customers cannot change their Stripe customer');
update public.profiles set full_name = 'Alice H.' where id = 'bbbbbbbb-0000-0000-0000-000000000002';
update public.profiles set full_name = 'Alice H.' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select throws_ok($$ select public.admin_set_stock('rls-candle', 999, 5) $$, '42501', 'Admins only',
  'customers cannot use admin actions');
select throws_ok($$ select public.handle_checkout_expired('evt_fake', gen_random_uuid()) $$, '42501', null,
  'customers cannot call webhook handlers');
reset role;

select is((select full_name from public.profiles where id = 'bbbbbbbb-0000-0000-0000-000000000002'), 'Bob Lane',
  'Alice cannot rename Bob');
select is((select full_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'Alice H.',
  'Alice can rename herself');

-- Admin
set local role authenticated;
set local request.jwt.claims to '{"sub": "cccccccc-0000-0000-0000-000000000003", "role": "authenticated", "app_metadata": {"role": "admin"}}';
select is((select count(*)::int from public.orders), 3, 'admins read every order');
reset role;

-- Claiming guest orders requires a verified email.
set local role authenticated;
set local request.jwt.claims to '{"sub": "dddddddd-0000-0000-0000-000000000004", "role": "authenticated"}';
select is(public.claim_guest_orders(), 0, 'an unverified account cannot claim guest orders');
reset role;
update auth.users set email_confirmed_at = now() where id = 'dddddddd-0000-0000-0000-000000000004';
set local role authenticated;
set local request.jwt.claims to '{"sub": "dddddddd-0000-0000-0000-000000000004", "role": "authenticated"}';
select is(public.claim_guest_orders(), 1, 'a verified account claims guest orders with its email');
reset role;

select * from finish();
rollback;
