-- 034: Admin Overview and Products on real data (roadmap A.2, A.7).
-- Read-only, admin-only summaries built from the tables the other screens use.
begin;

create or replace function public.baksa_admin_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare today date := (now() at time zone 'Asia/Kolkata')::date;
  m0 date := date_trunc('month', (now() at time zone 'Asia/Kolkata'))::date; m1 date := (date_trunc('month', (now() at time zone 'Asia/Kolkata')) - interval '1 month')::date;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return jsonb_build_object(
    -- Paid purchases (whole checkouts, including delivery), by the day they were paid.
    'salesMonth', (select coalesce(sum(total_paise), 0) from public.checkouts where payment_status = 'paid' and (coalesce(paid_at, created_at) at time zone 'Asia/Kolkata')::date >= m0),
    'salesLastMonth', (select coalesce(sum(total_paise), 0) from public.checkouts where payment_status = 'paid'
      and (coalesce(paid_at, created_at) at time zone 'Asia/Kolkata')::date >= m1 and (coalesce(paid_at, created_at) at time zone 'Asia/Kolkata')::date < m0),
    'ordersMonth', (select count(*) from public.checkouts where payment_status = 'paid' and (coalesce(paid_at, created_at) at time zone 'Asia/Kolkata')::date >= m0),
    'ordersLastMonth', (select count(*) from public.checkouts where payment_status = 'paid'
      and (coalesce(paid_at, created_at) at time zone 'Asia/Kolkata')::date >= m1 and (coalesce(paid_at, created_at) at time zone 'Asia/Kolkata')::date < m0),
    'visitorsMonth', (select count(distinct visitor) from public.baksa_product_events where day >= m0),
    'trackingSince', (select min(day) from public.baksa_product_events),
    -- Makers' shares not yet sent.
    'dueToMakers', (select coalesce(sum(amount_paise), 0) from public.baksa_transfers where status in ('pending', 'held', 'manual')),
    'dueManual', (select count(distinct maker_id) from public.baksa_transfers where status = 'manual'),
    'attention', jsonb_build_object(
      'listings', (select count(*) from public.products where status = 'review'),
      'oldestListing', (select min(submitted_at) from public.products where status = 'review'),
      'lateOrders', coalesce((select jsonb_agg(jsonb_build_object('ref', o.order_no, 'product', p.name, 'maker', mk.brand) order by o.created_at)
        from public.orders o join public.checkouts c on c.id = o.checkout_id join public.products p on p.id = o.product_id join public.makers mk on mk.id = o.maker_id
        where c.payment_status = 'paid' and o.status in ('new', 'packed') and (o.created_at at time zone 'Asia/Kolkata')::date + p.dispatch_days < today), '[]'::jsonb),
      'problemOrders', (select count(*) from public.orders o join public.checkouts c on c.id = o.checkout_id where c.payment_status = 'paid' and o.status in ('problem', 'delayed')),
      'toDeliver', (select count(*) from public.orders o join public.checkouts c on c.id = o.checkout_id where c.payment_status = 'paid' and o.status = 'dispatched'),
      'applications', (select count(*) from public.vendor_applications where status in ('pending', 'call')),
      'applicationCities', coalesce((select jsonb_agg(distinct city) from public.vendor_applications where status in ('pending', 'call')), '[]'::jsonb),
      'pageReviews', (select count(*) from public.makers where page_submitted_at is not null and page_draft is not null),
      'makerMessages', (select count(*) from public.baksa_threads t where exists (select 1 from public.baksa_thread_messages m where m.thread_id = t.id and not m.from_team and m.created_at > t.team_read_at)),
      'contactMessages', (select count(*) from public.baksa_contact_messages where status = 'new'),
      'briefs', (select count(*) from public.corporate_enquiries where stage = 'new'),
      'opportunityAnswers', (select count(*) from public.opportunities where status = 'yes' and outcome is null),
      'payoutAccounts', (select count(*) from public.baksa_maker_payout_details where wiped_at is null)),
    'weeks', coalesce((select jsonb_agg(jsonb_build_object('week', w, 'sales', (select coalesce(sum(total_paise), 0) from public.checkouts
        where payment_status = 'paid' and (coalesce(paid_at, created_at) at time zone 'Asia/Kolkata')::date >= w and (coalesce(paid_at, created_at) at time zone 'Asia/Kolkata')::date < w + 7)) order by w)
      from (select g::date w from generate_series(date_trunc('week', today - 49)::date, today::timestamp, interval '7 days') g) ww), '[]'::jsonb),
    'bestSellers', coalesce((select jsonb_agg(x order by (x->>'revenue')::bigint desc) from (select jsonb_build_object('product', p.name, 'slug', p.slug, 'maker', mk.brand,
        'revenue', sum(o.amount_paise), 'sold', sum(o.qty)) x
      from public.orders o join public.checkouts c on c.id = o.checkout_id join public.products p on p.id = o.product_id join public.makers mk on mk.id = o.maker_id
      where c.payment_status = 'paid' and o.status <> 'refunded' and (o.created_at at time zone 'Asia/Kolkata')::date >= m0
      group by p.id, p.name, p.slug, mk.brand order by sum(o.amount_paise) desc limit 5) b), '[]'::jsonb),
    'sources', coalesce((select jsonb_object_agg(source, n) from (select source, count(*) n from public.baksa_product_events where kind = 'view' and day >= m0 group by source) s), '{}'::jsonb),
    'activity', coalesce((select jsonb_agg(a order by (a->>'at') desc) from (
        (select jsonb_build_object('kind', 'order', 'text', 'New order ' || o.order_no || ' · ' || p.name, 'by', mk.brand, 'at', o.created_at) a
          from public.orders o join public.checkouts c on c.id = o.checkout_id join public.products p on p.id = o.product_id join public.makers mk on mk.id = o.maker_id
          where c.payment_status = 'paid' order by o.created_at desc limit 6)
        union all (select jsonb_build_object('kind', 'listing', 'text', mk.brand || ' sent ' || p.name || ' for review', 'by', mk.brand, 'at', p.submitted_at)
          from public.products p join public.makers mk on mk.id = p.maker_id where p.submitted_at is not null order by p.submitted_at desc limit 4)
        union all (select jsonb_build_object('kind', 'application', 'text', v.brand || ' applied to sell', 'by', v.brand, 'at', v.created_at)
          from public.vendor_applications v order by v.created_at desc limit 4)
        union all (select jsonb_build_object('kind', 'message', 'text', mk.brand || ' wrote: ' || t.subject, 'by', mk.brand, 'at', m.created_at)
          from public.baksa_thread_messages m join public.baksa_threads t on t.id = m.thread_id join public.makers mk on mk.id = t.maker_id
          where not m.from_team order by m.created_at desc limit 4)
      ) q limit 8), '[]'::jsonb),
    'counts', jsonb_build_object('liveProducts', (select count(*) from public.products where status = 'live'),
      'liveMakers', (select count(*) from public.makers where published)));
end $$;

create or replace function public.baksa_admin_products()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d30 date := (now() at time zone 'Asia/Kolkata')::date - 30;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'slug', p.slug, 'name', p.name, 'status', p.status, 'pricePaise', p.price_paise, 'stock', p.stock, 'madeToOrder', p.made_to_order,
      'dispatchDays', p.dispatch_days, 'feels', to_jsonb(p.feels), 'makerId', mk.id, 'maker', mk.brand, 'makerLive', mk.published,
      'image', (select i.url from public.product_images i where i.product_id = p.id order by i.sort, i.id limit 1),
      'photos', (select count(*) from public.product_images i where i.product_id = p.id),
      'sale', case when a.product_id is null then 'none' when a.snapshot = public.baksa_sales_snapshot(p.id) then 'approved' else 'changed' end,
      'submittedAt', p.submitted_at, 'reviewNote', coalesce(p.review_note, ''),
      'views30', (select count(*) from public.baksa_product_events e where e.product_id = p.id and e.kind = 'view' and e.day >= d30),
      'sold30', (select coalesce(sum(o.qty), 0) from public.orders o join public.checkouts c on c.id = o.checkout_id
        where o.product_id = p.id and c.payment_status = 'paid' and o.status <> 'refunded' and (o.created_at at time zone 'Asia/Kolkata')::date >= d30))
    order by mk.brand, p.name)
    from public.products p join public.makers mk on mk.id = p.maker_id
    left join public.baksa_sales_approvals a on a.product_id = p.id), '[]'::jsonb);
end $$;

revoke all on function public.baksa_admin_overview() from public, anon;
revoke all on function public.baksa_admin_products() from public, anon;
grant execute on function public.baksa_admin_overview() to authenticated;
grant execute on function public.baksa_admin_products() to authenticated;

commit;
