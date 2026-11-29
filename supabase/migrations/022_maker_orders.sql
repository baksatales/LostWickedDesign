-- 022: the maker's Orders page (roadmap 2.9).
-- A maker sees only their own PAID (or refunded) orders: what to pack, the
-- gift note, whether prices are hidden on the packing slip, where to send it,
-- the dispatch-by date and the order's recent history. Unpaid checkouts are
-- never shown. Status changes keep going through baksa_fulfil_order (fixed
-- steps, audit events; only the Baksa team can mark an order delivered).
begin;

create or replace function public.baksa_maker_order_feed()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id', o.id, 'ref', o.order_no, 'status', o.status, 'createdAt', o.created_at,
    'paymentStatus', c.payment_status,
    'maker', m.brand, 'makerId', m.id,
    'productName', p.name, 'productSlug', p.slug,
    'productImage', (select i.url from public.product_images i where i.product_id = p.id order by i.sort, i.id limit 1),
    'quantity', o.qty, 'unitPricePaise', o.unit_price_paise, 'linePaise', o.amount_paise,
    'dispatchBy', ((o.created_at at time zone 'Asia/Kolkata')::date + p.dispatch_days),
    'giftNote', coalesce(c.gift_note, ''),
    'hidePrices', coalesce(x.hide_prices, false), 'gstBusiness', coalesce(x.business_name, ''), 'gstin', coalesce(x.gstin, ''),
    'deliveryName', coalesce(r.address_snapshot->>'full_name', a.full_name, ''),
    'deliveryPhone', coalesce(r.address_snapshot->>'phone', a.phone, ''),
    'deliveryCity', coalesce(r.address_snapshot->>'city', a.city, ''),
    'deliveryState', coalesce(r.address_snapshot->>'state', a.state, ''),
    'deliveryPincode', coalesce(r.address_snapshot->>'pincode', a.pincode, ''),
    'deliveryAddress', concat_ws(', ', coalesce(r.address_snapshot->>'house', a.house), coalesce(r.address_snapshot->>'road', a.road),
      nullif(coalesce(r.address_snapshot->>'city', a.city), ''), coalesce(r.address_snapshot->>'state', a.state),
      coalesce(r.address_snapshot->>'pincode', a.pincode)),
    'carrier', coalesce(o.courier, ''), 'trackingNumber', coalesce(o.tracking_no, ''),
    'issueNote', coalesce(o.issue_note, ''), 'deliveredOn', o.delivered_on,
    'events', coalesce((select jsonb_agg(jsonb_build_object('status', e.status, 'note', e.note, 'at', e.created_at) order by e.created_at desc, e.id desc)
      from (select * from public.order_events e2 where e2.order_id = o.id order by e2.created_at desc, e2.id desc limit 5) e), '[]'::jsonb)
  ) order by o.created_at desc)
  from (select o2.* from public.orders o2
          join public.checkouts c2 on c2.id = o2.checkout_id
        where public.owns_maker(o2.maker_id) and c2.payment_status in ('paid', 'refunded')
        order by o2.created_at desc limit 300) o
  join public.checkouts c on c.id = o.checkout_id
  join public.products p on p.id = o.product_id
  join public.makers m on m.id = o.maker_id
  left join public.addresses a on a.id = c.address_id
  left join public.baksa_sales_reservations r on r.checkout_id = c.id
  left join public.baksa_checkout_extras x on x.checkout_id = c.id), '[]'::jsonb);
end $$;
revoke all on function public.baksa_maker_order_feed() from public, anon;
grant execute on function public.baksa_maker_order_feed() to authenticated;

commit;
