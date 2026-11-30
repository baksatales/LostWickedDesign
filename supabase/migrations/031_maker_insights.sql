-- 031: the maker's Insights page (roadmap M.10).
-- 1. A small, privacy-friendly counter for live products: "viewed" and "added
--    to bag", with where the shopper came from. No account, name or IP is
--    stored: only a random visitor id the browser makes, and each visitor counts
--    once per product, per kind, per day. Written only through baksa_track_product.
-- 2. baksa_maker_insights(_from): the maker's own views, bag adds, sales, repeat
--    customers, sources, weekly series and per-product money (from the cost they
--    entered for each product, after Baksa's real fees).
begin;

create table if not exists public.baksa_product_events (
  id bigint generated always as identity primary key,
  product_id uuid not null references public.products(id) on delete cascade,
  maker_id uuid not null references public.makers(id),
  kind text not null check (kind in ('view', 'bag')),
  source text not null check (source in ('home', 'shop', 'bea', 'maker', 'journal', 'gifting', 'search', 'direct', 'other')),
  visitor text not null check (length(visitor) between 8 and 64),
  day date not null default (now() at time zone 'Asia/Kolkata')::date,
  created_at timestamptz not null default now(),
  unique (product_id, kind, visitor, day)
);
create index if not exists baksa_product_events_maker on public.baksa_product_events(maker_id, day);
alter table public.baksa_product_events enable row level security;
revoke all on public.baksa_product_events from public, anon, authenticated;

create or replace function public.baksa_track_product(_product uuid, _kind text, _source text, _visitor text)
returns void language plpgsql security definer set search_path = public as $$
declare mid uuid;
begin
  if _kind not in ('view', 'bag') or _visitor !~ '^[A-Za-z0-9_-]{8,64}$' then return; end if;
  select p.maker_id into mid from public.products p join public.makers m on m.id = p.maker_id
    where p.id = _product and p.status = 'live' and m.published;
  if mid is null then return; end if;
  -- A maker looking at their own pieces doesn't count.
  if auth.uid() is not null and exists (select 1 from public.makers where id = mid and owner_user_id = auth.uid()) then return; end if;
  insert into public.baksa_product_events(product_id, maker_id, kind, source, visitor)
  values (_product, mid, _kind, case when _source in ('home', 'shop', 'bea', 'maker', 'journal', 'gifting', 'search', 'direct') then _source else 'other' end, _visitor)
  on conflict do nothing;
end $$;
revoke all on function public.baksa_track_product(uuid, text, text, text) from public;
grant execute on function public.baksa_track_product(uuid, text, text, text) to anon, authenticated;

create or replace function public.baksa_maker_insights(_from date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare m public.makers; s public.settings; today date := (now() at time zone 'Asia/Kolkata')::date;
  span integer; prev_from date;
begin
  select * into m from public.makers where owner_user_id = auth.uid();
  if not found then raise exception 'No maker shop is linked to this account' using errcode = '42501'; end if;
  select * into s from public.settings limit 1;
  _from := least(coalesce(_from, today - 30), today);
  span := today - _from + 1; prev_from := _from - span;
  return jsonb_build_object(
    'from', _from, 'to', today, 'gstRegistered', m.gst_registered,
    'trackingSince', (select min(day) from public.baksa_product_events where maker_id = m.id),
    'views', (select count(*) from public.baksa_product_events where maker_id = m.id and kind = 'view' and day >= _from),
    'viewsBefore', (select count(*) from public.baksa_product_events where maker_id = m.id and kind = 'view' and day >= prev_from and day < _from),
    'bagAdds', (select count(*) from public.baksa_product_events where maker_id = m.id and kind = 'bag' and day >= _from),
    'sources', coalesce((select jsonb_object_agg(source, n) from (select source, count(*) n from public.baksa_product_events
      where maker_id = m.id and kind = 'view' and day >= _from group by source) x), '{}'::jsonb),
    -- Paid (not refunded) order lines in the period.
    'sold', (select coalesce(sum(o.qty), 0) from public.orders o join public.checkouts c on c.id = o.checkout_id
      where o.maker_id = m.id and c.payment_status = 'paid' and o.status <> 'refunded' and (o.created_at at time zone 'Asia/Kolkata')::date >= _from),
    'orders', (select count(*) from public.orders o join public.checkouts c on c.id = o.checkout_id
      where o.maker_id = m.id and c.payment_status = 'paid' and o.status <> 'refunded' and (o.created_at at time zone 'Asia/Kolkata')::date >= _from),
    'giftOrders', (select count(*) from public.orders o join public.checkouts c on c.id = o.checkout_id
      where o.maker_id = m.id and c.payment_status = 'paid' and o.status <> 'refunded' and coalesce(c.gift_note, '') <> ''
        and (o.created_at at time zone 'Asia/Kolkata')::date >= _from),
    -- Buyers who have paid this maker on two or more separate purchases (ever), with at least one in the period.
    'repeatCustomers', (select count(*) from (select o.buyer_id from public.orders o join public.checkouts c on c.id = o.checkout_id
      where o.maker_id = m.id and c.payment_status = 'paid' group by o.buyer_id
      having count(distinct o.checkout_id) >= 2 and max((o.created_at at time zone 'Asia/Kolkata')::date) >= _from) r),
    'weeks', coalesce((select jsonb_agg(jsonb_build_object('week', w, 'views',
        (select count(*) from public.baksa_product_events e where e.maker_id = m.id and e.kind = 'view' and e.day >= w and e.day < w + 7),
        'orders', (select count(*) from public.orders o join public.checkouts c on c.id = o.checkout_id where o.maker_id = m.id
          and c.payment_status = 'paid' and o.status <> 'refunded' and (o.created_at at time zone 'Asia/Kolkata')::date >= w
          and (o.created_at at time zone 'Asia/Kolkata')::date < w + 7)) order by w)
      from (select g::date w from generate_series(date_trunc('week', _from)::date, today::timestamp, interval '7 days') g) ww), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'status', p.status, 'pricePaise', p.price_paise,
        'views', (select count(*) from public.baksa_product_events e where e.product_id = p.id and e.kind = 'view' and e.day >= _from),
        'bagAdds', (select count(*) from public.baksa_product_events e where e.product_id = p.id and e.kind = 'bag' and e.day >= _from),
        'sold', (select coalesce(sum(o.qty), 0) from public.orders o join public.checkouts c on c.id = o.checkout_id where o.product_id = p.id
          and c.payment_status = 'paid' and o.status <> 'refunded' and (o.created_at at time zone 'Asia/Kolkata')::date >= _from),
        'costPaise', pc.cost_paise,
        'receivePaise', x.payout,
        'keepPaise', case when pc.cost_paise is null then null else x.payout - pc.cost_paise end) order by p.name)
      from public.products p
      left join public.product_costs pc on pc.product_id = p.id
      cross join lateral public.split_sale(p.price_paise, p.gst_pct, m.gst_registered) x
      where p.maker_id = m.id and p.status in ('live', 'review', 'changes')), '[]'::jsonb),
    'returnWindowDays', s.return_window_days);
end $$;
revoke all on function public.baksa_maker_insights(date) from public, anon;
grant execute on function public.baksa_maker_insights(date) to authenticated;

commit;
