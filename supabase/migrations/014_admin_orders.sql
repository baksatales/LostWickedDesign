-- 014: Admin orders feed. Apply after 013.
-- Like baksa_order_feed() but for the admin Orders screen: every order (paid and
-- unpaid), with maker, delivery city, payment state, payout state and the last
-- events. Admin only. Fulfilment changes still go through baksa_fulfil_order().
begin;

create function public.baksa_admin_order_feed()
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
    'events', coalesce((select jsonb_agg(jsonb_build_object('status', e.status, 'note', e.note, 'at', e.created_at) order by e.created_at desc, e.id desc)
      from (select * from public.order_events e2 where e2.order_id = o.id order by e2.created_at desc, e2.id desc limit 5) e), '[]'::jsonb)
  ) order by o.created_at desc)
  from (select * from public.orders order by created_at desc limit 300) o
  join public.checkouts c on c.id = o.checkout_id
  join public.products p on p.id = o.product_id
  join public.makers m on m.id = o.maker_id
  left join public.addresses a on a.id = c.address_id
  left join public.baksa_sales_reservations r on r.checkout_id = c.id
  left join public.baksa_transfers t on t.order_id = o.id), '[]'::jsonb);
end $$;
revoke all on function public.baksa_admin_order_feed() from public, anon;
grant execute on function public.baksa_admin_order_feed() to authenticated;
commit;
