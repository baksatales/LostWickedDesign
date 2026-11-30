-- 030: Baksa team controls for each maker shop (roadmap A.6).
-- * Live or hidden: a hidden shop disappears from the shop and Makers pages and
--   checkout refuses its pieces (both already check makers.published).
-- * Verified badge (makers.trusted), shown to customers.
-- * Shop name: makers can't rename their shop themselves; the team fixes it here.
-- * GST registration, GSTIN and state: makers can't change tax details
--   themselves, so the team does it here (invoices and GST depend on them).
-- The directory also returns these, so the Makers screen shows them.
begin;

create or replace function public.baksa_admin_update_maker(_maker uuid, _published boolean, _trusted boolean,
  _gst_registered boolean, _gstin text, _state text, _brand text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g text := nullif(upper(trim(coalesce(_gstin, ''))), ''); st text := nullif(trim(coalesce(_state, '')), ''); br text := regexp_replace(trim(coalesce(_brand, '')), '\s+', ' ', 'g'); m public.makers;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  select * into m from public.makers where id = _maker for update;
  if not found then raise exception 'Maker not found' using errcode = 'P0002'; end if;
  if st is null then raise exception 'Choose the state the maker ships from'; end if;
  if br = '' then br := m.brand; end if;
  if length(br) < 2 or length(br) > 60 then raise exception 'Keep the shop name between 2 and 60 characters'; end if;
  if exists (select 1 from public.makers o where o.id <> _maker and lower(o.brand) = lower(br)) then raise exception 'Another shop already uses that name'; end if;
  if coalesce(_gst_registered, false) and (g is null or g !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$') then
    raise exception 'Enter the 15-character GSTIN, like 07ABCDE1234F1Z5';
  end if;
  if coalesce(_published, false) and not m.published and not exists (select 1 from public.products p where p.maker_id = _maker and p.status = 'live') then
    raise exception 'This shop has no live products yet. Approve a product first, then put the shop live';
  end if;
  update public.makers set brand = br, published = coalesce(_published, published), trusted = coalesce(_trusted, trusted),
    gst_registered = coalesce(_gst_registered, false), gstin = case when coalesce(_gst_registered, false) then g else null end, state = st
  where id = _maker;
  return jsonb_build_object('id', _maker, 'published', coalesce(_published, m.published));
end $$;
revoke all on function public.baksa_admin_update_maker(uuid, boolean, boolean, boolean, text, text, text) from public, anon;
grant execute on function public.baksa_admin_update_maker(uuid, boolean, boolean, boolean, text, text, text) to authenticated;

create or replace function public.baksa_admin_maker_directory()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', m.id, 'brand', m.brand, 'founder', coalesce(m.display_name, ''), 'craft', m.craft,
      'city', coalesce(nullif(m.city, ''), m.state, ''), 'category', m.category,
      'published', m.published, 'spotlight', m.spotlight, 'sponsored', m.spotlight_sponsored,
      'hasPhoto', coalesce(m.hero_image_url, '') <> '', 'hasStory', coalesce(nullif(m.story, ''), m.bio, '') <> '',
      'liveProducts', (select count(*) from public.products p where p.maker_id = m.id and p.status = 'live'),
      'trusted', m.trusted, 'gstRegistered', m.gst_registered, 'gstin', coalesce(m.gstin, ''), 'state', coalesce(m.state, ''),
      'email', coalesce((select email from auth.users u where u.id = m.owner_user_id), ''))
      order by m.brand)
    from public.makers m), '[]'::jsonb);
end $$;

commit;
