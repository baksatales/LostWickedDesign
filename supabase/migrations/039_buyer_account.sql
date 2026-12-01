-- 039 The shopper's account on the approved design (bugs #26, #27, #29, #31).
-- * profiles: the gifting vibe they pick (one of the five moods, which also sets
--   the colours of their account page) and whether they want WhatsApp updates.
-- * Gift reminders: dates that matter to them, shown in their account as the
--   day comes closer. Only they can see or change their own.
-- * Addresses: make one the default, or remove one that no order used.
-- Run after 038.
begin;

alter table public.profiles add column if not exists gift_vibe text;
alter table public.profiles add column if not exists updates_whatsapp boolean not null default false;
do $$ begin
  alter table public.profiles add constraint profiles_gift_vibe_check check (gift_vibe is null or gift_vibe in ('explorer', 'heart', 'showstopper', 'soother', 'thoughtful'));
exception when duplicate_object then null; end $$;

create table if not exists public.baksa_gift_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (length(title) between 2 and 80),
  day date not null,
  yearly boolean not null default true,
  remind_days smallint not null default 10 check (remind_days between 1 and 60),
  created_at timestamptz not null default now()
);
create index if not exists baksa_gift_reminders_user on public.baksa_gift_reminders(user_id, day);
alter table public.baksa_gift_reminders enable row level security;
revoke all on public.baksa_gift_reminders from public, anon, authenticated;

-- The next time a reminder's day comes round (this year or next, for yearly ones).
create or replace function public.baksa_reminder_next(_day date, _yearly boolean)
returns date language plpgsql stable as $$
declare today date := (now() at time zone 'Asia/Kolkata')::date; y int := extract(year from today)::int; d date;
begin
  if not _yearly then return _day; end if;
  for k in 0..1 loop
    d := make_date(y + k, extract(month from _day)::int, 1);
    d := d + (least(extract(day from _day)::int, extract(day from (d + interval '1 month - 1 day'))::int) - 1); -- 29 Feb → 28 Feb
    if d >= today then return d; end if;
  end loop;
  return d;
end $$;

create or replace function public.baksa_my_reminders()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'day', r.day, 'yearly', r.yearly, 'remindDays', r.remind_days,
      'next', public.baksa_reminder_next(r.day, r.yearly)) order by public.baksa_reminder_next(r.day, r.yearly))
    from public.baksa_gift_reminders r where r.user_id = auth.uid()), '[]'::jsonb);
end $$;

create or replace function public.baksa_save_reminder(_id uuid, _title text, _day date, _yearly boolean, _remind_days integer)
returns uuid language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if length(trim(coalesce(_title, ''))) < 2 then raise exception 'Say what the day is, like “Maa’s birthday”'; end if;
  if _day is null then raise exception 'Pick the date'; end if;
  if _id is null then
    if (select count(*) from public.baksa_gift_reminders where user_id = auth.uid()) >= 30 then raise exception 'You can keep up to 30 reminders'; end if;
    insert into public.baksa_gift_reminders(user_id, title, day, yearly, remind_days)
      values (auth.uid(), left(trim(_title), 80), _day, coalesce(_yearly, true), greatest(1, least(60, coalesce(_remind_days, 10)))) returning id into rid;
  else
    update public.baksa_gift_reminders set title = left(trim(_title), 80), day = _day, yearly = coalesce(_yearly, true),
      remind_days = greatest(1, least(60, coalesce(_remind_days, 10)))
    where id = _id and user_id = auth.uid() returning id into rid;
    if rid is null then raise exception 'Reminder not found' using errcode = 'P0002'; end if;
  end if;
  return rid;
end $$;

create or replace function public.baksa_delete_reminder(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.baksa_gift_reminders where id = _id and user_id = auth.uid();
  if not found then raise exception 'Reminder not found' using errcode = 'P0002'; end if;
end $$;

create or replace function public.baksa_address_set_default(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.addresses where id = _id and user_id = auth.uid()) then raise exception 'Address not found' using errcode = 'P0002'; end if;
  update public.addresses set is_default = false where user_id = auth.uid() and is_default and id <> _id;
  update public.addresses set is_default = true where id = _id;
end $$;

create or replace function public.baksa_address_delete(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.addresses where id = _id and user_id = auth.uid()) then raise exception 'Address not found' using errcode = 'P0002'; end if;
  if exists (select 1 from public.checkouts where address_id = _id) then
    raise exception 'This address was used for an order, so it stays on that order’s record. Add a new one and make it your default.';
  end if;
  delete from public.addresses where id = _id;
end $$;

do $$ declare f text; begin
  foreach f in array array['public.baksa_my_reminders()', 'public.baksa_save_reminder(uuid, text, date, boolean, integer)', 'public.baksa_delete_reminder(uuid)',
    'public.baksa_address_set_default(uuid)', 'public.baksa_address_delete(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;
