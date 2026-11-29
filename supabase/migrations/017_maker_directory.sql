-- Maker directory (roadmap P.16/P.17, A.6): a category for each maker and one
-- editorial spotlight, chosen by the operator. A spotlight can be marked
-- sponsored, which the website then labels "Sponsored" (ASCI disclosure).
begin;

alter table public.makers
  add column category text check (category in ('home', 'textiles', 'food', 'wellness', 'jewellery')),
  add column spotlight boolean not null default false,
  add column spotlight_sponsored boolean not null default false;
-- At most one maker in the spotlight at a time.
create unique index makers_one_spotlight on public.makers (spotlight) where spotlight;

-- Makers may still edit their own story and photos, but never their own listing placement.
create function public.guard_maker_listing()
returns trigger language plpgsql set search_path = public as $$
begin
  if (new.category is distinct from old.category or new.spotlight is distinct from old.spotlight
      or new.spotlight_sponsored is distinct from old.spotlight_sponsored) and not public.is_admin() then
    raise exception 'Only Baksa can change a maker''s category or spotlight' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger makers_listing_guard before update on public.makers for each row execute function public.guard_maker_listing();

-- Operator: every maker with what the directory needs.
create function public.baksa_admin_maker_directory()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', m.id, 'brand', m.brand, 'founder', coalesce(m.display_name, ''), 'craft', m.craft,
      'city', coalesce(nullif(m.city, ''), m.state, ''), 'category', m.category,
      'published', m.published, 'spotlight', m.spotlight, 'sponsored', m.spotlight_sponsored,
      'hasPhoto', coalesce(m.hero_image_url, '') <> '', 'hasStory', coalesce(nullif(m.story, ''), m.bio, '') <> '',
      'liveProducts', (select count(*) from public.products p where p.maker_id = m.id and p.status = 'live'))
      order by m.brand)
    from public.makers m), '[]'::jsonb);
end $$;

-- Operator: set a maker's category, and put them in (or take them out of) the spotlight.
create function public.baksa_admin_set_maker_listing(_maker uuid, _category text, _spotlight boolean, _sponsored boolean)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  if _category is not null and _category not in ('home', 'textiles', 'food', 'wellness', 'jewellery') then
    raise exception 'Unknown category' using errcode = '22023';
  end if;
  if coalesce(_spotlight, false) then
    if not exists (select 1 from public.makers where id = _maker and published) then
      raise exception 'Only a published maker can be in the spotlight.' using errcode = 'P0001';
    end if;
    update public.makers set spotlight = false, spotlight_sponsored = false where spotlight and id <> _maker;
  end if;
  update public.makers
     set category = _category,
         spotlight = coalesce(_spotlight, false),
         spotlight_sponsored = coalesce(_spotlight, false) and coalesce(_sponsored, false)
   where id = _maker;
  if not found then raise exception 'That maker no longer exists.' using errcode = 'P0001'; end if;
end $$;

revoke all on function public.baksa_admin_maker_directory() from public, anon;
revoke all on function public.baksa_admin_set_maker_listing(uuid, text, boolean, boolean) from public, anon;
grant execute on function public.baksa_admin_maker_directory() to authenticated;
grant execute on function public.baksa_admin_set_maker_listing(uuid, text, boolean, boolean) to authenticated;

commit;
