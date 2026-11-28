-- 011: Razorpay Route payouts to makers. Apply after 010.
--
-- One transfer per paid order line. The maker's share is split_sale()'s payout
-- (price less commission, GST on commission, TCS and payment fee, all from
-- public.settings). Shipping and the commission stay in the Baksa account.
-- Transfers are created ON HOLD and released only after the line is delivered
-- and the return window has passed. Payout accounts are set only by Baksa
-- admins and are never exposed publicly. Every server function is service_role
-- only; the admin account function checks is_admin() itself.
begin;

-- Kept out of public.makers: makers can edit their own row and maker rows are
-- publicly readable, so a payout account there could be redirected or exposed.
create table public.baksa_maker_payout_accounts (
  maker_id uuid primary key references public.makers(id),
  razorpay_account_id text not null check (razorpay_account_id ~ '^acc_[A-Za-z0-9]{6,40}$'),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.baksa_maker_payout_accounts enable row level security;
revoke all on public.baksa_maker_payout_accounts from public, anon, authenticated;

create table public.baksa_transfers (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id),
  checkout_id uuid not null references public.checkouts(id),
  maker_id uuid not null references public.makers(id),
  provider_payment_id text not null,
  razorpay_account_id text,                  -- null: no linked account yet, pay manually
  amount_paise integer not null check (amount_paise >= 0),
  breakdown jsonb not null,                  -- frozen split_sale() result at time of sale
  status text not null default 'pending'
    check (status in ('pending', 'held', 'released', 'reversed', 'manual', 'skipped')),
  provider_transfer_id text unique check (provider_transfer_id is null or provider_transfer_id ~ '^trf_[A-Za-z0-9]{6,40}$'),
  reversal_id text,
  last_error text,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index baksa_transfers_status on public.baksa_transfers(status);
alter table public.baksa_transfers enable row level security;
revoke all on public.baksa_transfers from public, anon, authenticated;

-- Admin sets or clears a maker's Razorpay linked account (acc_...).
create function public.baksa_set_maker_payout_account(_maker uuid, _account text)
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
  -- Lines still waiting for an account can now be paid through Route.
  update public.baksa_transfers set razorpay_account_id = _account, status = 'pending', updated_at = now()
    where maker_id = _maker and status = 'manual';
  return _maker;
end $$;
revoke all on function public.baksa_set_maker_payout_account(uuid, text) from public, anon;
grant execute on function public.baksa_set_maker_payout_account(uuid, text) to authenticated;

-- Plan one transfer per order line of a PAID checkout (idempotent). Returns the
-- transfers that still need creating at Razorpay.
create function public.baksa_route_plan(_checkout uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.checkouts; o record; s record; acct text;
begin
  select * into c from public.checkouts where id = _checkout;
  if not found or c.payment_status <> 'paid' or c.provider_ref is null then
    raise exception 'Only paid checkouts can be routed' using errcode = '40001';
  end if;
  for o in select * from public.orders where checkout_id = _checkout order by id loop
    if exists (select 1 from public.baksa_transfers where order_id = o.id) then continue; end if;
    select * into s from public.split_sale(o.amount_paise, o.gst_pct, o.maker_gst_registered);
    select razorpay_account_id into acct from public.baksa_maker_payout_accounts where maker_id = o.maker_id;
    insert into public.baksa_transfers(order_id, checkout_id, maker_id, provider_payment_id, razorpay_account_id,
      amount_paise, breakdown, status)
    values (o.id, c.id, o.maker_id, c.provider_ref, acct, greatest(s.payout, 0), to_jsonb(s),
      case when s.payout <= 0 then 'skipped' when acct is null then 'manual' else 'pending' end);
  end loop;
  return public.baksa_route_pending(_checkout);
end $$;

-- Transfers waiting to be created for a checkout (or, with null, for all).
create function public.baksa_route_pending(_checkout uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'orderId', t.order_id, 'orderNo', o.order_no,
    'paymentId', t.provider_payment_id, 'account', t.razorpay_account_id, 'amountPaise', t.amount_paise)
    order by t.created_at), '[]'::jsonb)
  from public.baksa_transfers t join public.orders o on o.id = t.order_id
  join public.checkouts c on c.id = t.checkout_id
  where t.status = 'pending' and c.payment_status = 'paid'
    and (_checkout is null or t.checkout_id = _checkout)
$$;

-- Record the Razorpay transfer (created on hold), or a failed attempt.
create function public.baksa_route_created(_transfer uuid, _provider_transfer text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if _provider_transfer !~ '^trf_[A-Za-z0-9]{6,40}$' then raise exception 'Invalid transfer id' using errcode = '22023'; end if;
  update public.baksa_transfers set provider_transfer_id = _provider_transfer, status = 'held',
    last_error = null, attempts = attempts + 1, updated_at = now()
    where id = _transfer and status = 'pending';
end $$;
create function public.baksa_route_failed(_transfer uuid, _error text)
returns void language sql security definer set search_path = public as $$
  update public.baksa_transfers set last_error = left(_error, 300), attempts = attempts + 1, updated_at = now()
  where id = _transfer and status = 'pending'
$$;

-- Held transfers whose line was delivered and whose return window has closed.
create function public.baksa_route_due(_today date default (now() at time zone 'Asia/Kolkata')::date)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'transferId', t.provider_transfer_id,
    'orderNo', o.order_no, 'amountPaise', t.amount_paise) order by o.delivered_on), '[]'::jsonb)
  from public.baksa_transfers t join public.orders o on o.id = t.order_id
  join public.checkouts c on c.id = t.checkout_id
  cross join (select return_window_days from public.settings limit 1) s
  where t.status = 'held' and o.status = 'delivered' and o.delivered_on is not null
    and o.delivered_on + s.return_window_days < _today and c.payment_status = 'paid'
$$;
create function public.baksa_route_released(_transfer uuid)
returns void language sql security definer set search_path = public as $$
  update public.baksa_transfers set status = 'released', updated_at = now()
  where id = _transfer and status = 'held'
$$;

-- Transfers to pull back before or after a refund of the checkout.
create function public.baksa_route_reversible(_payment text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'transferId', provider_transfer_id, 'amountPaise', amount_paise)), '[]'::jsonb)
  from public.baksa_transfers where provider_payment_id = _payment and status in ('held', 'released')
$$;
create function public.baksa_route_reversed(_transfer uuid, _reversal text)
returns void language sql security definer set search_path = public as $$
  update public.baksa_transfers set status = 'reversed', reversal_id = left(_reversal, 60), updated_at = now()
  where id = _transfer and status in ('held', 'released')
$$;
-- A refund before any transfer was created: nothing should be paid out any more.
create function public.baksa_route_cancel_unsent(_payment text)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update public.baksa_transfers set status = 'skipped', last_error = 'Checkout refunded before payout', updated_at = now()
    where provider_payment_id = _payment and status in ('pending', 'manual');
  get diagnostics n = row_count;
  return n;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.baksa_route_plan(uuid)', 'public.baksa_route_pending(uuid)',
    'public.baksa_route_created(uuid,text)', 'public.baksa_route_failed(uuid,text)',
    'public.baksa_route_due(date)', 'public.baksa_route_released(uuid)',
    'public.baksa_route_reversible(text)', 'public.baksa_route_reversed(uuid,text)',
    'public.baksa_route_cancel_unsent(text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
commit;
