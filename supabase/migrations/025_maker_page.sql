-- 025: "My maker page" (roadmap M.5).
-- A maker edits a private draft of their public page and sends it for review;
-- the Baksa team approves it (the draft becomes the public page) or asks for
-- changes with a note. Buyers only ever see approved words and photos.
-- Also: the year they started and up to six workshop photos.
begin;

alter table public.makers
  add column if not exists started_year smallint,
  add column if not exists workshop_images text[] not null default '{}',
  add column if not exists page_draft jsonb,
  add column if not exists page_submitted_at timestamptz,
  add column if not exists page_review_note text;
do $$ begin
  alter table public.makers add constraint makers_started_year_check check (started_year is null or started_year between 1900 and 2100);
  alter table public.makers add constraint makers_workshop_images_check check (coalesce(array_length(workshop_images, 1), 0) <= 6);
exception when duplicate_object then null; end $$;

-- The fields a maker may propose, with their limits. Anything else is refused.
create or replace function public.baksa_page_draft_valid(_d jsonb) returns boolean
language sql immutable as $$
  select jsonb_typeof(_d) = 'object'
    and not exists (select 1 from jsonb_object_keys(_d) k where k not in
      ('displayName', 'city', 'craft', 'tagline', 'story', 'instagram', 'portrait', 'startedYear', 'workshopImages'))
    and length(coalesce(_d->>'displayName', '')) <= 120 and length(coalesce(_d->>'city', '')) <= 100
    and length(coalesce(_d->>'craft', '')) <= 120 and length(coalesce(_d->>'tagline', '')) <= 200
    and length(coalesce(_d->>'story', '')) <= 5000 and length(coalesce(_d->>'instagram', '')) <= 60
    and length(coalesce(_d->>'portrait', '')) <= 500
    and (_d->'startedYear' is null or jsonb_typeof(_d->'startedYear') = 'null'
         or (jsonb_typeof(_d->'startedYear') = 'number' and (_d->>'startedYear')::numeric between 1900 and 2100))
    and (_d->'workshopImages' is null or (jsonb_typeof(_d->'workshopImages') = 'array' and jsonb_array_length(_d->'workshopImages') <= 6))
$$;

-- Maker: save the draft, optionally sending it for review.
create or replace function public.baksa_maker_page_save(_draft jsonb, _submit boolean)
returns text language plpgsql security definer set search_path = public as $$
declare m public.makers;
begin
  select * into m from public.makers where owner_user_id = auth.uid() for update;
  if not found then raise exception 'No maker shop is linked to this account' using errcode = '42501'; end if;
  if not public.baksa_page_draft_valid(_draft) then raise exception 'Some of the page details are too long or not allowed'; end if;
  if coalesce(_submit, false) and (length(trim(coalesce(_draft->>'tagline', ''))) = 0 or length(trim(coalesce(_draft->>'story', ''))) < 80) then
    raise exception 'Add your one line and a story of a few sentences before sending it for review';
  end if;
  update public.makers set page_draft = _draft,
    page_submitted_at = case when coalesce(_submit, false) then now() else null end,
    page_review_note = case when coalesce(_submit, false) then null else page_review_note end
  where id = m.id;
  return case when coalesce(_submit, false) then 'submitted' else 'saved' end;
end $$;
revoke all on function public.baksa_maker_page_save(jsonb, boolean) from public, anon;
grant execute on function public.baksa_maker_page_save(jsonb, boolean) to authenticated;

-- Admin: page changes waiting for review.
create or replace function public.baksa_admin_page_reviews()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id', m.id, 'brand', m.brand, 'published', m.published, 'submittedAt', m.page_submitted_at, 'draft', m.page_draft,
    'current', jsonb_build_object('displayName', coalesce(m.display_name, ''), 'city', coalesce(m.city, ''), 'craft', coalesce(m.craft, ''),
      'tagline', coalesce(m.tagline, ''), 'story', coalesce(m.story, ''), 'instagram', coalesce(m.instagram, ''),
      'portrait', coalesce(m.hero_image_url, ''), 'startedYear', m.started_year, 'workshopImages', to_jsonb(m.workshop_images))
  ) order by m.page_submitted_at)
  from public.makers m where m.page_submitted_at is not null and m.page_draft is not null), '[]'::jsonb);
end $$;
revoke all on function public.baksa_admin_page_reviews() from public, anon;
grant execute on function public.baksa_admin_page_reviews() to authenticated;

-- Admin: approve (the draft becomes the public page) or ask for changes.
create or replace function public.baksa_admin_page_review(_maker uuid, _decision text, _note text)
returns text language plpgsql security definer set search_path = public as $$
declare m public.makers; d jsonb;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  select * into m from public.makers where id = _maker for update;
  if not found then raise exception 'Maker not found' using errcode = 'P0002'; end if;
  if m.page_submitted_at is null or m.page_draft is null then raise exception 'There are no page changes waiting for review'; end if;
  if _decision = 'changes' then
    if length(trim(coalesce(_note, ''))) = 0 then raise exception 'Tell the maker what to change'; end if;
    update public.makers set page_submitted_at = null, page_review_note = left(trim(_note), 1000) where id = m.id;
    return 'changes';
  elsif _decision <> 'approved' then raise exception 'Unknown decision';
  end if;
  d := m.page_draft;
  update public.makers set
    display_name = nullif(trim(coalesce(d->>'displayName', '')), ''), city = nullif(trim(coalesce(d->>'city', '')), ''),
    craft = coalesce(nullif(trim(coalesce(d->>'craft', '')), ''), craft), tagline = nullif(trim(coalesce(d->>'tagline', '')), ''),
    story = nullif(trim(coalesce(d->>'story', '')), ''), instagram = nullif(trim(coalesce(d->>'instagram', '')), ''),
    hero_image_url = nullif(trim(coalesce(d->>'portrait', '')), ''),
    started_year = case when jsonb_typeof(d->'startedYear') = 'number' then (d->>'startedYear')::smallint else null end,
    workshop_images = coalesce(array(select jsonb_array_elements_text(coalesce(d->'workshopImages', '[]'::jsonb))), '{}'),
    page_draft = null, page_submitted_at = null, page_review_note = null
  where id = m.id;
  return 'approved';
end $$;
revoke all on function public.baksa_admin_page_review(uuid, text, text) from public, anon;
grant execute on function public.baksa_admin_page_review(uuid, text, text) to authenticated;

-- Public page text and photos change only through review: makers can no longer
-- update their shop row directly (every maker change goes through the functions above).
revoke update on public.makers from authenticated;

commit;
