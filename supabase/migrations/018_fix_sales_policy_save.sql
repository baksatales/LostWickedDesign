-- Fix: saving "Shipping and rates" in admin failed on Supabase.
-- Supabase refuses an UPDATE without a WHERE clause when it comes through the
-- website (safe-update protection), and the settings update in script 012 had
-- none. Same function, same checks and permissions; both updates now name their row.
begin;

create or replace function public.baksa_admin_set_sales_policy(_shipping_fee_paise integer, _free_over_paise integer,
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
    tcs_pct = _tcs_pct, payment_fee_pct = _payment_fee_pct, return_window_days = _return_window_days, updated_at = now()
    where id;
end $$;

commit;
