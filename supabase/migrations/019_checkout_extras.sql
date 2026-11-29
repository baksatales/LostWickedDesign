-- New checkout design (roadmap 2.11): two choices the shopper makes at checkout.
--  * "This is a gift: hide prices on the packing slip"
--  * "I need a GST invoice for my business": business name + GSTIN
-- Kept in their own table (one row per checkout), saved by the buyer before paying,
-- and shown to the operator in the Orders feed.
begin;

create table public.baksa_checkout_extras (
  checkout_id uuid primary key references public.checkouts(id) on delete cascade,
  hide_prices boolean not null default false,
  business_name text check (business_name is null or length(btrim(business_name)) between 2 and 120),
  gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  updated_at timestamptz not null default now(),
  check ((business_name is null) = (gstin is null))
);
alter table public.baksa_checkout_extras enable row level security;
revoke all on public.baksa_checkout_extras from public, anon, authenticated;

-- The buyer, for their own unpaid checkout only.
create function public.baksa_checkout_set_extras(_checkout uuid, _hide_prices boolean, _business text, _gstin text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare c public.checkouts;
begin
  select * into c from public.checkouts where id = _checkout;
  if not found or auth.uid() is null or c.user_id <> auth.uid() then
    raise exception 'Checkout unavailable' using errcode = '42501';
  end if;
  if c.payment_status <> 'pending' then raise exception 'This checkout is already settled' using errcode = '40001'; end if;
  insert into public.baksa_checkout_extras (checkout_id, hide_prices, business_name, gstin)
  values (_checkout, coalesce(_hide_prices, false), nullif(btrim(coalesce(_business, '')), ''), nullif(upper(btrim(coalesce(_gstin, ''))), ''))
  on conflict (checkout_id) do update
    set hide_prices = excluded.hide_prices, business_name = excluded.business_name, gstin = excluded.gstin, updated_at = now();
end $$;
revoke all on function public.baksa_checkout_set_extras(uuid, boolean, text, text) from public, anon;
grant execute on function public.baksa_checkout_set_extras(uuid, boolean, text, text) to authenticated;

-- Orders feed (014) plus the two choices.
create or replace function public.baksa_admin_order_feed()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id', o.id, 'ref', o.order_no, 'status', o.status, 'createdAt', o.created_at,
    'paymentStatus', c.payment_status, 'checkoutRef', upper(left(c.id::text, 8)),
    'productName', p.name, 'productSlug', p.slug, 'quantity', o.qty, 'totalPaise', o.amount_paise,
    'maker', m.brand, 'makerId', m.id,
    'deliveryName', coalesce(r.address_snapshot->>'full_name', a.full_name, ''),
    'deliveryCity', coalesce(r.address_snapshot->>'city', a.city, r.address_snapshot->>'state', a.state, ''),
    'deliveryAddress', concat_ws(', ', coalesce(r.address_snapshot->>'house', a.house), coalesce(r.address_snapshot->>'road', a.road),
      coalesce(r.address_snapshot->>'city', a.city), coalesce(r.address_snapshot->>'state', a.state), coalesce(r.address_snapshot->>'pincode', a.pincode)),
    'deliveryPhone', coalesce(r.address_snapshot->>'phone', a.phone, ''),
    'giftNote', coalesce(c.gift_note, ''), 'trackingNumber', coalesce(o.tracking_no, ''), 'carrier', coalesce(o.courier, ''),
    'issueNote', coalesce(o.issue_note, ''), 'deliveredOn', o.delivered_on,
    'payout', coalesce(t.status, 'none'), 'payoutPaise', t.amount_paise,
    'hidePrices', coalesce(x.hide_prices, false), 'gstBusiness', coalesce(x.business_name, ''), 'gstin', coalesce(x.gstin, ''),
    'events', coalesce((select jsonb_agg(jsonb_build_object('status', e.status, 'note', e.note, 'at', e.created_at) order by e.created_at desc, e.id desc)
      from (select * from public.order_events e2 where e2.order_id = o.id order by e2.created_at desc, e2.id desc limit 5) e), '[]'::jsonb)
  ) order by o.created_at desc)
  from (select * from public.orders order by created_at desc limit 300) o
  join public.checkouts c on c.id = o.checkout_id
  join public.products p on p.id = o.product_id
  join public.makers m on m.id = o.maker_id
  left join public.addresses a on a.id = c.address_id
  left join public.baksa_sales_reservations r on r.checkout_id = c.id
  left join public.baksa_transfers t on t.order_id = o.id
  left join public.baksa_checkout_extras x on x.checkout_id = c.id), '[]'::jsonb);
end $$;

commit;
