-- 035: Editorial and admin content on real data (launch clean-up).
-- * Journal: stories the Baksa team writes and publishes (no demo stories).
-- * Event Spaces: events the team runs (Kala Samāgam is one of them).
-- * Dil Se Duniya Tak: trailer, episodes and live events as YouTube/Instagram
--   links (embedded, so no video files are stored in Supabase).
-- * Dev requests: feature and bug requests with their Jira ticket link.
-- * site-media: a public photo bucket only admins upload to (journal covers,
--   event photos). The Media library lists it alongside makers' uploads.
-- * Bea conversations: what shoppers ask Bea, kept 90 days, with no account,
--   name or contact details attached, so the team can see what people want.
-- Every table is closed to direct access; reads and writes go through the
-- functions below (public reads only return published content).
begin;

-- Photos the team uploads ------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-media', 'site-media', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];
drop policy if exists "site media: admin upload" on storage.objects;
drop policy if exists "site media: admin change" on storage.objects;
drop policy if exists "site media: admin delete" on storage.objects;
drop policy if exists "site media: public read" on storage.objects;
create policy "site media: admin upload" on storage.objects for insert to authenticated with check (bucket_id = 'site-media' and public.is_admin());
create policy "site media: admin change" on storage.objects for update to authenticated using (bucket_id = 'site-media' and public.is_admin());
create policy "site media: admin delete" on storage.objects for delete to authenticated using (bucket_id = 'site-media' and public.is_admin());
create policy "site media: public read" on storage.objects for select using (bucket_id = 'site-media');

-- Journal ----------------------------------------------------------------------
create table if not exists public.baksa_journal (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,90}$'),
  title text not null check (length(title) between 3 and 140),
  category text not null default 'Maker stories' check (length(category) between 2 and 40),
  excerpt text check (excerpt is null or length(excerpt) <= 300),
  body text not null default '' check (length(body) <= 40000),
  cover_url text check (cover_url is null or cover_url ~ '^https://'),
  maker_id uuid references public.makers(id),
  author text check (author is null or length(author) <= 80),
  published boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.baksa_journal enable row level security;
revoke all on public.baksa_journal from public, anon, authenticated;

create or replace function public.baksa_journal_json(j public.baksa_journal, _full boolean)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', j.id, 'slug', j.slug, 'title', j.title, 'category', j.category, 'excerpt', coalesce(j.excerpt, ''),
    'coverUrl', coalesce(j.cover_url, ''), 'author', coalesce(j.author, ''), 'publishedAt', j.published_at, 'published', j.published,
    'readMinutes', greatest(1, round(array_length(regexp_split_to_array(trim(j.body), '\s+'), 1) / 200.0)),
    'maker', (select jsonb_build_object('id', m.id, 'brand', m.brand) from public.makers m where m.id = j.maker_id and m.published))
    || case when _full then jsonb_build_object('body', j.body, 'makerId', j.maker_id, 'updatedAt', j.updated_at) else '{}'::jsonb end
$$;
revoke all on function public.baksa_journal_json(public.baksa_journal, boolean) from public, anon, authenticated;

create or replace function public.baksa_journal_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public.baksa_journal_json(j, false) order by j.published_at desc), '[]'::jsonb)
  from (select * from public.baksa_journal where published order by published_at desc limit 200) j
$$;
create or replace function public.baksa_journal_story(_slug text)
returns jsonb language sql stable security definer set search_path = public as $$
  select public.baksa_journal_json(j, true) from public.baksa_journal j where j.slug = _slug and j.published
$$;
create or replace function public.baksa_admin_journal()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(public.baksa_journal_json(j, true) order by j.updated_at desc) from public.baksa_journal j), '[]'::jsonb);
end $$;
create or replace function public.baksa_admin_save_story(_id uuid, _title text, _category text, _excerpt text, _body text,
  _cover text, _maker uuid, _author text, _published boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare j public.baksa_journal; base text; s text; n integer := 1;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  if length(trim(coalesce(_title, ''))) < 3 or length(_title) > 140 then raise exception 'Give the story a title (3 to 140 characters)'; end if;
  if nullif(_cover, '') is not null and _cover !~ '^https://' then raise exception 'The cover photo must be an https link'; end if;
  if coalesce(_published, false) and length(trim(coalesce(_body, ''))) < 100 then raise exception 'Write a little more before publishing (at least a short paragraph)'; end if;
  if _id is null then
    base := left(trim(both '-' from regexp_replace(lower(_title), '[^a-z0-9]+', '-', 'g')), 80);
    if length(base) < 3 then base := 'story'; end if;
    s := base;
    while exists (select 1 from public.baksa_journal where slug = s) loop n := n + 1; s := base || '-' || n; end loop;
    insert into public.baksa_journal(slug, title, category, excerpt, body, cover_url, maker_id, author, published, published_at)
    values (s, trim(_title), coalesce(nullif(trim(_category), ''), 'Maker stories'), nullif(trim(_excerpt), ''), coalesce(_body, ''), nullif(_cover, ''), _maker,
      nullif(trim(_author), ''), coalesce(_published, false), case when coalesce(_published, false) then now() end)
    returning * into j;
  else
    update public.baksa_journal set title = trim(_title), category = coalesce(nullif(trim(_category), ''), 'Maker stories'), excerpt = nullif(trim(_excerpt), ''),
      body = coalesce(_body, ''), cover_url = nullif(_cover, ''), maker_id = _maker, author = nullif(trim(_author), ''), published = coalesce(_published, false),
      published_at = case when coalesce(_published, false) then coalesce(published_at, now()) else published_at end, updated_at = now()
    where id = _id returning * into j;
    if not found then raise exception 'Story not found' using errcode = 'P0002'; end if;
  end if;
  return public.baksa_journal_json(j, true);
end $$;
create or replace function public.baksa_admin_delete_story(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  delete from public.baksa_journal where id = _id;
end $$;

-- Event Spaces -----------------------------------------------------------------
create table if not exists public.baksa_events (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 120),
  tagline text check (tagline is null or length(tagline) <= 200),
  dates_text text check (dates_text is null or length(dates_text) <= 120),
  starts_on date,
  venue text check (venue is null or length(venue) <= 160),
  city text check (city is null or length(city) <= 80),
  description text check (description is null or length(description) <= 4000),
  photos text[] not null default '{}' check (array_length(photos, 1) is null or array_length(photos, 1) <= 12),
  link_url text check (link_url is null or link_url ~ '^https://'),
  link_label text check (link_label is null or length(link_label) <= 40),
  makers_text text check (makers_text is null or length(makers_text) <= 80),
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.baksa_events enable row level security;
revoke all on public.baksa_events from public, anon, authenticated;

create or replace function public.baksa_event_json(e public.baksa_events)
returns jsonb language sql stable as $$
  select jsonb_build_object('id', e.id, 'name', e.name, 'tagline', coalesce(e.tagline, ''), 'datesText', coalesce(e.dates_text, ''), 'startsOn', e.starts_on,
    'venue', coalesce(e.venue, ''), 'city', coalesce(e.city, ''), 'description', coalesce(e.description, ''), 'photos', to_jsonb(e.photos),
    'linkUrl', coalesce(e.link_url, ''), 'linkLabel', coalesce(e.link_label, ''), 'makersText', coalesce(e.makers_text, ''), 'published', e.published,
    'upcoming', e.starts_on is null or e.starts_on >= (now() at time zone 'Asia/Kolkata')::date)
$$;
create or replace function public.baksa_events_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public.baksa_event_json(e) order by e.starts_on desc nulls first), '[]'::jsonb) from public.baksa_events e where e.published
$$;
create or replace function public.baksa_admin_events()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(public.baksa_event_json(e) order by e.starts_on desc nulls first) from public.baksa_events e), '[]'::jsonb);
end $$;
create or replace function public.baksa_admin_save_event(_id uuid, _name text, _tagline text, _dates text, _starts date, _venue text, _city text,
  _description text, _photos text[], _link text, _link_label text, _makers text, _published boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare eid uuid := _id;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  if length(trim(coalesce(_name, ''))) < 2 then raise exception 'Give the event a name'; end if;
  if nullif(_link, '') is not null and _link !~ '^https://' then raise exception 'The link must start with https://'; end if;
  if exists (select 1 from unnest(coalesce(_photos, '{}')) p where p !~ '^https://') then raise exception 'Photo links must start with https://'; end if;
  if eid is null then
    insert into public.baksa_events(name, tagline, dates_text, starts_on, venue, city, description, photos, link_url, link_label, makers_text, published)
    values (trim(_name), nullif(trim(_tagline), ''), nullif(trim(_dates), ''), _starts, nullif(trim(_venue), ''), nullif(trim(_city), ''), nullif(trim(_description), ''),
      coalesce(_photos, '{}'), nullif(_link, ''), nullif(trim(_link_label), ''), nullif(trim(_makers), ''), coalesce(_published, false)) returning id into eid;
  else
    update public.baksa_events set name = trim(_name), tagline = nullif(trim(_tagline), ''), dates_text = nullif(trim(_dates), ''), starts_on = _starts,
      venue = nullif(trim(_venue), ''), city = nullif(trim(_city), ''), description = nullif(trim(_description), ''), photos = coalesce(_photos, '{}'),
      link_url = nullif(_link, ''), link_label = nullif(trim(_link_label), ''), makers_text = nullif(trim(_makers), ''), published = coalesce(_published, false), updated_at = now()
    where id = eid;
    if not found then raise exception 'Event not found' using errcode = 'P0002'; end if;
  end if;
  return eid;
end $$;
create or replace function public.baksa_admin_delete_event(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  delete from public.baksa_events where id = _id;
end $$;

-- Dil Se Duniya Tak -----------------------------------------------------------
create table if not exists public.baksa_dsdt_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('trailer', 'episode', 'live')),
  title text not null check (length(title) between 2 and 140),
  guest text check (guest is null or length(guest) <= 80),
  brand text check (brand is null or length(brand) <= 80),
  city text check (city is null or length(city) <= 80),
  length_text text check (length_text is null or length(length_text) <= 40),
  summary text check (summary is null or length(summary) <= 1000),
  video_url text check (video_url is null or video_url ~ '^https://(www\.)?(youtube\.com|youtu\.be|instagram\.com)/'),
  dates_text text check (dates_text is null or length(dates_text) <= 120),
  venue text check (venue is null or length(venue) <= 160),
  partner text check (partner is null or length(partner) <= 120),
  link_url text check (link_url is null or link_url ~ '^https://'),
  sort integer not null default 0,
  published boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.baksa_dsdt_items enable row level security;
revoke all on public.baksa_dsdt_items from public, anon, authenticated;

create or replace function public.baksa_dsdt_json(d public.baksa_dsdt_items)
returns jsonb language sql stable as $$
  select jsonb_build_object('id', d.id, 'kind', d.kind, 'title', d.title, 'guest', coalesce(d.guest, ''), 'brand', coalesce(d.brand, ''), 'city', coalesce(d.city, ''),
    'lengthText', coalesce(d.length_text, ''), 'summary', coalesce(d.summary, ''), 'videoUrl', coalesce(d.video_url, ''), 'datesText', coalesce(d.dates_text, ''),
    'venue', coalesce(d.venue, ''), 'partner', coalesce(d.partner, ''), 'linkUrl', coalesce(d.link_url, ''), 'sort', d.sort, 'published', d.published)
$$;
create or replace function public.baksa_dsdt_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public.baksa_dsdt_json(d) order by d.sort, d.created_at), '[]'::jsonb) from public.baksa_dsdt_items d where d.published
$$;
create or replace function public.baksa_admin_dsdt()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(public.baksa_dsdt_json(d) order by d.kind, d.sort, d.created_at) from public.baksa_dsdt_items d), '[]'::jsonb);
end $$;
create or replace function public.baksa_admin_save_dsdt(_id uuid, _kind text, _title text, _guest text, _brand text, _city text, _length text, _summary text,
  _video text, _dates text, _venue text, _partner text, _link text, _sort integer, _published boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare did uuid := _id;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  if _kind not in ('trailer', 'episode', 'live') then raise exception 'Choose trailer, episode or live event'; end if;
  if length(trim(coalesce(_title, ''))) < 2 then raise exception 'Give it a title'; end if;
  if nullif(_video, '') is not null and _video !~ '^https://(www\.)?(youtube\.com|youtu\.be|instagram\.com)/' then raise exception 'Paste a YouTube or Instagram link'; end if;
  if nullif(_link, '') is not null and _link !~ '^https://' then raise exception 'The link must start with https://'; end if;
  if did is null then
    insert into public.baksa_dsdt_items(kind, title, guest, brand, city, length_text, summary, video_url, dates_text, venue, partner, link_url, sort, published)
    values (_kind, trim(_title), nullif(trim(_guest), ''), nullif(trim(_brand), ''), nullif(trim(_city), ''), nullif(trim(_length), ''), nullif(trim(_summary), ''),
      nullif(_video, ''), nullif(trim(_dates), ''), nullif(trim(_venue), ''), nullif(trim(_partner), ''), nullif(_link, ''), coalesce(_sort, 0), coalesce(_published, false)) returning id into did;
  else
    update public.baksa_dsdt_items set kind = _kind, title = trim(_title), guest = nullif(trim(_guest), ''), brand = nullif(trim(_brand), ''), city = nullif(trim(_city), ''),
      length_text = nullif(trim(_length), ''), summary = nullif(trim(_summary), ''), video_url = nullif(_video, ''), dates_text = nullif(trim(_dates), ''),
      venue = nullif(trim(_venue), ''), partner = nullif(trim(_partner), ''), link_url = nullif(_link, ''), sort = coalesce(_sort, 0), published = coalesce(_published, false)
    where id = did;
    if not found then raise exception 'Not found' using errcode = 'P0002'; end if;
  end if;
  return did;
end $$;
create or replace function public.baksa_admin_delete_dsdt(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  delete from public.baksa_dsdt_items where id = _id;
end $$;

-- Dev requests ------------------------------------------------------------------
create table if not exists public.baksa_dev_requests (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('feature', 'bug')),
  title text not null check (length(title) between 3 and 140),
  detail text check (detail is null or length(detail) <= 4000),
  jira_url text check (jira_url is null or jira_url ~ '^https://'),
  status text not null default 'open' check (status in ('open', 'in_progress', 'done', 'closed')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.baksa_dev_requests enable row level security;
revoke all on public.baksa_dev_requests from public, anon, authenticated;
create or replace function public.baksa_admin_dev_requests()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'title', r.title, 'detail', coalesce(r.detail, ''), 'jiraUrl', coalesce(r.jira_url, ''),
      'status', r.status, 'by', coalesce((select email from auth.users u where u.id = r.created_by), ''), 'createdAt', r.created_at, 'updatedAt', r.updated_at)
    order by (r.status in ('done', 'closed')), r.created_at desc) from public.baksa_dev_requests r), '[]'::jsonb);
end $$;
create or replace function public.baksa_admin_save_dev_request(_id uuid, _kind text, _title text, _detail text, _jira text, _status text)
returns uuid language plpgsql security definer set search_path = public as $$
declare rid uuid := _id;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  if _kind not in ('feature', 'bug') then raise exception 'Choose feature or bug'; end if;
  if length(trim(coalesce(_title, ''))) < 3 then raise exception 'Give the request a short title'; end if;
  if nullif(_jira, '') is not null and _jira !~ '^https://' then raise exception 'Paste the Jira ticket link (starting https://)'; end if;
  if coalesce(_status, 'open') not in ('open', 'in_progress', 'done', 'closed') then raise exception 'Choose a status'; end if;
  if rid is null then
    insert into public.baksa_dev_requests(kind, title, detail, jira_url, status, created_by)
    values (_kind, trim(_title), nullif(trim(_detail), ''), nullif(_jira, ''), coalesce(_status, 'open'), auth.uid()) returning id into rid;
  else
    update public.baksa_dev_requests set kind = _kind, title = trim(_title), detail = nullif(trim(_detail), ''), jira_url = nullif(_jira, ''),
      status = coalesce(_status, 'open'), updated_at = now() where id = rid;
    if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
  end if;
  return rid;
end $$;

-- Bea conversations -----------------------------------------------------------
create table if not exists public.baksa_bea_conversations (
  session text primary key check (session ~ '^[A-Za-z0-9_-]{8,64}$'),
  messages jsonb not null default '[]'::jsonb,
  turns integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.baksa_bea_conversations enable row level security;
revoke all on public.baksa_bea_conversations from public, anon, authenticated;
-- Called by the site's server after each Bea reply. Keeps the last 40 messages, and forgets conversations after 90 days.
create or replace function public.baksa_bea_log(_session text, _messages jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if _session !~ '^[A-Za-z0-9_-]{8,64}$' or jsonb_typeof(_messages) <> 'array' then return; end if;
  insert into public.baksa_bea_conversations(session, messages, turns)
  values (_session, _messages, (select count(*) from jsonb_array_elements(_messages) m where m->>'role' = 'user'))
  on conflict (session) do update set messages = excluded.messages, turns = excluded.turns, updated_at = now();
  delete from public.baksa_bea_conversations where updated_at < now() - interval '90 days';
end $$;
create or replace function public.baksa_admin_bea()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('session', c.session, 'messages', c.messages, 'turns', c.turns, 'createdAt', c.created_at, 'updatedAt', c.updated_at)
    order by c.updated_at desc) from (select * from public.baksa_bea_conversations order by updated_at desc limit 300) c), '[]'::jsonb);
end $$;

-- Media library: every photo makers and the team have uploaded --------------------
create or replace function public.baksa_admin_media()
returns jsonb language plpgsql stable security definer set search_path = public, storage as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('bucket', o.bucket_id, 'path', o.name, 'createdAt', o.created_at,
      'bytes', (o.metadata->>'size')::bigint,
      'by', case when o.bucket_id = 'site-media' then 'Baksa team'
                 else coalesce((select m.brand from public.makers m where m.id::text = split_part(o.name, '/', 1)), 'A maker') end,
      'area', split_part(o.name, '/', case when o.bucket_id = 'site-media' then 1 else 2 end))
    order by o.created_at desc)
    from (select * from storage.objects where bucket_id in ('maker-media', 'site-media') and name not like '%.emptyFolderPlaceholder'
          order by created_at desc limit 1000) o), '[]'::jsonb);
end $$;

-- Analytics on real data ---------------------------------------------------------
create or replace function public.baksa_admin_analytics(_from date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  _from := least(coalesce(_from, today - 29), today);
  return jsonb_build_object('from', _from, 'to', today,
    'trackingSince', (select min(day) from public.baksa_product_events),
    'visitors', (select count(distinct visitor) from public.baksa_product_events where day >= _from),
    'views', (select count(*) from public.baksa_product_events where kind = 'view' and day >= _from),
    'bagAdds', (select count(*) from public.baksa_product_events where kind = 'bag' and day >= _from),
    'orders', (select count(*) from public.checkouts where payment_status = 'paid' and (coalesce(paid_at, created_at) at time zone 'Asia/Kolkata')::date >= _from),
    'sales', (select coalesce(sum(total_paise), 0) from public.checkouts where payment_status = 'paid' and (coalesce(paid_at, created_at) at time zone 'Asia/Kolkata')::date >= _from),
    'buyers', (select count(distinct user_id) from public.checkouts where payment_status = 'paid' and (coalesce(paid_at, created_at) at time zone 'Asia/Kolkata')::date >= _from),
    'beaChats', (select count(*) from public.baksa_bea_conversations where (updated_at at time zone 'Asia/Kolkata')::date >= _from),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', d,
        'visitors', (select count(distinct visitor) from public.baksa_product_events e where e.day = d),
        'orders', (select count(*) from public.checkouts c where c.payment_status = 'paid' and (coalesce(c.paid_at, c.created_at) at time zone 'Asia/Kolkata')::date = d)) order by d)
      from (select g::date d from generate_series(_from::timestamp, today::timestamp, interval '1 day') g) dd), '[]'::jsonb),
    'sources', coalesce((select jsonb_object_agg(source, n) from (select source, count(*) n from public.baksa_product_events where kind = 'view' and day >= _from group by source) s), '{}'::jsonb),
    'topViewed', coalesce((select jsonb_agg(x) from (select jsonb_build_object('product', p.name, 'maker', m.brand, 'views', count(*) filter (where e.kind = 'view'),
        'bagAdds', count(*) filter (where e.kind = 'bag')) x
      from public.baksa_product_events e join public.products p on p.id = e.product_id join public.makers m on m.id = p.maker_id
      where e.day >= _from group by p.id, p.name, m.brand order by count(*) filter (where e.kind = 'view') desc limit 8) t), '[]'::jsonb),
    'makers', coalesce((select jsonb_agg(x) from (select jsonb_build_object('maker', m.brand, 'orders', count(distinct o.checkout_id), 'sold', sum(o.qty), 'revenue', sum(o.amount_paise)) x
      from public.orders o join public.checkouts c on c.id = o.checkout_id join public.makers m on m.id = o.maker_id
      where c.payment_status = 'paid' and o.status <> 'refunded' and (o.created_at at time zone 'Asia/Kolkata')::date >= _from
      group by m.id, m.brand order by sum(o.amount_paise) desc limit 10) t), '[]'::jsonb));
end $$;

-- Who can call what -------------------------------------------------------------
do $$ declare f text; begin
  foreach f in array array['public.baksa_journal_list()', 'public.baksa_journal_story(text)', 'public.baksa_events_list()', 'public.baksa_dsdt_list()',
    'public.baksa_bea_log(text,jsonb)'] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
  foreach f in array array['public.baksa_admin_journal()', 'public.baksa_admin_save_story(uuid,text,text,text,text,text,uuid,text,boolean)', 'public.baksa_admin_delete_story(uuid)',
    'public.baksa_admin_events()', 'public.baksa_admin_save_event(uuid,text,text,text,date,text,text,text,text[],text,text,text,boolean)', 'public.baksa_admin_delete_event(uuid)',
    'public.baksa_admin_dsdt()', 'public.baksa_admin_save_dsdt(uuid,text,text,text,text,text,text,text,text,text,text,text,text,integer,boolean)', 'public.baksa_admin_delete_dsdt(uuid)',
    'public.baksa_admin_dev_requests()', 'public.baksa_admin_save_dev_request(uuid,text,text,text,text,text)', 'public.baksa_admin_bea()', 'public.baksa_admin_media()', 'public.baksa_admin_analytics(date)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;
