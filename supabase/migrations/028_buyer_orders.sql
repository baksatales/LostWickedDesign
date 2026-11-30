-- 028: the buyer's "My orders" (roadmap 2.10).
-- One entry per purchase (checkout) the buyer has PAID for, or that was
-- refunded: what they paid, the gift note, where it's going, and each piece
-- with its maker, progress, courier and tracking number. Only the buyer's own
-- purchases (never a maker's shop orders, never unpaid attempts), and the Baksa
-- team's internal issue notes are left out.
begin;

create or replace function public.baksa_buyer_orders()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id', c.id, 'placedAt', coalesce(c.paid_at, c.created_at), 'paymentStatus', c.payment_status,
    'itemsPaise', c.items_paise, 'shippingPaise', c.shipping_paise, 'totalPaise', c.total_paise,
    'giftNote', coalesce(c.gift_note, ''), 'hidePrices', coalesce(x.hide_prices, false), 'gstBusiness', coalesce(x.business_name, ''),
    'deliveryName', coalesce(r.address_snapshot->>'full_name', a.full_name, ''),
    'deliveryCity', coalesce(nullif(coalesce(r.address_snapshot->>'city', a.city), ''), coalesce(r.address_snapshot->>'state', a.state), ''),
    'deliveryPincode', coalesce(r.address_snapshot->>'pincode', a.pincode, ''),
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
        'ref', o.order_no, 'status', o.status, 'productName', p.name, 'productSlug', p.slug,
        'productImage', (select i.url from public.product_images i where i.product_id = p.id order by i.sort, i.id limit 1),
        'maker', m.brand, 'quantity', o.qty, 'amountPaise', o.amount_paise,
        'dispatchBy', ((o.created_at at time zone 'Asia/Kolkata')::date + p.dispatch_days),
        'carrier', coalesce(o.courier, ''), 'trackingNumber', coalesce(o.tracking_no, ''), 'deliveredOn', o.delivered_on,
        'events', coalesce((select jsonb_agg(jsonb_build_object('status', e.status, 'at', e.created_at) order by e.created_at, e.id)
          from public.order_events e where e.order_id = o.id), '[]'::jsonb)
      ) order by o.created_at, o.id), '[]'::jsonb)
      from public.orders o join public.products p on p.id = o.product_id join public.makers m on m.id = o.maker_id
      where o.checkout_id = c.id and o.buyer_id = auth.uid())
  ) order by coalesce(c.paid_at, c.created_at) desc)
  from (select * from public.checkouts c2
        where c2.user_id = auth.uid() and c2.payment_status in ('paid', 'refunded')
          and exists (select 1 from public.orders o2 where o2.checkout_id = c2.id)
        order by coalesce(c2.paid_at, c2.created_at) desc limit 200) c
  left join public.addresses a on a.id = c.address_id
  left join public.baksa_sales_reservations r on r.checkout_id = c.id
  left join public.baksa_checkout_extras x on x.checkout_id = c.id), '[]'::jsonb);
end $$;
revoke all on function public.baksa_buyer_orders() from public, anon;
grant execute on function public.baksa_buyer_orders() to authenticated;

commit;
