-- Public order tracking (roadmap P.14).
-- A shopper sees one order's progress only when the order number AND the phone
-- number on its delivery address both match. Server-only (service_role): the
-- API rate-limits lookups, so this is never callable straight from a browser.
begin;

create function public.baksa_track_order(_order_no text, _phone text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  ref text := upper(trim(coalesce(_order_no, '')));
  digits text := right(regexp_replace(coalesce(_phone, ''), '\D', '', 'g'), 10);
  found jsonb;
begin
  if ref = '' or length(digits) <> 10 then return null; end if;
  select jsonb_build_object(
    'ref', o.order_no,
    'status', o.status,
    'orderedAt', o.created_at,
    'productName', p.name,
    'quantity', o.qty,
    'maker', m.brand,
    'city', coalesce(nullif(a.city, ''), a.state),
    'carrier', coalesce(o.courier, ''),
    'trackingNumber', coalesce(o.tracking_no, ''),
    'deliveredOn', o.delivered_on,
    -- Progress only: issue notes stay with the team.
    'events', coalesce((select jsonb_agg(jsonb_build_object('status', e.status, 'at', e.created_at) order by e.created_at, e.id)
                        from public.order_events e where e.order_id = o.id), '[]'::jsonb))
    into found
  from public.orders o
  join public.checkouts c on c.id = o.checkout_id
  join public.addresses a on a.id = c.address_id
  join public.products p on p.id = o.product_id
  join public.makers m on m.id = o.maker_id
  where upper(o.order_no) = ref
    and right(regexp_replace(a.phone, '\D', '', 'g'), 10) = digits
    and c.payment_status in ('paid', 'refunded');
  return found;
end $$;

-- The payment result also carries the order numbers, so the confirmation page
-- can show the customer what to track. Same checks and grants as before.
create or replace function public.baksa_payment_status(_checkout uuid, _user uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.checkouts; pay public.baksa_payments;
begin
  select * into c from public.checkouts where id = _checkout;
  if not found or _user is null or c.user_id <> _user then
    raise exception 'Checkout unavailable' using errcode = '42501';
  end if;
  select * into pay from public.baksa_payments where checkout_id = _checkout;
  return jsonb_build_object('checkoutId', c.id, 'paymentStatus', c.payment_status,
    'providerStatus', coalesce(pay.status, 'none'), 'providerOrderId', pay.provider_order_id,
    'totalPaise', c.total_paise,
    'orderRefs', coalesce((select jsonb_agg(o.order_no order by o.created_at, o.order_no)
                           from public.orders o where o.checkout_id = c.id), '[]'::jsonb));
end $$;

revoke all on function public.baksa_track_order(text, text) from public, anon, authenticated;
grant execute on function public.baksa_track_order(text, text) to service_role;

commit;
