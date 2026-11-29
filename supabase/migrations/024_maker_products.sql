-- 024: makers list their own products (roadmap M.1–M.3).
-- * Photo storage: a public "maker-media" bucket. A maker can upload, replace or
--   delete files only inside their own shop's folder (<maker id>/...); images only,
--   up to 5 MB each. Anyone can view (they are product photos).
-- * Every product gets a web address (slug) from its name.
-- * A maker can change the stock of their own live product without sending it
--   back for review (stock is not part of the approved listing).
begin;

-- Photo storage ---------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('maker-media', 'maker-media', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "maker media: own folder upload" on storage.objects;
drop policy if exists "maker media: own folder change" on storage.objects;
drop policy if exists "maker media: own folder delete" on storage.objects;
drop policy if exists "maker media: public read" on storage.objects;
create policy "maker media: own folder upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'maker-media' and exists (
    select 1 from public.makers m where m.owner_user_id = auth.uid() and m.id::text = (storage.foldername(name))[1]));
create policy "maker media: own folder change" on storage.objects for update to authenticated
  using (bucket_id = 'maker-media' and exists (
    select 1 from public.makers m where m.owner_user_id = auth.uid() and m.id::text = (storage.foldername(name))[1]));
create policy "maker media: own folder delete" on storage.objects for delete to authenticated
  using (bucket_id = 'maker-media' and exists (
    select 1 from public.makers m where m.owner_user_id = auth.uid() and m.id::text = (storage.foldername(name))[1]));
create policy "maker media: public read" on storage.objects for select
  using (bucket_id = 'maker-media');

-- Web address for every product -------------------------------------------------
create or replace function public.baksa_product_slug() returns trigger
language plpgsql set search_path = public as $$
declare base text;
begin
  if new.slug is null or new.slug = '' then
    base := trim(both '-' from regexp_replace(lower(coalesce(new.name, 'piece')), '[^a-z0-9]+', '-', 'g'));
    if base = '' then base := 'piece'; end if;
    new.slug := left(base, 60) || '-' || left(replace(new.id::text, '-', ''), 6);
  end if;
  return new;
end $$;
drop trigger if exists products_slug on public.products;
create trigger products_slug before insert or update of name, slug on public.products
  for each row execute function public.baksa_product_slug();
-- Fill any missing addresses (the trigger names them). Marked as a trusted change so
-- the listing guard allows it on live products.
select set_config('baksa.trusted_call', 'on', true);
update public.products set slug = null where slug is null or slug = '';
select set_config('baksa.trusted_call', 'off', true);

-- Stock on a live product ----------------------------------------------------------
create or replace function public.baksa_maker_set_stock(_product uuid, _stock integer)
returns integer language plpgsql security definer set search_path = public as $$
declare p public.products;
begin
  select * into p from public.products where id = _product for update;
  if not found or not public.owns_maker(p.maker_id) then raise exception 'Not your product' using errcode = '42501'; end if;
  if _stock is null or _stock < 0 or _stock > 10000 then raise exception 'Stock must be between 0 and 10,000'; end if;
  perform set_config('baksa.trusted_call', 'on', true);
  update public.products set stock = _stock, updated_at = now() where id = p.id;
  return _stock;
end $$;
revoke all on function public.baksa_maker_set_stock(uuid, integer) from public, anon;
grant execute on function public.baksa_maker_set_stock(uuid, integer) to authenticated;

commit;
