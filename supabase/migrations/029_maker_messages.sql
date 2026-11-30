-- 029: Messages between each maker and the Baksa team (roadmap M.9).
-- A maker sees and writes only in their own shop's conversations; the Baksa
-- team (admins) sees all of them, can start one with any maker, and can close
-- or reopen a conversation. Each side has its own "read up to" time, so both
-- get an unread count. Tables are closed to direct access: everything goes
-- through the functions below.
begin;

create table if not exists public.baksa_threads (
  id uuid primary key default gen_random_uuid(),
  maker_id uuid not null references public.makers(id),
  subject text not null check (length(subject) between 2 and 120),
  status text not null default 'open' check (status in ('open', 'closed')),
  started_by_team boolean not null default false,
  maker_read_at timestamptz not null default 'epoch',
  team_read_at timestamptz not null default 'epoch',
  last_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists baksa_threads_maker on public.baksa_threads(maker_id, last_at desc);
create table if not exists public.baksa_thread_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.baksa_threads(id) on delete cascade,
  author_id uuid references auth.users(id),
  from_team boolean not null,
  author_name text not null,
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists baksa_thread_messages_thread on public.baksa_thread_messages(thread_id, created_at);
alter table public.baksa_threads enable row level security;
alter table public.baksa_thread_messages enable row level security;
revoke all on public.baksa_threads, public.baksa_thread_messages from public, anon, authenticated;

-- First name of a team member, for "Pooja · Baksa".
create or replace function public.baksa_team_name(_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(split_part(trim((select full_name from public.profiles where id = _user)), ' ', 1), ''),
    initcap(split_part((select email from auth.users where id = _user), '@', 1)), 'Baksa team')
$$;
revoke all on function public.baksa_team_name(uuid) from public, anon, authenticated;

create or replace function public.baksa_thread_json(t public.baksa_threads, _team boolean)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', t.id, 'subject', t.subject, 'status', t.status, 'lastAt', t.last_at, 'createdAt', t.created_at,
    'makerId', t.maker_id, 'brand', (select brand from public.makers where id = t.maker_id),
    'unread', (select count(*) from public.baksa_thread_messages m where m.thread_id = t.id and m.from_team <> _team
      and m.created_at > case when _team then t.team_read_at else t.maker_read_at end),
    'last', (select jsonb_build_object('body', left(m.body, 140), 'fromTeam', m.from_team, 'author', m.author_name)
      from public.baksa_thread_messages m where m.thread_id = t.id order by m.created_at desc limit 1))
$$;
revoke all on function public.baksa_thread_json(public.baksa_threads, boolean) from public, anon, authenticated;

-- Maker: my conversations, newest first.
create or replace function public.baksa_maker_threads()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare mid uuid;
begin
  select id into mid from public.makers where owner_user_id = auth.uid();
  if mid is null then raise exception 'No maker shop is linked to this account' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(public.baksa_thread_json(t, false) order by t.last_at desc)
    from public.baksa_threads t where t.maker_id = mid), '[]'::jsonb);
end $$;

-- Admin: every conversation.
create or replace function public.baksa_admin_threads()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(public.baksa_thread_json(t, true) order by t.last_at desc)
    from (select * from public.baksa_threads order by last_at desc limit 500) t), '[]'::jsonb);
end $$;

-- Either side: open one conversation (and mark it read for that side).
create or replace function public.baksa_thread_open(_thread uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.baksa_threads; team boolean := public.is_admin();
begin
  select * into t from public.baksa_threads where id = _thread;
  if not found or not (team or public.owns_maker(t.maker_id)) then raise exception 'Conversation not found' using errcode = '42501'; end if;
  -- An admin who also owns this shop reads it as the team.
  if team then update public.baksa_threads set team_read_at = clock_timestamp() where id = _thread;
  else update public.baksa_threads set maker_read_at = clock_timestamp() where id = _thread; end if;
  return public.baksa_thread_json(t, team) || jsonb_build_object('messages', coalesce((select jsonb_agg(jsonb_build_object(
      'id', m.id, 'body', m.body, 'fromTeam', m.from_team, 'author', m.author_name, 'at', m.created_at) order by m.created_at)
    from public.baksa_thread_messages m where m.thread_id = _thread), '[]'::jsonb));
end $$;

-- Either side: write. A maker starts a conversation with a subject (no _thread)
-- or replies; the team replies, or starts one with a maker (_maker + subject).
create or replace function public.baksa_thread_post(_thread uuid, _maker uuid, _subject text, _body text)
returns uuid language plpgsql security definer set search_path = public as $$
declare t public.baksa_threads; team boolean := public.is_admin(); mid uuid; b text := trim(coalesce(_body, '')); name text;
begin
  if length(b) < 1 then raise exception 'Write a message first'; end if;
  if length(b) > 4000 then raise exception 'Keep a message under 4,000 characters'; end if;
  if _thread is null then
    if team and _maker is not null then mid := _maker;
    else select id into mid from public.makers where owner_user_id = auth.uid(); team := false; end if;
    if mid is null then raise exception 'No maker shop is linked to this account' using errcode = '42501'; end if;
    if length(trim(coalesce(_subject, ''))) < 2 then raise exception 'Add a short subject'; end if;
    insert into public.baksa_threads(maker_id, subject, started_by_team) values (mid, left(trim(_subject), 120), team) returning * into t;
  else
    select * into t from public.baksa_threads where id = _thread for update;
    if not found or not (team or public.owns_maker(t.maker_id)) then raise exception 'Conversation not found' using errcode = '42501'; end if;
  end if;
  name := case when team then public.baksa_team_name(auth.uid()) || ' · Baksa'
    else coalesce((select nullif(trim(display_name), '') from public.makers where id = t.maker_id), (select brand from public.makers where id = t.maker_id)) end;
  insert into public.baksa_thread_messages(thread_id, author_id, from_team, author_name, body) values (t.id, auth.uid(), team, name, b);
  -- Writing reopens a closed conversation and counts as having read it.
  update public.baksa_threads set last_at = clock_timestamp(), status = 'open',
    team_read_at = case when team then clock_timestamp() else team_read_at end,
    maker_read_at = case when team then maker_read_at else clock_timestamp() end
  where id = t.id;
  return t.id;
end $$;

-- Admin: close or reopen.
create or replace function public.baksa_thread_status(_thread uuid, _status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  if _status not in ('open', 'closed') then raise exception 'Choose open or closed'; end if;
  update public.baksa_threads set status = _status where id = _thread;
end $$;

do $$ declare f text; begin
  foreach f in array array['public.baksa_maker_threads()', 'public.baksa_admin_threads()', 'public.baksa_thread_open(uuid)',
    'public.baksa_thread_post(uuid,uuid,text,text)', 'public.baksa_thread_status(uuid,text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;
