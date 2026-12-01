-- 037 Admin Payouts, Customers and Launch checks on real data (roadmap A.4, A.8, A.19).
-- * Payouts: every maker payout with where it is, totals by status, and each
--   maker's position. A payout waiting for a manual bank transfer ("manual":
--   the maker has no Razorpay linked account) can be marked paid with the
--   bank reference. Only those: anything Razorpay may send is never touched here.
-- * Customers: buyers who have paid, with city, order count and total; no
--   street addresses or phone numbers in the list.
-- * Launch checks: counts the checklist is computed from, plus the team's own
--   ticks for things only a person can confirm (CA review, legal pages).
-- Run after 036.
begin;

alter table public.baksa_transfers add column if not exists manual_reference text
  check (manual_reference is null or length(manual_reference) between 4 and 60);
alter table public.baksa_transfers add column if not exists marked_paid_by uuid references auth.users(id);

create or replace function public.baksa_admin_payouts()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare win integer := coalesce((select return_window_days from public.settings limit 1), 7);
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'returnWindowDays', win,
    'totals', coalesce((select jsonb_object_agg(status, jsonb_build_object('count', n, 'amountPaise', amount))
      from (select status, count(*) n, sum(amount_paise) amount from public.baksa_transfers group by status) t), '{}'::jsonb),
    'makers', coalesce((select jsonb_agg(x order by x->>'brand') from (
      select jsonb_build_object('id', m.id, 'brand', m.brand,
        'linkedAccount', pa.razorpay_account_id is not null,
        'bankDetails', case when d.maker_id is null then 'none' when d.wiped_at is null then 'waiting' else 'done' end,
        'owedPaise', coalesce(sum(t.amount_paise) filter (where t.status in ('pending', 'held', 'manual')), 0),
        'paidPaise', coalesce(sum(t.amount_paise) filter (where t.status = 'released'), 0),
        'manual', count(t.id) filter (where t.status = 'manual')) x
      from public.makers m
      left join public.baksa_maker_payout_accounts pa on pa.maker_id = m.id
      left join public.baksa_maker_payout_details d on d.maker_id = m.id
      left join public.baksa_transfers t on t.maker_id = m.id
      where m.published or exists (select 1 from public.baksa_transfers y where y.maker_id = m.id)
      group by m.id, m.brand, pa.razorpay_account_id, d.maker_id, d.wiped_at) mk), '[]'::jsonb),
    'payouts', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'orderNo', o.order_no, 'maker', m.brand, 'makerId', m.id,
        'product', p.name, 'amountPaise', t.amount_paise, 'status', t.status, 'createdAt', t.created_at, 'releasedAt', t.released_at,
        'error', t.last_error, 'reference', t.manual_reference, 'orderStatus', o.status, 'deliveredOn', o.delivered_on,
        'dueOn', case when o.delivered_on is null then null else o.delivered_on + win + 1 end) order by t.created_at desc)
      from (select * from public.baksa_transfers order by created_at desc limit 400) t
      join public.orders o on o.id = t.order_id join public.makers m on m.id = t.maker_id join public.products p on p.id = o.product_id), '[]'::jsonb));
end $$;

-- A manual payout was sent by bank transfer: record it with the bank's reference (UTR).
create or replace function public.baksa_admin_mark_paid(_transfer uuid, _reference text)
returns void language plpgsql security definer set search_path = public as $$
declare ref text := trim(coalesce(_reference, '')); st text;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  if length(ref) < 4 or length(ref) > 60 then raise exception 'Enter the bank transfer reference (UTR), 4 to 60 characters'; end if;
  select status into st from public.baksa_transfers where id = _transfer for update;
  if st is null then raise exception 'Payout not found' using errcode = 'P0002'; end if;
  if st <> 'manual' then raise exception 'Only payouts waiting for a manual bank transfer can be marked paid here'; end if;
  update public.baksa_transfers set status = 'released', released_at = now(), updated_at = now(),
    manual_reference = ref, marked_paid_by = auth.uid(), last_error = null
  where id = _transfer;
end $$;

create or replace function public.baksa_admin_customers()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'accounts', (select count(*) from auth.users u where not exists (select 1 from public.user_roles r where r.user_id = u.id and r.role in ('admin', 'maker'))),
    'customers', coalesce((select jsonb_agg(x order by (x->>'lastOrder') desc) from (
      select jsonb_build_object('userId', c.user_id,
        'name', coalesce((select a.full_name from public.addresses a where a.id = (array_agg(c.address_id order by c.created_at desc))[1]),
                         u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', ''),
        'email', coalesce(u.email, ''),
        'city', coalesce((select coalesce(nullif(a.city, ''), a.state) from public.addresses a where a.id = (array_agg(c.address_id order by c.created_at desc))[1]), ''),
        'orders', count(*), 'spentPaise', sum(c.total_paise),
        'giftNotes', count(*) filter (where coalesce(c.gift_note, '') <> ''),
        'firstOrder', min(coalesce(c.paid_at, c.created_at)), 'lastOrder', max(coalesce(c.paid_at, c.created_at))) x
      from public.checkouts c join auth.users u on u.id = c.user_id
      where c.payment_status = 'paid'
      group by c.user_id, u.email, u.raw_user_meta_data
      limit 2000) s), '[]'::jsonb));
end $$;

create table if not exists public.baksa_launch_ticks (
  key text primary key check (key ~ '^[a-z_]{2,40}$'),
  done_by uuid references auth.users(id),
  done_at timestamptz not null default now()
);
alter table public.baksa_launch_ticks enable row level security;
revoke all on public.baksa_launch_ticks from public, anon, authenticated;

create or replace function public.baksa_admin_launch()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'publishedMakers', (select count(*) from public.makers where published),
    'liveProducts', (select count(*) from public.products p join public.makers m on m.id = p.maker_id where p.status = 'live' and m.published),
    'linkedMakers', (select count(*) from public.makers m join public.baksa_maker_payout_accounts pa on pa.maker_id = m.id where m.published),
    'paidOrders', (select count(*) from public.checkouts where payment_status = 'paid'),
    'deliveredOrders', (select count(*) from public.orders where status = 'delivered'),
    'paidPayouts', (select count(*) from public.baksa_transfers where status = 'released'),
    'admins', (select count(*) from public.user_roles where role = 'admin'),
    'stories', (select count(*) from public.baksa_journal where published),
    'events', (select count(*) from public.baksa_events where published),
    'ticks', coalesce((select jsonb_object_agg(t.key, jsonb_build_object('at', t.done_at, 'by', coalesce(u.email, '')))
      from public.baksa_launch_ticks t left join auth.users u on u.id = t.done_by), '{}'::jsonb));
end $$;

create or replace function public.baksa_admin_tick_launch(_key text, _done boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  if coalesce(_key, '') !~ '^[a-z_]{2,40}$' then raise exception 'Unknown check' using errcode = '22023'; end if;
  if _done then insert into public.baksa_launch_ticks(key, done_by) values (_key, auth.uid()) on conflict (key) do update set done_by = excluded.done_by, done_at = now();
  else delete from public.baksa_launch_ticks where key = _key; end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['public.baksa_admin_payouts()', 'public.baksa_admin_mark_paid(uuid, text)', 'public.baksa_admin_customers()',
    'public.baksa_admin_launch()', 'public.baksa_admin_tick_launch(text, boolean)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;
