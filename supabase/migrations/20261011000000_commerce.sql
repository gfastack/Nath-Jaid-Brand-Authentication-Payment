-- NATH & JAID commerce: stock, orders, customers, and the functions that change them.
-- Product facts (names, prices) live in src/data/; this database keys everything by product slug.
-- Every table has Row Level Security. Customers read only their own rows; admins are users whose
-- app_metadata.role is 'admin'. Orders and stock change only through the functions below.

-- ---------------------------------------------------------------------------
-- Types and helpers
-- ---------------------------------------------------------------------------

create type public.order_status as enum (
  'pending_payment', 'paid', 'fulfilled', 'expired', 'cancelled', 'refunded', 'partially_refunded'
);

create type public.stock_reason as enum ('restock', 'sale', 'cancel', 'adjustment');

-- app_metadata can only be changed with the service role, so users cannot make themselves admins.
create function public.is_admin() returns boolean
language sql stable
set search_path = ''
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
$$;

create function public.touch_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 120),
  stripe_customer_id text unique,
  deletion_requested_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.inventory (
  product_slug text primary key check (product_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  on_hand integer not null default 0 check (on_hand >= 0),
  reserved integer not null default 0,
  low_stock_threshold integer not null default 5 check (low_stock_threshold >= 0),
  updated_at timestamptz not null default now(),
  constraint reserved_within_on_hand check (reserved >= 0 and reserved <= on_hand)
);

create sequence public.order_number_seq start 100001;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default ('NJ-' || nextval('public.order_number_seq')),
  -- Guest orders have no user until claimed by a verified account with the same email.
  user_id uuid references auth.users (id) on delete set null,
  email text,
  status public.order_status not null default 'pending_payment',
  subtotal_cents integer not null check (subtotal_cents >= 0),
  shipping_cents integer not null check (shipping_cents >= 0),
  tax_cents integer not null default 0 check (tax_cents >= 0),
  total_cents integer not null check (total_cents >= 0),
  currency text not null default 'usd',
  shipping_address jsonb,
  stripe_checkout_session_id text unique,
  stripe_payment_intent_id text unique,
  reservation_expires_at timestamptz,
  amount_refunded_cents integer not null default 0 check (amount_refunded_cents >= 0),
  -- Set once stock from this order has been returned, so it can never be restocked twice.
  restocked_at timestamptz,
  -- Disputes and late payments that could not be filled; shown on /admin.
  needs_attention boolean not null default false,
  paid_at timestamptz,
  fulfilled_at timestamptz,
  cancelled_at timestamptz,
  carrier text check (char_length(carrier) <= 60),
  tracking_number text check (char_length(tracking_number) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index orders_user_created_idx on public.orders (user_id, created_at desc);
create index orders_status_created_idx on public.orders (status, created_at desc);
create index orders_email_idx on public.orders (lower(email));
create index orders_pending_expiry_idx on public.orders (reservation_expires_at) where status = 'pending_payment';

create table public.order_items (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  product_slug text not null,
  -- Name and price are snapshots taken at purchase.
  name text not null,
  unit_price_cents integer not null check (unit_price_cents >= 0),
  quantity integer not null check (quantity between 1 and 10),
  unique (order_id, product_slug)
);

create table public.inventory_movements (
  id bigint generated always as identity primary key,
  product_slug text not null references public.inventory (product_slug),
  delta integer not null,
  reason public.stock_reason not null,
  order_id uuid references public.orders (id) on delete set null,
  actor_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index inventory_movements_slug_idx on public.inventory_movements (product_slug, created_at desc);

create table public.order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  type text not null,
  data jsonb not null default '{}',
  actor_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index order_events_order_idx on public.order_events (order_id, created_at);

-- Webhook idempotency: an event ID is recorded in the same transaction as its effects.
create table public.stripe_events (
  id text primary key,
  type text not null,
  processed_at timestamptz not null default now()
);

-- Fixed-window counters for rate-limiting /api/checkout (serverless instances share nothing else).
create table public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (key, window_start)
);

create trigger orders_touch before update on public.orders
  for each row execute function public.touch_updated_at();
create trigger inventory_touch before update on public.inventory
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Order status transitions (enforced for every writer, including the service role)
-- ---------------------------------------------------------------------------

create function public.guard_order_status() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = old.status then
    return new;
  end if;
  if not (
    (old.status = 'pending_payment' and new.status in ('paid', 'expired'))
    -- A payment that lands after its reservation was released (see handle_checkout_completed).
    or (old.status = 'expired' and new.status = 'paid')
    or (old.status = 'paid' and new.status in ('fulfilled', 'cancelled', 'refunded', 'partially_refunded'))
    or (old.status = 'partially_refunded' and new.status in ('fulfilled', 'cancelled', 'refunded'))
    or (old.status = 'fulfilled' and new.status in ('refunded', 'partially_refunded'))
  ) then
    raise exception 'Order % cannot move from % to %', old.number, old.status, new.status
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger orders_guard_status before update of status on public.orders
  for each row execute function public.guard_order_status();

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------

create function public.handle_new_user() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120));
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.request_account_deletion() returns void
language sql security definer
set search_path = ''
as $$
  update public.profiles set deletion_requested_at = coalesce(deletion_requested_at, now())
  where id = auth.uid();
$$;

-- Attaches guest orders to the signed-in customer, only when their email is verified.
create function public.claim_guest_orders() returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_email text;
  v_count integer;
begin
  select email into v_email from auth.users
  where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then
    return 0;
  end if;

  with claimed as (
    update public.orders set user_id = auth.uid()
    where user_id is null and email is not null and lower(email) = lower(v_email)
    returning id
  ), logged as (
    insert into public.order_events (order_id, type, actor_id)
    select id, 'claimed', auth.uid() from claimed
  )
  select count(*) into v_count from claimed;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Stock (row locks taken in slug order, so concurrent checkouts queue instead of deadlocking)
-- ---------------------------------------------------------------------------

create function public.lock_order_stock(p_order_id uuid) returns void
language plpgsql
set search_path = ''
as $$
begin
  perform 1 from public.inventory
  where product_slug in (select product_slug from public.order_items where order_id = p_order_id)
  order by product_slug
  for update;
end;
$$;

-- Reserves stock for every item in a pending order; fails if any candle is short.
create function public.reserve_stock(p_order_id uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_item record;
begin
  perform public.lock_order_stock(p_order_id);
  for v_item in
    select oi.product_slug, oi.quantity, coalesce(i.on_hand - i.reserved, 0) as available
    from public.order_items oi
    left join public.inventory i on i.product_slug = oi.product_slug
    where oi.order_id = p_order_id
  loop
    if v_item.available < v_item.quantity then
      raise exception 'Not enough stock for %', v_item.product_slug using errcode = 'check_violation';
    end if;
  end loop;

  update public.inventory i set reserved = i.reserved + oi.quantity
  from public.order_items oi
  where oi.order_id = p_order_id and i.product_slug = oi.product_slug;
end;
$$;

-- Returns a pending order's reservation and closes the order (expiry, or a checkout that failed).
-- Safe to call more than once: only a pending order is released.
create function public.release_stock(p_order_id uuid, p_reason text default 'expired') returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v_status public.order_status;
begin
  select status into v_status from public.orders where id = p_order_id for update;
  if v_status is distinct from 'pending_payment' then
    return false;
  end if;

  perform public.lock_order_stock(p_order_id);
  update public.inventory i set reserved = greatest(i.reserved - oi.quantity, 0)
  from public.order_items oi
  where oi.order_id = p_order_id and i.product_slug = oi.product_slug;

  update public.orders set status = 'expired', reservation_expires_at = null where id = p_order_id;
  insert into public.order_events (order_id, type, data)
  values (p_order_id, 'expired', jsonb_build_object('reason', p_reason));
  return true;
end;
$$;

-- On payment: reserved stock becomes sold.
create function public.commit_stock(p_order_id uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.lock_order_stock(p_order_id);
  update public.inventory i
  set on_hand = i.on_hand - oi.quantity, reserved = greatest(i.reserved - oi.quantity, 0)
  from public.order_items oi
  where oi.order_id = p_order_id and i.product_slug = oi.product_slug;

  insert into public.inventory_movements (product_slug, delta, reason, order_id)
  select oi.product_slug, -oi.quantity, 'sale', p_order_id
  from public.order_items oi
  join public.inventory i on i.product_slug = oi.product_slug
  where oi.order_id = p_order_id;
end;
$$;

-- On cancel or an explicit restock after a refund: sold stock returns to the shelf, once.
create function public.restock_order(p_order_id uuid, p_actor uuid default null) returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null or v_order.paid_at is null or v_order.restocked_at is not null then
    return false;
  end if;

  perform public.lock_order_stock(p_order_id);
  update public.inventory i set on_hand = i.on_hand + oi.quantity
  from public.order_items oi
  where oi.order_id = p_order_id and i.product_slug = oi.product_slug;

  insert into public.inventory_movements (product_slug, delta, reason, order_id, actor_id)
  select oi.product_slug, oi.quantity, 'cancel', p_order_id, p_actor
  from public.order_items oi
  join public.inventory i on i.product_slug = oi.product_slug
  where oi.order_id = p_order_id;

  update public.orders set restocked_at = now() where id = p_order_id;
  insert into public.order_events (order_id, type, actor_id) values (p_order_id, 'restocked', p_actor);
  return true;
end;
$$;

-- Safety net for a missed checkout.session.expired webhook. Stripe sessions can't be paid after
-- they expire; the grace period covers clock skew and payments already in flight.
create function public.release_expired_reservations() returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_count integer := 0;
begin
  for v_id in
    select id from public.orders
    where status = 'pending_payment' and reservation_expires_at < now() - interval '10 minutes'
    for update skip locked
  loop
    if public.release_stock(v_id, 'sweep') then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- Storefront stock states for the products that have stock rows. Never exposes counts.
create function public.stock_levels()
returns table (product_slug text, state text)
language sql stable security definer
set search_path = ''
as $$
  select
    i.product_slug,
    case
      when i.on_hand - i.reserved <= 0 then 'sold_out'
      when i.on_hand - i.reserved <= i.low_stock_threshold then 'low'
      else 'in_stock'
    end
  from public.inventory i
$$;

-- ---------------------------------------------------------------------------
-- Checkout (called by the server with the service role)
-- ---------------------------------------------------------------------------

-- p_items: [{ slug, name, unit_price_cents, quantity }], built on the server from src/data/.
-- Returns { ok: true, order_id, number } or { ok: false, shortages: [{ slug, available }] }.
create function public.create_pending_order(
  p_user_id uuid,
  p_email text,
  p_items jsonb,
  p_subtotal_cents integer,
  p_shipping_cents integer,
  p_expires_at timestamptz
) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_shortages jsonb := '[]';
  v_item record;
  v_sum integer := 0;
  v_order public.orders;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'An order needs at least one item' using errcode = 'check_violation';
  end if;

  perform public.release_expired_reservations();

  perform 1 from public.inventory
  where product_slug in (select x ->> 'slug' from jsonb_array_elements(p_items) x)
  order by product_slug
  for update;

  for v_item in
    select x ->> 'slug' as slug, (x ->> 'quantity')::integer as quantity,
      (x ->> 'unit_price_cents')::integer as unit_price_cents,
      coalesce(i.on_hand - i.reserved, 0) as available
    from jsonb_array_elements(p_items) x
    left join public.inventory i on i.product_slug = x ->> 'slug'
  loop
    v_sum := v_sum + v_item.unit_price_cents * v_item.quantity;
    if v_item.available < v_item.quantity then
      v_shortages := v_shortages || jsonb_build_object('slug', v_item.slug, 'available', greatest(v_item.available, 0));
    end if;
  end loop;

  if jsonb_array_length(v_shortages) > 0 then
    return jsonb_build_object('ok', false, 'shortages', v_shortages);
  end if;
  if v_sum <> p_subtotal_cents then
    raise exception 'Subtotal % does not match the items (%)', p_subtotal_cents, v_sum using errcode = 'check_violation';
  end if;

  insert into public.orders (user_id, email, subtotal_cents, shipping_cents, total_cents, reservation_expires_at)
  values (p_user_id, p_email, p_subtotal_cents, p_shipping_cents, p_subtotal_cents + p_shipping_cents, p_expires_at)
  returning * into v_order;

  insert into public.order_items (order_id, product_slug, name, unit_price_cents, quantity)
  select v_order.id, x ->> 'slug', x ->> 'name', (x ->> 'unit_price_cents')::integer, (x ->> 'quantity')::integer
  from jsonb_array_elements(p_items) x;

  perform public.reserve_stock(v_order.id);
  insert into public.order_events (order_id, type, data)
  values (v_order.id, 'created', jsonb_build_object('items', p_items));

  return jsonb_build_object('ok', true, 'order_id', v_order.id, 'number', v_order.number);
end;
$$;

create function public.attach_checkout_session(p_order_id uuid, p_session_id text) returns void
language sql security definer
set search_path = ''
as $$
  update public.orders set stripe_checkout_session_id = p_session_id
  where id = p_order_id and status = 'pending_payment';
$$;

create function public.check_rate_limit(p_key text, p_limit integer, p_window_seconds integer) returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_count integer;
begin
  insert into public.rate_limits (key, window_start, count) values (p_key, v_window, 1)
  on conflict (key, window_start) do update set count = public.rate_limits.count + 1
  returning count into v_count;

  if random() < 0.02 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;
  return v_count <= p_limit;
end;
$$;

-- ---------------------------------------------------------------------------
-- Stripe webhooks: each handler records the event and applies its effects in one transaction,
-- so a duplicate delivery does nothing and a crash mid-way lets Stripe's retry finish the job.
-- Each returns 'processed', 'duplicate', or 'ignored'.
-- ---------------------------------------------------------------------------

create function public.record_stripe_event(p_event_id text, p_type text) returns boolean
language plpgsql
set search_path = ''
as $$
begin
  insert into public.stripe_events (id, type) values (p_event_id, p_type) on conflict (id) do nothing;
  return found;
end;
$$;

create function public.handle_checkout_completed(
  p_event_id text,
  p_order_id uuid,
  p_session_id text,
  p_payment_intent_id text,
  p_customer_id text,
  p_email text,
  p_subtotal_cents integer,
  p_shipping_cents integer,
  p_tax_cents integer,
  p_total_cents integer,
  p_currency text,
  p_shipping_address jsonb
) returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_item record;
  v_take integer;
  v_short boolean := false;
begin
  if not public.record_stripe_event(p_event_id, 'checkout.session.completed') then
    return 'duplicate';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'Unknown order %', p_order_id;
  end if;
  if v_order.stripe_checkout_session_id is distinct from p_session_id then
    raise exception 'Order % belongs to another checkout session', v_order.number;
  end if;

  if v_order.status = 'pending_payment' then
    perform public.commit_stock(v_order.id);
  elsif v_order.status = 'expired' then
    -- The reservation was already released. Take what is still free and flag any shortfall.
    perform public.lock_order_stock(v_order.id);
    for v_item in
      select oi.product_slug, oi.quantity, greatest(coalesce(i.on_hand - i.reserved, 0), 0) as available
      from public.order_items oi left join public.inventory i on i.product_slug = oi.product_slug
      where oi.order_id = v_order.id
    loop
      v_take := least(v_item.quantity, v_item.available);
      if v_take < v_item.quantity then
        v_short := true;
      end if;
      if v_take > 0 then
        update public.inventory set on_hand = on_hand - v_take where product_slug = v_item.product_slug;
        insert into public.inventory_movements (product_slug, delta, reason, order_id)
        values (v_item.product_slug, -v_take, 'sale', v_order.id);
      end if;
    end loop;
    if v_short then
      insert into public.order_events (order_id, type, data)
      values (v_order.id, 'oversold', '{"note": "Paid after the reservation was released; stock was short."}');
    end if;
  else
    return 'ignored';
  end if;

  update public.orders set
    status = 'paid',
    paid_at = now(),
    email = coalesce(email, p_email),
    stripe_payment_intent_id = p_payment_intent_id,
    subtotal_cents = p_subtotal_cents,
    shipping_cents = p_shipping_cents,
    tax_cents = p_tax_cents,
    total_cents = p_total_cents,
    currency = p_currency,
    shipping_address = p_shipping_address,
    reservation_expires_at = null,
    needs_attention = needs_attention or v_short
  where id = v_order.id;

  if v_order.user_id is not null and p_customer_id is not null then
    update public.profiles set stripe_customer_id = p_customer_id
    where id = v_order.user_id and stripe_customer_id is null;
  end if;

  insert into public.order_events (order_id, type, data)
  values (v_order.id, 'paid', jsonb_build_object('total_cents', p_total_cents, 'payment_intent', p_payment_intent_id));
  return 'processed';
end;
$$;

create function public.handle_checkout_expired(p_event_id text, p_order_id uuid) returns text
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.record_stripe_event(p_event_id, 'checkout.session.expired') then
    return 'duplicate';
  end if;
  return case when public.release_stock(p_order_id, 'checkout_expired') then 'processed' else 'ignored' end;
end;
$$;

create function public.handle_charge_refunded(
  p_event_id text,
  p_payment_intent_id text,
  p_amount_refunded_cents integer,
  p_amount_cents integer
) returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v_order public.orders;
begin
  if not public.record_stripe_event(p_event_id, 'charge.refunded') then
    return 'duplicate';
  end if;

  select * into v_order from public.orders where stripe_payment_intent_id = p_payment_intent_id for update;
  if v_order.id is null then
    return 'ignored';
  end if;

  update public.orders set
    amount_refunded_cents = p_amount_refunded_cents,
    -- A cancelled order stays cancelled; otherwise the status follows the refunded amount.
    status = case
      when status in ('paid', 'fulfilled', 'partially_refunded') then
        (case when p_amount_refunded_cents >= p_amount_cents then 'refunded' else 'partially_refunded' end)::public.order_status
      else status
    end
  where id = v_order.id;

  insert into public.order_events (order_id, type, data)
  values (v_order.id, 'refunded', jsonb_build_object('amount_refunded_cents', p_amount_refunded_cents, 'charge_amount_cents', p_amount_cents));
  return 'processed';
end;
$$;

create function public.handle_dispute_created(p_event_id text, p_payment_intent_id text, p_dispute jsonb) returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
begin
  if not public.record_stripe_event(p_event_id, 'charge.dispute.created') then
    return 'duplicate';
  end if;

  update public.orders set needs_attention = true
  where stripe_payment_intent_id = p_payment_intent_id
  returning id into v_order_id;
  if v_order_id is null then
    return 'ignored';
  end if;

  insert into public.order_events (order_id, type, data) values (v_order_id, 'dispute', p_dispute);
  return 'processed';
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin actions (called with the admin's own session; each checks the role and logs the actor)
-- ---------------------------------------------------------------------------

create function public.assert_admin() returns void
language plpgsql stable
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Admins only' using errcode = 'insufficient_privilege';
  end if;
end;
$$;

create function public.admin_fulfil_order(p_order_id uuid, p_carrier text, p_tracking_number text) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  update public.orders set
    status = 'fulfilled', fulfilled_at = now(),
    carrier = nullif(btrim(p_carrier), ''), tracking_number = nullif(btrim(p_tracking_number), '')
  where id = p_order_id and status in ('paid', 'partially_refunded') and fulfilled_at is null;
  if not found then
    raise exception 'Only a paid, unfulfilled order can be marked fulfilled' using errcode = 'check_violation';
  end if;
  insert into public.order_events (order_id, type, data, actor_id)
  values (p_order_id, 'fulfilled', jsonb_build_object('carrier', p_carrier, 'tracking_number', p_tracking_number), auth.uid());
end;
$$;

-- Runs after the server has issued the full Stripe refund.
create function public.admin_cancel_order(p_order_id uuid, p_refund_id text) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  update public.orders set status = 'cancelled', cancelled_at = now()
  where id = p_order_id and status in ('paid', 'partially_refunded') and fulfilled_at is null;
  if not found then
    raise exception 'Only a paid, unfulfilled order can be cancelled' using errcode = 'check_violation';
  end if;
  insert into public.order_events (order_id, type, data, actor_id)
  values (p_order_id, 'cancelled', jsonb_build_object('refund_id', p_refund_id), auth.uid());
  perform public.restock_order(p_order_id, auth.uid());
end;
$$;

-- Logs a refund issued through Stripe (the status follows the charge.refunded webhook).
create function public.admin_record_refund(p_order_id uuid, p_amount_cents integer, p_refund_id text, p_restock boolean) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  insert into public.order_events (order_id, type, data, actor_id)
  values (p_order_id, 'refund_issued', jsonb_build_object('amount_cents', p_amount_cents, 'refund_id', p_refund_id, 'restock', p_restock), auth.uid());
  if p_restock then
    perform public.restock_order(p_order_id, auth.uid());
  end if;
end;
$$;

create function public.admin_add_note(p_order_id uuid, p_note text) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  if char_length(btrim(coalesce(p_note, ''))) = 0 or char_length(p_note) > 2000 then
    raise exception 'A note needs 1 to 2000 characters' using errcode = 'check_violation';
  end if;
  insert into public.order_events (order_id, type, data, actor_id)
  values (p_order_id, 'note', jsonb_build_object('note', btrim(p_note)), auth.uid());
end;
$$;

create function public.admin_resolve_attention(p_order_id uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  update public.orders set needs_attention = false where id = p_order_id;
  insert into public.order_events (order_id, type, actor_id) values (p_order_id, 'attention_resolved', auth.uid());
end;
$$;

-- Sets on-hand stock and the low-stock threshold; creates the row on first save.
create function public.admin_set_stock(p_slug text, p_on_hand integer, p_low_stock_threshold integer) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_old integer;
  v_reserved integer;
begin
  perform public.assert_admin();
  select on_hand, reserved into v_old, v_reserved from public.inventory where product_slug = p_slug for update;
  if p_on_hand < coalesce(v_reserved, 0) then
    raise exception '% candles are reserved in open checkouts; on-hand stock cannot go below that', v_reserved
      using errcode = 'check_violation';
  end if;

  insert into public.inventory (product_slug, on_hand, low_stock_threshold)
  values (p_slug, p_on_hand, p_low_stock_threshold)
  on conflict (product_slug) do update set on_hand = excluded.on_hand, low_stock_threshold = excluded.low_stock_threshold;

  if p_on_hand <> coalesce(v_old, 0) then
    insert into public.inventory_movements (product_slug, delta, reason, actor_id)
    values (p_slug, p_on_hand - coalesce(v_old, 0), 'adjustment', auth.uid());
  end if;
end;
$$;

create function public.admin_restock(p_slug text, p_quantity integer) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  if p_quantity < 1 then
    raise exception 'Restock at least one candle' using errcode = 'check_violation';
  end if;
  update public.inventory set on_hand = on_hand + p_quantity where product_slug = p_slug;
  if not found then
    raise exception 'Set stock for % before restocking it', p_slug using errcode = 'check_violation';
  end if;
  insert into public.inventory_movements (product_slug, delta, reason, actor_id)
  values (p_slug, p_quantity, 'restock', auth.uid());
end;
$$;

create function public.admin_deletion_requests()
returns table (id uuid, full_name text, email text, requested_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return query
    select p.id, p.full_name, u.email::text, p.deletion_requested_at
    from public.profiles p join auth.users u on u.id = p.id
    where p.deletion_requested_at is not null
    order by p.deletion_requested_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.inventory enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_events enable row level security;
alter table public.stripe_events enable row level security;
alter table public.rate_limits enable row level security;

create policy "Customers read their own profile; admins read all" on public.profiles
  for select to authenticated using (id = (select auth.uid()) or (select public.is_admin()));
create policy "Customers update their own profile" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "Admins read stock" on public.inventory
  for select to authenticated using ((select public.is_admin()));
create policy "Admins read stock movements" on public.inventory_movements
  for select to authenticated using ((select public.is_admin()));

create policy "Customers read their own orders; admins read all" on public.orders
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "Customers read their own order items; admins read all" on public.order_items
  for select to authenticated using (
    exists (
      select 1 from public.orders o
      where o.id = order_id and (o.user_id = (select auth.uid()) or (select public.is_admin()))
    )
  );
create policy "Admins read order events" on public.order_events
  for select to authenticated using ((select public.is_admin()));
-- stripe_events and rate_limits have no policies: only the service role reaches them.

-- Table privileges: reads go through the policies above; writes only through the functions.
revoke all on public.profiles, public.inventory, public.inventory_movements, public.orders,
  public.order_items, public.order_events, public.stripe_events, public.rate_limits
  from anon, authenticated;
grant select on public.profiles, public.inventory, public.inventory_movements, public.orders,
  public.order_items, public.order_events to authenticated;
grant update (full_name) on public.profiles to authenticated;
revoke all on sequence public.order_number_seq from anon, authenticated;

-- Function privileges: Supabase grants EXECUTE to anon and authenticated by default, so revoke
-- everything and grant back only what each role needs.
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.stock_levels() to anon, authenticated;
grant execute on function public.claim_guest_orders() to authenticated;
grant execute on function public.request_account_deletion() to authenticated;
grant execute on function public.admin_fulfil_order(uuid, text, text) to authenticated;
grant execute on function public.admin_cancel_order(uuid, text) to authenticated;
grant execute on function public.admin_record_refund(uuid, integer, text, boolean) to authenticated;
grant execute on function public.admin_add_note(uuid, text) to authenticated;
grant execute on function public.admin_resolve_attention(uuid) to authenticated;
grant execute on function public.admin_set_stock(text, integer, integer) to authenticated;
grant execute on function public.admin_restock(text, integer) to authenticated;
grant execute on function public.admin_deletion_requests() to authenticated;
