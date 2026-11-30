-- 026: maker Settings (roadmap M.7).
-- * Pickup and delivery: pickup address, pickup days, usual dispatch days.
-- * Holiday mode: dates, the message customers see, and whether orders are still
--   taken (shipped after the break). While paused without orders, checkout refuses
--   that maker's pieces.
-- * Getting paid: a maker submits bank details for their Razorpay linked account.
--   Only admins can read them, and the full account number and PAN are wiped as
--   soon as the admin records the Razorpay account (acc_...); the last 4 digits stay.
begin;

-- Public shop fields: anyone can read a live maker's row ("public makers" policy),
-- so nothing private goes on makers. The pickup address (often a home) has its own table.
alter table public.makers
  add column if not exists pickup_days text,
  add column if not exists default_dispatch_days smallint,
  add column if not exists holiday_from date,
  add column if not exists holiday_until date,
  add column if not exists holiday_message text,
  add column if not exists holiday_orders boolean not null default false;
do $$ begin
  alter table public.makers add constraint makers_pickup_days_length check (pickup_days is null or length(pickup_days) <= 60);
  alter table public.makers add constraint makers_default_dispatch_check check (default_dispatch_days is null or default_dispatch_days between 1 and 60);
  alter table public.makers add constraint makers_holiday_dates_check check (holiday_from is null or holiday_until is null or holiday_until >= holiday_from);
  alter table public.makers add constraint makers_holiday_message_length check (holiday_message is null or length(holiday_message) <= 200);
exception when duplicate_object then null; end $$;

create table if not exists public.baksa_maker_private (
  maker_id uuid primary key references public.makers(id),
  pickup_address text check (pickup_address is null or length(pickup_address) <= 500),
  updated_at timestamptz not null default now()
);
alter table public.baksa_maker_private enable row level security;
revoke all on public.baksa_maker_private from public, anon, authenticated;

-- Paused right now (India time) and not taking orders?
create or replace function public.baksa_maker_paused(_maker uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select m.holiday_from is not null and m.holiday_until is not null and not m.holiday_orders
    and (now() at time zone 'Asia/Kolkata')::date between m.holiday_from and m.holiday_until
    from public.makers m where m.id = _maker), false)
$$;
grant execute on function public.baksa_maker_paused(uuid) to anon, authenticated;

-- Bank details for the payout account. Never readable by makers or the public.
create table if not exists public.baksa_maker_payout_details (
  maker_id uuid primary key references public.makers(id),
  account_holder text not null check (length(account_holder) between 2 and 120),
  account_number text check (account_number is null or account_number ~ '^[0-9]{9,18}$'),
  ifsc text not null check (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  pan text check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  account_last4 text not null check (account_last4 ~ '^[0-9]{4}$'),
  pan_last4 text check (pan_last4 is null or pan_last4 ~ '^[0-9A-Z]{4}$'),
  submitted_by uuid references auth.users(id),
  submitted_at timestamptz not null default now(),
  wiped_at timestamptz
);
alter table public.baksa_maker_payout_details enable row level security;
revoke all on public.baksa_maker_payout_details from public, anon, authenticated;

-- Maker: everything Settings shows, for their own shop only.
create or replace function public.baksa_maker_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare m public.makers; d public.baksa_maker_payout_details; acc text;
begin
  select * into m from public.makers where owner_user_id = auth.uid();
  if not found then raise exception 'No maker shop is linked to this account' using errcode = '42501'; end if;
  select * into d from public.baksa_maker_payout_details where maker_id = m.id;
  select razorpay_account_id into acc from public.baksa_maker_payout_accounts where maker_id = m.id;
  return jsonb_build_object(
    'business', jsonb_build_object('brand', m.brand, 'contactName', coalesce(m.display_name, ''), 'city', coalesce(m.city, ''),
      'state', coalesce(m.state, ''), 'gstRegistered', m.gst_registered, 'gstin', coalesce(m.gstin, ''), 'published', m.published,
      'email', coalesce((select email from auth.users where id = auth.uid()), '')),
    'pickup', jsonb_build_object('address', coalesce((select pickup_address from public.baksa_maker_private where maker_id = m.id), ''), 'days', coalesce(m.pickup_days, ''), 'dispatchDays', m.default_dispatch_days),
    'holiday', jsonb_build_object('from', m.holiday_from, 'until', m.holiday_until, 'message', coalesce(m.holiday_message, ''),
      'takeOrders', m.holiday_orders, 'pausedNow', public.baksa_maker_paused(m.id)),
    'payout', jsonb_build_object('accountReady', acc is not null,
      'details', case when d.maker_id is null then null else jsonb_build_object('holder', d.account_holder, 'last4', d.account_last4,
        'ifsc', d.ifsc, 'panLast4', coalesce(d.pan_last4, ''), 'submittedAt', d.submitted_at) end));
end $$;
revoke all on function public.baksa_maker_settings() from public, anon;
grant execute on function public.baksa_maker_settings() to authenticated;

-- Maker: pickup and holiday settings.
create or replace function public.baksa_maker_save_settings(_pickup_address text, _pickup_days text, _dispatch_days integer,
  _holiday_from date, _holiday_until date, _holiday_message text, _holiday_orders boolean)
returns text language plpgsql security definer set search_path = public as $$
declare mid uuid; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select id into mid from public.makers where owner_user_id = auth.uid() for update;
  if mid is null then raise exception 'No maker shop is linked to this account' using errcode = '42501'; end if;
  if (_holiday_from is null) <> (_holiday_until is null) then raise exception 'Choose both the first and last day of your break'; end if;
  if _holiday_until is not null and _holiday_until < _holiday_from then raise exception 'Your break must end on or after it starts'; end if;
  if _holiday_until is not null and _holiday_until < today then raise exception 'Those dates are in the past'; end if;
  if _holiday_until is not null and _holiday_until > today + 365 then raise exception 'A break can be planned up to a year ahead'; end if;
  if _dispatch_days is not null and (_dispatch_days < 1 or _dispatch_days > 60) then raise exception 'Dispatch time must be between 1 and 60 days'; end if;
  insert into public.baksa_maker_private(maker_id, pickup_address) values (mid, nullif(left(trim(coalesce(_pickup_address, '')), 500), ''))
    on conflict (maker_id) do update set pickup_address = excluded.pickup_address, updated_at = now();
  update public.makers set
    pickup_days = nullif(left(trim(coalesce(_pickup_days, '')), 60), ''),
    default_dispatch_days = _dispatch_days, holiday_from = _holiday_from, holiday_until = _holiday_until,
    holiday_message = nullif(left(trim(coalesce(_holiday_message, '')), 200), ''), holiday_orders = coalesce(_holiday_orders, false)
  where id = mid;
  return 'saved';
end $$;
revoke all on function public.baksa_maker_save_settings(text, text, integer, date, date, text, boolean) from public, anon;
grant execute on function public.baksa_maker_save_settings(text, text, integer, date, date, text, boolean) to authenticated;

-- Maker: submit (or replace) bank details for payouts.
create or replace function public.baksa_maker_submit_payout(_holder text, _account text, _ifsc text, _pan text)
returns text language plpgsql security definer set search_path = public as $$
declare mid uuid; acct text := regexp_replace(coalesce(_account, ''), '\s', '', 'g');
  code text := upper(trim(coalesce(_ifsc, ''))); p text := nullif(upper(trim(coalesce(_pan, ''))), '');
begin
  select id into mid from public.makers where owner_user_id = auth.uid();
  if mid is null then raise exception 'No maker shop is linked to this account' using errcode = '42501'; end if;
  if length(trim(coalesce(_holder, ''))) < 2 then raise exception 'Enter the name exactly as it appears on the bank account'; end if;
  if acct !~ '^[0-9]{9,18}$' then raise exception 'Enter the bank account number (9 to 18 digits)'; end if;
  if code !~ '^[A-Z]{4}0[A-Z0-9]{6}$' then raise exception 'Enter the 11-character IFSC, like HDFC0001234'; end if;
  if p is not null and p !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then raise exception 'Enter the 10-character PAN, like ABCDE1234F'; end if;
  insert into public.baksa_maker_payout_details(maker_id, account_holder, account_number, ifsc, pan, account_last4, pan_last4, submitted_by, submitted_at, wiped_at)
    values (mid, left(trim(_holder), 120), acct, code, p, right(acct, 4), right(p, 4), auth.uid(), now(), null)
  on conflict (maker_id) do update set account_holder = excluded.account_holder, account_number = excluded.account_number, ifsc = excluded.ifsc,
    pan = excluded.pan, account_last4 = excluded.account_last4, pan_last4 = excluded.pan_last4, submitted_by = excluded.submitted_by,
    submitted_at = now(), wiped_at = null;
  return 'submitted';
end $$;
revoke all on function public.baksa_maker_submit_payout(text, text, text, text) from public, anon;
grant execute on function public.baksa_maker_submit_payout(text, text, text, text) to authenticated;

-- Admin: bank details waiting to be set up (full numbers only until wiped).
create or replace function public.baksa_admin_payout_details()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('makerId', d.maker_id, 'brand', m.brand, 'holder', d.account_holder,
      'accountNumber', d.account_number, 'ifsc', d.ifsc, 'pan', d.pan, 'last4', d.account_last4, 'panLast4', d.pan_last4,
      'submittedAt', d.submitted_at, 'wipedAt', d.wiped_at,
      'email', (select email from auth.users u where u.id = m.owner_user_id)) order by d.submitted_at desc)
    from public.baksa_maker_payout_details d join public.makers m on m.id = d.maker_id), '[]'::jsonb);
end $$;
revoke all on function public.baksa_admin_payout_details() from public, anon;
grant execute on function public.baksa_admin_payout_details() to authenticated;

-- Admin records the Razorpay account: as before (011), and the full bank numbers are then wiped.
create or replace function public.baksa_set_maker_payout_account(_maker uuid, _account text)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  if not exists (select 1 from public.makers where id = _maker) then raise exception 'Maker not found' using errcode = 'P0002'; end if;
  if nullif(trim(coalesce(_account, '')), '') is null then
    delete from public.baksa_maker_payout_accounts where maker_id = _maker;
    return _maker;
  end if;
  if _account !~ '^acc_[A-Za-z0-9]{6,40}$' then raise exception 'Use the Razorpay linked account id (acc_...)' using errcode = '22023'; end if;
  insert into public.baksa_maker_payout_accounts(maker_id, razorpay_account_id, updated_by)
    values (_maker, _account, auth.uid())
    on conflict (maker_id) do update set razorpay_account_id = excluded.razorpay_account_id,
      updated_by = excluded.updated_by, updated_at = now();
  update public.baksa_transfers set razorpay_account_id = _account, status = 'pending', updated_at = now()
    where maker_id = _maker and status = 'manual';
  -- The Razorpay account now holds the bank details: keep only the last 4 digits here.
  update public.baksa_maker_payout_details set account_number = null, pan = null, wiped_at = now()
    where maker_id = _maker and wiped_at is null;
  return _maker;
end $$;
revoke all on function public.baksa_set_maker_payout_account(uuid, text) from public, anon;
grant execute on function public.baksa_set_maker_payout_account(uuid, text) to authenticated;

commit;
