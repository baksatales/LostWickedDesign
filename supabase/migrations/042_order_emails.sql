-- 042: Order emails (bug #6), sent through Zoho CPaaS from hello@baksatales.com.
-- * baksa_email_claim / baksa_email_release: each email is sent once, however
--   often a payment or step is confirmed (webhook + browser, retries).
-- * baksa_order_email_data: what an order's emails need (buyer, delivery
--   address, pieces, each maker's sign-in email). Server only (service role);
--   nobody else can call these.
begin;

create table if not exists public.baksa_email_log (
  key text primary key,
  sent_at timestamptz not null default now()
);
alter table public.baksa_email_log enable row level security;
revoke all on public.baksa_email_log from public, anon, authenticated;

-- True the first time a key is claimed, false after that.
create or replace function public.baksa_email_claim(_key text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into public.baksa_email_log(key) values (_key) on conflict (key) do nothing;
  return found;
end $$;

-- A send that failed gives its key back, so a retry can send it.
create or replace function public.baksa_email_release(_key text)
returns void language sql security definer set search_path = public as $$
  delete from public.baksa_email_log where key = _key;
$$;

-- Everything the emails for one purchase need. By checkout id, or by Razorpay payment id (refunds).
create or replace function public.baksa_order_email_data(_checkout uuid, _payment text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  with c as (
    select * from public.checkouts
    where (_checkout is not null and id = _checkout) or (_checkout is null and _payment is not null and provider_ref = _payment)
    limit 1
  )
  select jsonb_build_object(
    'checkoutId', c.id, 'paymentStatus', c.payment_status, 'placedAt', coalesce(c.paid_at, c.created_at),
    'itemsPaise', c.items_paise, 'shippingPaise', c.shipping_paise, 'totalPaise', c.total_paise,
    'giftNote', coalesce(c.gift_note, ''), 'hidePrices', coalesce(x.hide_prices, false),
    'buyerEmail', coalesce(u.email, ''), 'buyerName', coalesce(nullif(p.full_name, ''), r.address_snapshot->>'full_name', a.full_name, ''),
    'delivery', jsonb_build_object(
      'name', coalesce(r.address_snapshot->>'full_name', a.full_name, ''), 'phone', coalesce(r.address_snapshot->>'phone', a.phone, ''),
      'house', coalesce(r.address_snapshot->>'house', a.house, ''), 'road', coalesce(r.address_snapshot->>'road', a.road, ''),
      'city', coalesce(r.address_snapshot->>'city', a.city, ''), 'state', coalesce(r.address_snapshot->>'state', a.state, ''),
      'pincode', coalesce(r.address_snapshot->>'pincode', a.pincode, '')),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'orderId', o.id, 'ref', o.order_no, 'productName', pr.name, 'quantity', o.qty, 'amountPaise', o.amount_paise,
        'makerId', o.maker_id, 'brand', m.brand, 'bundleName', coalesce(b.name, ''),
        'dispatchBy', ((o.created_at at time zone 'Asia/Kolkata')::date + pr.dispatch_days)) order by m.brand, pr.name)
      from public.orders o join public.products pr on pr.id = o.product_id join public.makers m on m.id = o.maker_id
      left join public.baksa_bundles b on b.id = o.bundle_id
      where o.checkout_id = c.id), '[]'::jsonb),
    'makers', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'brand', m.brand,
        'email', coalesce((select email from auth.users where id = m.owner_user_id), '')) order by m.brand)
      from public.makers m where m.id in (select maker_id from public.orders where checkout_id = c.id)), '[]'::jsonb)
  )
  from c
  left join auth.users u on u.id = c.user_id
  left join public.profiles p on p.id = c.user_id
  left join public.addresses a on a.id = c.address_id
  left join public.baksa_sales_reservations r on r.checkout_id = c.id
  left join public.baksa_checkout_extras x on x.checkout_id = c.id;
$$;

-- One piece's step (dispatched, delivered, delayed): what the buyer's email needs.
create or replace function public.baksa_order_email_item(_order uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('orderId', o.id, 'ref', o.order_no, 'status', o.status, 'checkoutId', o.checkout_id,
    'productName', pr.name, 'quantity', o.qty, 'brand', m.brand, 'carrier', coalesce(o.courier, ''), 'trackingNumber', coalesce(o.tracking_no, ''),
    'deliveredOn', o.delivered_on, 'note', coalesce((select e.note from public.order_events e where e.order_id = o.id order by e.created_at desc, e.id desc limit 1), ''),
    'buyerEmail', coalesce(u.email, ''), 'buyerName', coalesce(nullif(p.full_name, ''), split_part(coalesce(u.email, ''), '@', 1)),
    'paid', c.payment_status = 'paid')
  from public.orders o join public.products pr on pr.id = o.product_id join public.makers m on m.id = o.maker_id
  join public.checkouts c on c.id = o.checkout_id
  left join auth.users u on u.id = o.buyer_id left join public.profiles p on p.id = o.buyer_id
  where o.id = _order;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.baksa_email_claim(text)', 'public.baksa_email_release(text)',
    'public.baksa_order_email_data(uuid,text)', 'public.baksa_order_email_item(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
