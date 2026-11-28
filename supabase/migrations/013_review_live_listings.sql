-- 013: Record the five BT Verified checks for listings that are already live
-- (e.g. imported or seeded before reviews were recorded), so they can be
-- approved for sale. Apply after 012.
--
-- One entry point for the admin screen: a listing waiting in 'review' goes
-- through the existing review_product() unchanged; a 'live' listing without a
-- recorded approval gets the review recorded (it stays live). Asking for
-- changes on a live listing is not offered here: take it off sale instead.
begin;

create function public.baksa_admin_review_listing(_product uuid, _decision text, _gates jsonb, _note text default null)
returns text language plpgsql security definer set search_path = public as $$
declare p public.products;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  select * into p from public.products where id = _product;
  if not found then raise exception 'Product not found' using errcode = 'P0002'; end if;

  if p.status = 'review' then
    perform public.review_product(_product, _decision, _gates, _note);
    return case when _decision = 'approved' then 'approved' else 'changes' end;
  end if;

  if p.status <> 'live' then raise exception 'Only listings waiting for review or already live can be reviewed here'; end if;
  if _decision <> 'approved' then
    raise exception 'This listing is already live. To stop selling it, take it off sale instead';
  end if;
  if not p.maker_verified or not exists (select 1 from public.product_images where product_id = p.id) then
    raise exception 'Confirmed facts and photographs are required';
  end if;
  if not coalesce((_gates->>'gate1_handmade')::boolean, false) or not coalesce((_gates->>'gate1_material')::boolean, false)
     or not coalesce((_gates->>'gate2_photos')::boolean, false) or not coalesce((_gates->>'gate2_price')::boolean, false)
     or not coalesce((_gates->>'gate2_story')::boolean, false) then
    raise exception 'All five checks must pass';
  end if;
  insert into public.product_reviews(product_id, reviewer, decision, gate1_handmade, gate1_material, gate2_photos, gate2_price, gate2_story, note)
    values (p.id, auth.uid(), 'approved', true, true, true, true, true, coalesce(_note, 'Review recorded for an already-live listing'));
  return 'recorded';
end $$;
revoke all on function public.baksa_admin_review_listing(uuid, text, jsonb, text) from public, anon;
grant execute on function public.baksa_admin_review_listing(uuid, text, jsonb, text) to authenticated;
commit;
