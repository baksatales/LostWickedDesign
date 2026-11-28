-- 012: Admin tools for sales and payouts. Apply after 011.
-- Every function checks is_admin() itself and is callable by signed-in users
-- only, so the admin screens work with the operator's own session; nothing
-- here is reachable by buyers, makers or anonymous visitors.
begin;

-- One read for the admin "Sales & payments" screen. No buyer contact details.
create function public.baksa_admin_sales_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare result jsonb;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  select jsonb_build_object(
    'policy', (select jsonb_build_object('reservationsEnabled', reservations_enabled,
        'shippingFeePaise', shipping_fee_paise, 'freeShippingOverPaise', free_shipping_over_paise)
      from public.baksa_sales_policy where id),
    'rates', (select jsonb_build_object('commissionPct', commission_pct, 'commissionGstPct', commission_gst_pct,
        'tcsPct', tcs_pct, 'paymentFeePct', payment_fee_pct, 'returnWindowDays', return_window_days)
      from public.settings limit 1),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'slug', p.slug, 'maker', m.brand, 'pricePaise', p.price_paise, 'stock', p.stock,
        'material', p.material, 'story', p.story,
        'image', (select i.url from public.product_images i where i.product_id = p.id order by i.sort, i.id limit 1),
        'status', p.status, 'makerVerified', p.maker_verified,
        'reviewed', exists(select 1 from public.product_reviews r where r.product_id = p.id and r.decision = 'approved'
          and r.gate1_handmade and r.gate1_material and r.gate2_photos and r.gate2_price and r.gate2_story),
        'photos', (select count(*) from public.product_images i where i.product_id = p.id),
        'makerReady', (m.published and (m.gst_registered or m.state is not null)),
        'sale', case when a.product_id is null then 'none'
                     when a.snapshot = public.baksa_sales_snapshot(p.id) then 'approved' else 'changed' end)
        order by p.name)
      from public.products p join public.makers m on m.id = p.maker_id
      left join public.baksa_sales_approvals a on a.product_id = p.id
      where p.status in ('live', 'review')), '[]'::jsonb),
    'makers', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'brand', m.brand, 'published', m.published,
        'payoutAccount', case when pa.razorpay_account_id is null then null
                              else 'acc_…' || right(pa.razorpay_account_id, 4) end,
        'waitingManual', (select count(*) from public.baksa_transfers t where t.maker_id = m.id and t.status = 'manual'))
        order by m.brand)
      from public.makers m left join public.baksa_maker_payout_accounts pa on pa.maker_id = m.id), '[]'::jsonb),
    'payouts', coalesce((select jsonb_object_agg(status, jsonb_build_object('count', n, 'amountPaise', amount))
      from (select status, count(*) n, sum(amount_paise) amount from public.baksa_transfers group by status) t), '{}'::jsonb),
    'payoutIssues', coalesce((select jsonb_agg(jsonb_build_object('orderNo', o.order_no, 'maker', m.brand,
        'amountPaise', t.amount_paise, 'error', t.last_error, 'attempts', t.attempts) order by t.updated_at desc)
      from public.baksa_transfers t join public.orders o on o.id = t.order_id join public.makers m on m.id = t.maker_id
      where t.status = 'pending' and t.last_error is not null), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(x order by x->>'createdAt' desc) from (
        select jsonb_build_object('reference', upper(left(c.id::text, 8)), 'totalPaise', c.total_paise,
          'status', c.payment_status, 'provider', coalesce(bp.status, 'none'), 'createdAt', c.created_at,
          'refundedPaise', coalesce(bp.refunded_paise, 0)) x
        from public.checkouts c join public.baksa_payments bp on bp.checkout_id = c.id
        order by c.created_at desc limit 25) recent), '[]'::jsonb)
  ) into result;
  return result;
end $$;

-- Shipping, reservations and money rates. Rates must be confirmed with the CA.
create function public.baksa_admin_set_sales_policy(_shipping_fee_paise integer, _free_over_paise integer,
  _reservations boolean, _commission_pct numeric, _commission_gst_pct numeric, _tcs_pct numeric,
  _payment_fee_pct numeric, _return_window_days integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  if _shipping_fee_paise is null or _shipping_fee_paise not between 0 and 100000
     or _free_over_paise is null or _free_over_paise not between 0 and 10000000
     or _commission_pct is null or _commission_pct not between 0 and 60
     or _commission_gst_pct is null or _commission_gst_pct not between 0 and 28
     or _tcs_pct is null or _tcs_pct not between 0 and 5
     or _payment_fee_pct is null or _payment_fee_pct not between 0 and 5
     or _return_window_days is null or _return_window_days not between 0 and 60
     or _reservations is null then
    raise exception 'One of the values is outside the allowed range' using errcode = '22023';
  end if;
  update public.baksa_sales_policy set shipping_fee_paise = _shipping_fee_paise,
    free_shipping_over_paise = _free_over_paise, reservations_enabled = _reservations where id;
  update public.settings set commission_pct = _commission_pct, commission_gst_pct = _commission_gst_pct,
    tcs_pct = _tcs_pct, payment_fee_pct = _payment_fee_pct, return_window_days = _return_window_days, updated_at = now();
end $$;

-- Take a product off sale (the listing itself stays as it is).
create function public.baksa_admin_withdraw_sale(_product uuid)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  delete from public.baksa_sales_approvals where product_id = _product;
  return _product;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.baksa_admin_sales_overview()',
    'public.baksa_admin_set_sales_policy(integer,integer,boolean,numeric,numeric,numeric,numeric,integer)',
    'public.baksa_admin_withdraw_sale(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
commit;
