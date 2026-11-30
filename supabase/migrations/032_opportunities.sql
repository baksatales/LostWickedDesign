-- 032: Opportunities for makers (roadmap M.10 / A.14).
-- The Baksa team offers one or more makers a corporate brief, an event stall,
-- a feature (an edit, the Journal), a coupon to join, or something else. Each
-- maker answers yes (with their price per piece for a brief) or no, by the
-- answer-by date. The team records what happened. The table is closed to
-- direct access: everything goes through the functions below.
begin;

alter table public.opportunities
  add column if not exists quantity integer check (quantity is null or quantity between 1 and 100000),
  add column if not exists ready_by date,
  add column if not exists answer_by date,
  add column if not exists quote_paise integer check (quote_paise is null or quote_paise between 100 and 100000000),
  add column if not exists maker_note text check (maker_note is null or length(maker_note) <= 1000),
  add column if not exists responded_at timestamptz,
  add column if not exists outcome text check (outcome is null or length(outcome) <= 200),
  add column if not exists created_by uuid references auth.users(id);
alter table public.opportunities drop constraint if exists opportunities_kind_check;
alter table public.opportunities add constraint opportunities_kind_check check (kind in ('corporate_brief', 'event', 'edit', 'journal', 'coupon', 'other'));
alter table public.opportunities enable row level security;
revoke all on public.opportunities from public, anon, authenticated;

create or replace function public.baksa_opportunity_json(o public.opportunities)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', o.id, 'kind', o.kind, 'title', o.title, 'detail', o.detail, 'status', o.status,
    'quantity', o.quantity, 'readyBy', o.ready_by, 'answerBy', o.answer_by, 'quotePaise', o.quote_paise,
    'makerNote', coalesce(o.maker_note, ''), 'respondedAt', o.responded_at, 'outcome', coalesce(o.outcome, ''), 'createdAt', o.created_at,
    'makerId', o.maker_id, 'brand', (select brand from public.makers where id = o.maker_id),
    'expired', o.status = 'open' and o.answer_by is not null and o.answer_by < (now() at time zone 'Asia/Kolkata')::date)
$$;
revoke all on function public.baksa_opportunity_json(public.opportunities) from public, anon, authenticated;

-- Maker: my opportunities, open ones first.
create or replace function public.baksa_maker_opportunities()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare mid uuid;
begin
  select id into mid from public.makers where owner_user_id = auth.uid();
  if mid is null then raise exception 'No maker shop is linked to this account' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(public.baksa_opportunity_json(o) order by (o.status = 'open') desc, o.created_at desc)
    from public.opportunities o where o.maker_id = mid), '[]'::jsonb);
end $$;

-- Maker: answer. A yes to a corporate brief needs a price per piece.
create or replace function public.baksa_maker_answer_opportunity(_opp uuid, _yes boolean, _quote_paise integer, _note text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.opportunities;
begin
  select * into o from public.opportunities where id = _opp for update;
  if not found or not public.owns_maker(o.maker_id) then raise exception 'Opportunity not found' using errcode = '42501'; end if;
  if o.status <> 'open' then raise exception 'You have already answered this one. Message the Baksa team to change it'; end if;
  if o.answer_by is not null and o.answer_by < (now() at time zone 'Asia/Kolkata')::date then raise exception 'The answer-by date has passed. Message the Baksa team if you can still help'; end if;
  if _yes and o.kind = 'corporate_brief' and (_quote_paise is null or _quote_paise < 100) then raise exception 'Enter your price per piece'; end if;
  update public.opportunities set status = case when _yes then 'yes'::public.opportunity_status else 'no'::public.opportunity_status end,
    quote_paise = case when _yes then _quote_paise end, maker_note = nullif(left(trim(coalesce(_note, '')), 1000), ''), responded_at = now()
  where id = _opp;
end $$;

-- Team: everything, newest first.
create or replace function public.baksa_admin_opportunities()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(public.baksa_opportunity_json(o) order by o.created_at desc)
    from (select * from public.opportunities order by created_at desc limit 500) o), '[]'::jsonb);
end $$;

-- Team: offer an opportunity to one or more makers. Returns how many were sent.
create or replace function public.baksa_admin_post_opportunity(_makers uuid[], _kind text, _title text, _detail text,
  _quantity integer, _ready_by date, _answer_by date)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  if coalesce(array_length(_makers, 1), 0) = 0 then raise exception 'Choose at least one maker'; end if;
  if _kind not in ('corporate_brief', 'event', 'edit', 'journal', 'coupon', 'other') then raise exception 'Choose what kind of opportunity this is'; end if;
  if length(trim(coalesce(_title, ''))) < 3 or length(_title) > 120 then raise exception 'Give it a short title (3 to 120 characters)'; end if;
  if length(trim(coalesce(_detail, ''))) < 10 or length(_detail) > 2000 then raise exception 'Describe it in a few words (up to 2,000 characters)'; end if;
  if _answer_by is not null and _answer_by < today then raise exception 'The answer-by date is in the past'; end if;
  if _ready_by is not null and _ready_by < today then raise exception 'The ready-by date is in the past'; end if;
  insert into public.opportunities(maker_id, kind, title, detail, quantity, ready_by, answer_by, created_by)
  select m.id, _kind, trim(_title), trim(_detail), _quantity, _ready_by, _answer_by, auth.uid()
  from public.makers m where m.id = any(_makers);
  get diagnostics n = row_count;
  return n;
end $$;

-- Team: record what happened ("In production · due 4 Dec"), or withdraw an unanswered one.
create or replace function public.baksa_admin_update_opportunity(_opp uuid, _outcome text, _withdraw boolean)
returns void language plpgsql security definer set search_path = public as $$
declare o public.opportunities;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  select * into o from public.opportunities where id = _opp for update;
  if not found then raise exception 'Opportunity not found' using errcode = 'P0002'; end if;
  if _withdraw then
    if o.status <> 'open' then raise exception 'The maker has already answered; record what happened instead'; end if;
    update public.opportunities set status = 'no', outcome = 'Withdrawn by Baksa', responded_at = now() where id = _opp;
  else
    update public.opportunities set outcome = nullif(left(trim(coalesce(_outcome, '')), 200), '') where id = _opp;
  end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['public.baksa_maker_opportunities()', 'public.baksa_maker_answer_opportunity(uuid,boolean,integer,text)',
    'public.baksa_admin_opportunities()', 'public.baksa_admin_post_opportunity(uuid[],text,text,text,integer,date,date)',
    'public.baksa_admin_update_opportunity(uuid,text,boolean)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.respond_opportunity(uuid, public.opportunity_status) from public, anon, authenticated;

commit;
