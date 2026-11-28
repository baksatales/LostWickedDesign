-- 010: Razorpay payments for reserved checkouts (migration 008).
--
-- Apply after 005-009, on the authorized DEVELOPMENT (staging) project first.
-- Every function here is callable ONLY by service_role. The API server verifies
-- Razorpay signatures (checkout callback HMAC and webhook HMAC) before calling
-- them, so a browser can never mark a checkout paid or trigger a refund record.
--
-- Rules enforced here (see the note at the end of 008):
--   * a Razorpay order is bound to exactly one pending, reserved checkout of its
--     buyer, for exactly the checkout total, in INR;
--   * confirmation must match the bound order, amount and currency;
--   * repeated notifications are harmless; a second, different payment for an
--     already settled order is reported so the server refunds it;
--   * a payment that arrives after its reservation was released re-takes the
--     same stock if it is still there, otherwise it is marked refund_required;
--   * paid stock is never restocked automatically (refunds do not restock).
-- Route transfers to makers are added in a later migration.
begin;

create table public.baksa_payments (
  checkout_id uuid primary key references public.checkouts(id),
  provider text not null default 'razorpay' check (provider = 'razorpay'),
  provider_order_id text not null unique check (provider_order_id ~ '^order_[A-Za-z0-9]{6,40}$'),
  amount_paise integer not null check (amount_paise > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  status text not null default 'created'
    check (status in ('created', 'paid', 'refund_required', 'refunded')),
  provider_payment_id text unique
    check (provider_payment_id is null or provider_payment_id ~ '^pay_[A-Za-z0-9]{6,40}$'),
  refunded_paise integer not null default 0 check (refunded_paise >= 0),
  refund_ids text[] not null default '{}',
  note text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  updated_at timestamptz not null default now(),
  check (refunded_paise <= amount_paise)
);
alter table public.baksa_payments enable row level security;
revoke all on public.baksa_payments from public, anon, authenticated;

-- Webhook delivery log. Razorpay retries and may deliver an event more than
-- once; the event id makes processing idempotent and gives an audit trail.
create table public.baksa_payment_events (
  event_id text primary key check (length(event_id) between 1 and 100),
  event_type text not null check (length(event_type) between 1 and 60),
  provider_order_id text,
  provider_payment_id text,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  outcome text
);
alter table public.baksa_payment_events enable row level security;
revoke all on public.baksa_payment_events from public, anon, authenticated;

-- Server-side view of a buyer's own checkout before creating or reusing a
-- Razorpay order. Raises if the checkout is not the buyer's or not payable.
create function public.baksa_payment_prepare(_checkout uuid, _user uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.checkouts; r public.baksa_sales_reservations; pay public.baksa_payments;
begin
  select * into c from public.checkouts where id = _checkout;
  if not found or _user is null or c.user_id <> _user then
    raise exception 'Checkout unavailable' using errcode = '42501';
  end if;
  select * into r from public.baksa_sales_reservations where checkout_id = _checkout;
  if not found then raise exception 'Checkout has no reservation' using errcode = '42501'; end if;
  select * into pay from public.baksa_payments where checkout_id = _checkout;
  if c.payment_status <> 'pending' or r.inventory_state <> 'reserved' or r.expires_at <= now() then
    raise exception 'This checkout has expired or is already settled' using errcode = '40001';
  end if;
  return jsonb_build_object('checkoutId', c.id, 'totalPaise', c.total_paise, 'currency', 'INR',
    'expiresAt', r.expires_at, 'providerOrderId', pay.provider_order_id);
end $$;

-- Bind a newly created Razorpay order to the checkout. Idempotent for the same
-- order; refuses a different order once one is bound.
create function public.baksa_payment_bind(_checkout uuid, _user uuid, _provider_order text, _amount integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.checkouts; r public.baksa_sales_reservations; pay public.baksa_payments;
begin
  select * into c from public.checkouts where id = _checkout for update;
  if not found or _user is null or c.user_id <> _user then
    raise exception 'Checkout unavailable' using errcode = '42501';
  end if;
  select * into r from public.baksa_sales_reservations where checkout_id = _checkout for update;
  if not found or c.payment_status <> 'pending' or r.inventory_state <> 'reserved' or r.expires_at <= now() then
    raise exception 'This checkout has expired or is already settled' using errcode = '40001';
  end if;
  if _amount is distinct from c.total_paise then
    raise exception 'Payment amount does not match the checkout total' using errcode = '22023';
  end if;
  select * into pay from public.baksa_payments where checkout_id = _checkout for update;
  if found then
    if pay.provider_order_id = _provider_order then
      return jsonb_build_object('checkoutId', c.id, 'providerOrderId', pay.provider_order_id, 'bound', false);
    end if;
    raise exception 'A payment order is already bound to this checkout' using errcode = '40001';
  end if;
  insert into public.baksa_payments(checkout_id, provider_order_id, amount_paise)
    values (c.id, _provider_order, c.total_paise);
  return jsonb_build_object('checkoutId', c.id, 'providerOrderId', _provider_order, 'bound', true);
end $$;

-- Confirm a captured Razorpay payment. Called only after the server has
-- verified a Razorpay signature and the payment's captured status.
create function public.baksa_payment_confirm(_provider_order text, _provider_payment text,
  _amount integer, _currency text, _method text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare pay public.baksa_payments; c public.checkouts; r public.baksa_sales_reservations; l record;
begin
  if _currency is distinct from 'INR' then
    raise exception 'Currency mismatch' using errcode = '22023';
  end if;
  if _provider_payment is null or _provider_payment !~ '^pay_[A-Za-z0-9]{6,40}$' then
    raise exception 'Invalid payment reference' using errcode = '22023';
  end if;
  -- Same lock as reservations and releases, so stock decisions are serialized.
  perform pg_advisory_xact_lock(824631);
  select * into pay from public.baksa_payments where provider_order_id = _provider_order for update;
  if not found then raise exception 'Unknown payment order' using errcode = 'P0002'; end if;
  if _amount is distinct from pay.amount_paise then
    raise exception 'Payment amount does not match the bound order' using errcode = '22023';
  end if;
  if pay.status <> 'created' then
    if pay.provider_payment_id = _provider_payment then
      return jsonb_build_object('state', 'already_' || pay.status, 'checkoutId', pay.checkout_id);
    end if;
    -- A different payment for an order that is already settled: refund it.
    return jsonb_build_object('state', 'duplicate_payment', 'checkoutId', pay.checkout_id);
  end if;

  select * into c from public.checkouts where id = pay.checkout_id for update;
  select * into r from public.baksa_sales_reservations where checkout_id = pay.checkout_id for update;
  if not found then raise exception 'Checkout has no reservation' using errcode = 'P0002'; end if;

  if r.inventory_state = 'released' then
    -- Paid after the 15-minute hold lapsed. Re-take the same stock if possible.
    perform p.id from public.products p where p.id in (
      select product_id from public.orders where checkout_id = c.id) order by p.id for update;
    if exists (select 1 from public.orders o join public.products p on p.id = o.product_id
               where o.checkout_id = c.id and p.stock < o.qty) then
      update public.baksa_payments set status = 'refund_required', provider_payment_id = _provider_payment,
        note = 'Stock was released before the payment arrived', updated_at = now()
        where checkout_id = pay.checkout_id;
      return jsonb_build_object('state', 'refund_required', 'checkoutId', pay.checkout_id);
    end if;
    perform set_config('baksa.trusted_call', 'on', true);
    for l in select product_id, qty from public.orders where checkout_id = c.id order by product_id loop
      update public.products set stock = stock - l.qty where id = l.product_id;
    end loop;
    update public.baksa_sales_reservations set inventory_state = 'reserved' where checkout_id = c.id;
  end if;

  update public.checkouts set payment_status = 'paid', provider_ref = _provider_payment, paid_at = now(),
    payment_method = case when _method in ('upi', 'card', 'netbanking')
      then _method::public.payment_method else payment_method end
    where id = c.id;
  update public.baksa_payments set status = 'paid', provider_payment_id = _provider_payment,
    paid_at = now(), updated_at = now() where checkout_id = c.id;
  insert into public.notifications (maker_id, text)
    select o.maker_id, format('New order %s for %s.', o.order_no, p.name)
    from public.orders o join public.products p on p.id = o.product_id where o.checkout_id = c.id;
  return jsonb_build_object('state', 'paid', 'checkoutId', c.id);
end $$;

-- Record a processed Razorpay refund (idempotent per refund id). A full refund
-- marks the checkout and its order lines refunded. Stock is not restocked.
create function public.baksa_payment_refunded(_provider_payment text, _refund_id text, _amount integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare pay public.baksa_payments; total integer; o record;
begin
  if _refund_id is null or _refund_id !~ '^rfnd_[A-Za-z0-9]{6,40}$' or _amount is null or _amount <= 0 then
    raise exception 'Invalid refund' using errcode = '22023';
  end if;
  select * into pay from public.baksa_payments where provider_payment_id = _provider_payment for update;
  if not found then
    -- e.g. a refunded duplicate payment that was never bound: nothing to update.
    return jsonb_build_object('state', 'not_bound');
  end if;
  if _refund_id = any(pay.refund_ids) then
    return jsonb_build_object('state', 'already_recorded', 'checkoutId', pay.checkout_id);
  end if;
  total := least(pay.amount_paise, pay.refunded_paise + _amount);
  update public.baksa_payments set refunded_paise = total, refund_ids = refund_ids || _refund_id,
    status = case when total >= amount_paise then 'refunded' else status end, updated_at = now()
    where checkout_id = pay.checkout_id;
  if total >= pay.amount_paise then
    update public.checkouts set payment_status = 'refunded' where id = pay.checkout_id;
    for o in select id from public.orders where checkout_id = pay.checkout_id and status <> 'refunded' loop
      update public.orders set status = 'refunded' where id = o.id;
      insert into public.order_events (order_id, status, note)
        values (o.id, 'refunded', 'Full refund processed by Razorpay (' || _refund_id || ')');
    end loop;
  end if;
  return jsonb_build_object('state', case when total >= pay.amount_paise then 'refunded' else 'partially_refunded' end,
    'checkoutId', pay.checkout_id, 'refundedPaise', total);
end $$;

-- Returns true the first time an event id is seen, false for a redelivery.
create function public.baksa_payment_event_seen(_event_id text, _event_type text,
  _provider_order text, _provider_payment text, _payload jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into public.baksa_payment_events(event_id, event_type, provider_order_id, provider_payment_id, payload)
    values (_event_id, _event_type, _provider_order, _provider_payment, coalesce(_payload, '{}'::jsonb))
    on conflict (event_id) do nothing;
  if found then return true; end if;
  -- Redelivered: process again only if the earlier attempt did not finish.
  return exists (select 1 from public.baksa_payment_events where event_id = _event_id and processed_at is null);
end $$;

create function public.baksa_payment_event_done(_event_id text, _outcome text)
returns void language sql security definer set search_path = public as $$
  update public.baksa_payment_events set processed_at = now(), outcome = left(_outcome, 200)
  where event_id = _event_id
$$;

-- Is this Razorpay order one of ours? The same Razorpay account may also serve
-- another shop (e.g. the WordPress site), whose events must be ignored untouched.
create function public.baksa_payment_lookup(_provider_order text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('checkoutId', checkout_id, 'amountPaise', amount_paise, 'status', status)
  from public.baksa_payments where provider_order_id = _provider_order
$$;

-- Buyer-facing status for the checkout page (server passes the verified user).
create function public.baksa_payment_status(_checkout uuid, _user uuid)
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
    'totalPaise', c.total_paise);
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.baksa_payment_prepare(uuid,uuid)',
    'public.baksa_payment_bind(uuid,uuid,text,integer)',
    'public.baksa_payment_confirm(text,text,integer,text,text)',
    'public.baksa_payment_refunded(text,text,integer)',
    'public.baksa_payment_event_seen(text,text,text,text,jsonb)',
    'public.baksa_payment_event_done(text,text)',
    'public.baksa_payment_lookup(text)',
    'public.baksa_payment_status(uuid,uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
commit;
