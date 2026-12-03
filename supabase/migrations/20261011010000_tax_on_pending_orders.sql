-- Pending orders store the sales-tax estimate the server computed from src/data/company.ts,
-- so a pending order's total matches what Stripe will charge. The webhook replaces it with
-- Stripe's amount once the payment completes.

drop function public.create_pending_order(uuid, text, jsonb, integer, integer, timestamptz);

create function public.create_pending_order(
  p_user_id uuid,
  p_email text,
  p_items jsonb,
  p_subtotal_cents integer,
  p_shipping_cents integer,
  p_tax_cents integer,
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
  if p_tax_cents < 0 then
    raise exception 'Tax cannot be negative' using errcode = 'check_violation';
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

  insert into public.orders (user_id, email, subtotal_cents, shipping_cents, tax_cents, total_cents, reservation_expires_at)
  values (p_user_id, p_email, p_subtotal_cents, p_shipping_cents, p_tax_cents,
    p_subtotal_cents + p_shipping_cents + p_tax_cents, p_expires_at)
  returning * into v_order;

  insert into public.order_items (order_id, product_slug, name, unit_price_cents, quantity)
  select v_order.id, x ->> 'slug', x ->> 'name', (x ->> 'unit_price_cents')::integer, (x ->> 'quantity')::integer
  from jsonb_array_elements(p_items) x;

  perform public.reserve_stock(v_order.id);
  insert into public.order_events (order_id, type, data)
  values (v_order.id, 'created', jsonb_build_object('items', p_items, 'tax_estimate_cents', p_tax_cents));

  return jsonb_build_object('ok', true, 'order_id', v_order.id, 'number', v_order.number);
end;
$$;

revoke execute on function public.create_pending_order(uuid, text, jsonb, integer, integer, integer, timestamptz)
  from public, anon, authenticated;
