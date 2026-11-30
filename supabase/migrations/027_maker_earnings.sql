-- 027: the maker's Earnings page (roadmap M.8).
-- Every paid order line with its money split (frozen when the payout was
-- planned; worked out the same way until then), and where the money is:
--   progress: paid, not delivered yet
--   window:   delivered, inside the return window
--   due:      return window over, waiting to be sent
--   paid:     sent to the maker
--   refunded: refunded to the buyer, nothing to pay
-- Payouts record when they were released, so makers can see the date.
begin;

alter table public.baksa_transfers add column if not exists released_at timestamptz;
update public.baksa_transfers set released_at = updated_at where status = 'released' and released_at is null;

create or replace function public.baksa_route_released(_transfer uuid)
returns void language sql security definer set search_path = public as $$
  update public.baksa_transfers set status = 'released', released_at = now(), updated_at = now()
  where id = _transfer and status = 'held'
$$;
revoke all on function public.baksa_route_released(uuid) from public, anon, authenticated;

create or replace function public.baksa_maker_earnings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare m public.makers; s public.settings; today date := (now() at time zone 'Asia/Kolkata')::date; acc text;
begin
  select * into m from public.makers where owner_user_id = auth.uid();
  if not found then raise exception 'No maker shop is linked to this account' using errcode = '42501'; end if;
  select * into s from public.settings limit 1;
  select razorpay_account_id into acc from public.baksa_maker_payout_accounts where maker_id = m.id;
  return jsonb_build_object(
    'rates', jsonb_build_object('commissionPct', s.commission_pct, 'commissionGstPct', s.commission_gst_pct, 'tcsPct', s.tcs_pct,
      'paymentFeePct', s.payment_fee_pct, 'returnWindowDays', s.return_window_days),
    'gstRegistered', m.gst_registered,
    'accountReady', acc is not null,
    'orders', coalesce((select jsonb_agg(row order by (row->>'createdAt') desc) from (
      select jsonb_build_object(
        'id', o.id, 'ref', o.order_no, 'createdAt', o.created_at, 'productName', p.name, 'quantity', o.qty,
        'orderStatus', o.status, 'deliveredOn', o.delivered_on,
        'payoutAfter', case when o.delivered_on is not null then o.delivered_on + s.return_window_days + 1 end,
        'releasedAt', t.released_at,
        'stage', case
          when c.payment_status = 'refunded' or o.status = 'refunded' or t.status in ('reversed', 'skipped') then 'refunded'
          when t.status = 'released' or o.settled then 'paid'
          when o.status = 'delivered' and o.delivered_on is not null and o.delivered_on + s.return_window_days < today then 'due'
          when o.status = 'delivered' then 'window'
          else 'progress' end,
        'split', jsonb_build_object('sale', b.gross, 'gst', b.gst, 'commission', b.commission, 'commissionGst', b.commission_gst,
          'tcs', b.tcs, 'paymentFee', b.fee, 'payout', greatest(b.payout, 0))) as row
      from public.orders o
      join public.checkouts c on c.id = o.checkout_id
      join public.products p on p.id = o.product_id
      left join public.baksa_transfers t on t.order_id = o.id
      cross join lateral (
        select (t.breakdown->>'gross')::int gross, (t.breakdown->>'gst')::int gst, (t.breakdown->>'commission')::int commission,
          (t.breakdown->>'commission_gst')::int commission_gst, (t.breakdown->>'tcs')::int tcs, (t.breakdown->>'fee')::int fee,
          (t.breakdown->>'payout')::int payout
        where t.id is not null
        union all
        select x.gross, x.gst, x.commission, x.commission_gst, x.tcs, x.fee, x.payout
        from public.split_sale(o.amount_paise, o.gst_pct, o.maker_gst_registered) x
        where t.id is null) b
      where o.maker_id = m.id and c.payment_status in ('paid', 'refunded')
      order by o.created_at desc limit 1000) q), '[]'::jsonb));
end $$;
revoke all on function public.baksa_maker_earnings() from public, anon;
grant execute on function public.baksa_maker_earnings() to authenticated;

commit;
