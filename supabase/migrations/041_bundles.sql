-- 041: Bundles (bug #16).
-- A bundle is 2 to 6 live pieces from ONE maker, sold together at one price.
-- * Makers create bundles of their own pieces; the Baksa team reviews them first
--   (draft -> review -> live, or "changes" with a note). Admins can create a
--   bundle for any maker; theirs go live straight away (they are the reviewers).
-- * The bundle price must be below the pieces' full price, and at most 50% off.
-- * The MAKER funds the discount: at checkout the bundle price is shared across
--   its pieces in proportion to their full prices, and each order line is saved
--   at that share. Payouts and Baksa's commission work on those amounts exactly
--   as for any sale (no change to payouts).
-- * Editing a live bundle (by its maker) sends it back for review.
-- * Shoppers only ever see a bundle whose pieces are all on sale.
-- Checkout: baksa_sales_quote and baksa_sales_reserve now also accept
-- {"bundleId", "quantity"} lines. Product lines behave exactly as before.
begin;

create table if not exists public.baksa_bundles (
  id uuid primary key default gen_random_uuid(),
  maker_id uuid not null references public.makers(id) on delete cascade,
  slug text unique,
  name text not null check (char_length(name) between 3 and 80),
  blurb text not null default '' check (char_length(blurb) <= 400),
  price_paise integer not null check (price_paise > 0),
  status text not null default 'draft' check (status in ('draft', 'review', 'changes', 'live', 'paused')),
  review_note text not null default '',
  created_by uuid references auth.users(id),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.baksa_bundle_items (
  bundle_id uuid not null references public.baksa_bundles(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  qty integer not null default 1 check (qty between 1 and 10),
  primary key (bundle_id, product_id)
);
alter table public.baksa_bundles enable row level security;
alter table public.baksa_bundle_items enable row level security;
revoke all on public.baksa_bundles, public.baksa_bundle_items from public, anon, authenticated;

alter table public.orders add column if not exists bundle_id uuid references public.baksa_bundles(id) on delete set null;

-- One bundle as JSON (with its pieces). Internal.
create or replace function public.baksa_bundle_json(_b public.baksa_bundles)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', _b.id, 'slug', _b.slug, 'makerId', _b.maker_id, 'brand', (select brand from public.makers where id = _b.maker_id),
    'name', _b.name, 'blurb', _b.blurb, 'pricePaise', _b.price_paise, 'status', _b.status, 'reviewNote', _b.review_note,
    'updatedAt', _b.updated_at,
    'fullPaise', coalesce((select sum(p.price_paise::bigint * i.qty) from public.baksa_bundle_items i join public.products p on p.id = i.product_id where i.bundle_id = _b.id), 0),
    'onSale', not exists (select 1 from public.baksa_bundle_items i join public.products p on p.id = i.product_id
                          where i.bundle_id = _b.id and (p.status <> 'live' or p.stock < i.qty)),
    'items', coalesce((select jsonb_agg(jsonb_build_object('productId', p.id, 'slug', p.slug, 'name', p.name, 'qty', i.qty,
        'pricePaise', p.price_paise, 'status', p.status, 'stock', p.stock,
        'image', (select x.url from public.product_images x where x.product_id = p.id order by x.sort, x.id limit 1)) order by p.name)
      from public.baksa_bundle_items i join public.products p on p.id = i.product_id where i.bundle_id = _b.id), '[]'::jsonb));
$$;
revoke all on function public.baksa_bundle_json(public.baksa_bundles) from public, anon, authenticated;

-- Shoppers: live bundles whose maker is published and whose pieces are all on sale.
create or replace function public.baksa_public_bundles()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public.baksa_bundle_json(b) order by b.updated_at desc), '[]'::jsonb)
  from public.baksa_bundles b join public.makers m on m.id = b.maker_id and m.published
  where b.status = 'live'
    and (select count(*) from public.baksa_bundle_items i where i.bundle_id = b.id) >= 2
    and not exists (select 1 from public.baksa_bundle_items i join public.products p on p.id = i.product_id
                    where i.bundle_id = b.id and (p.status <> 'live' or p.stock < i.qty));
$$;
revoke all on function public.baksa_public_bundles() from public;
grant execute on function public.baksa_public_bundles() to anon, authenticated;

-- A maker's own bundles (or any maker's, for admins).
create or replace function public.baksa_maker_bundles(_maker uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (public.owns_maker(_maker) or public.is_admin()) then raise exception 'Not your shop' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(public.baksa_bundle_json(b) order by b.updated_at desc) from public.baksa_bundles b where b.maker_id = _maker), '[]'::jsonb);
end $$;
revoke all on function public.baksa_maker_bundles(uuid) from public, anon;
grant execute on function public.baksa_maker_bundles(uuid) to authenticated;

-- Admins: every bundle, those waiting for review first.
create or replace function public.baksa_admin_bundles()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(public.baksa_bundle_json(b) order by (b.status = 'review') desc, b.updated_at desc) from public.baksa_bundles b), '[]'::jsonb);
end $$;
revoke all on function public.baksa_admin_bundles() from public, anon;
grant execute on function public.baksa_admin_bundles() to authenticated;

-- Create (_id null) or change a bundle. _items: [{"productId", "qty"}]. _submit: send for review (makers) / publish (admins).
create or replace function public.baksa_bundle_save(_id uuid, _maker uuid, _name text, _blurb text, _price integer, _items jsonb, _submit boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare admin boolean := public.is_admin(); b public.baksa_bundles; whole bigint; n integer; bad integer; st text;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if _id is not null then
    select * into b from public.baksa_bundles where id = _id for update;
    if not found then raise exception 'Bundle not found' using errcode = 'P0002'; end if;
    _maker := b.maker_id;
  end if;
  if _maker is null or not (admin or public.owns_maker(_maker)) then raise exception 'Not your shop' using errcode = '42501'; end if;
  _name := trim(coalesce(_name, '')); _blurb := trim(coalesce(_blurb, ''));
  if char_length(_name) < 3 or char_length(_name) > 80 then raise exception 'Give the bundle a name (3 to 80 characters).' using errcode = 'P0001'; end if;
  if char_length(_blurb) > 400 then raise exception 'Keep the description under 400 characters.' using errcode = 'P0001'; end if;
  if _items is null or jsonb_typeof(_items) <> 'array' or exists (select 1 from jsonb_array_elements(_items) x
      where jsonb_typeof(x) <> 'object' or not (x ? 'productId') or coalesce(x->>'qty', '1') !~ '^([1-9]|10)$')
    then raise exception 'Choose the pieces and how many of each (1 to 10).' using errcode = 'P0001'; end if;
  select count(distinct (x->>'productId')::uuid) into n from jsonb_array_elements(_items) x;
  if n < 2 or n > 6 or n <> jsonb_array_length(_items) then raise exception 'A bundle has 2 to 6 different pieces.' using errcode = 'P0001'; end if;
  select count(*) into bad from jsonb_array_elements(_items) x left join public.products p on p.id = (x->>'productId')::uuid
    where p.id is null or p.maker_id <> _maker;
  if bad > 0 then raise exception 'All the pieces in a bundle must come from the same shop.' using errcode = 'P0001'; end if;
  select count(*) into bad from jsonb_array_elements(_items) x join public.products p on p.id = (x->>'productId')::uuid where p.status <> 'live';
  if bad > 0 then raise exception 'Only pieces that are already live can go in a bundle.' using errcode = 'P0001'; end if;
  select sum(p.price_paise::bigint * coalesce((x->>'qty')::int, 1)) into whole from jsonb_array_elements(_items) x join public.products p on p.id = (x->>'productId')::uuid;
  if _price is null or _price >= whole then raise exception 'The bundle price must be less than the pieces bought separately (%).', to_char(whole / 100.0, 'FM99,99,99,990') using errcode = 'P0001'; end if;
  if _price * 2 < whole then raise exception 'A bundle can be at most 50%% off.' using errcode = 'P0001'; end if;
  st := case when admin and _submit then 'live' when _submit then 'review' when _id is null then 'draft' when b.status = 'live' and not admin then 'review' else b.status end;
  if _id is null then
    insert into public.baksa_bundles(maker_id, name, blurb, price_paise, status, created_by, reviewed_by, reviewed_at)
      values (_maker, _name, _blurb, _price, st, auth.uid(), case when st = 'live' then auth.uid() end, case when st = 'live' then now() end) returning * into b;
    update public.baksa_bundles set slug = left(trim(both '-' from regexp_replace(lower(_name), '[^a-z0-9]+', '-', 'g')), 60) || '-' || left(replace(b.id::text, '-', ''), 6)
      where id = b.id returning * into b;
  else
    update public.baksa_bundles set name = _name, blurb = _blurb, price_paise = _price, status = st, updated_at = now(),
      review_note = case when st = 'review' then '' else review_note end,
      reviewed_by = case when st = 'live' and admin then auth.uid() else reviewed_by end,
      reviewed_at = case when st = 'live' and admin then now() else reviewed_at end
      where id = _id returning * into b;
    delete from public.baksa_bundle_items where bundle_id = b.id;
  end if;
  insert into public.baksa_bundle_items(bundle_id, product_id, qty)
    select b.id, (x->>'productId')::uuid, coalesce((x->>'qty')::int, 1) from jsonb_array_elements(_items) x;
  return public.baksa_bundle_json(b);
end $$;
revoke all on function public.baksa_bundle_save(uuid, uuid, text, text, integer, jsonb, boolean) from public, anon;
grant execute on function public.baksa_bundle_save(uuid, uuid, text, text, integer, jsonb, boolean) to authenticated;

-- Admin review: approve (live) or send back with a note.
create or replace function public.baksa_bundle_review(_id uuid, _approve boolean, _note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.baksa_bundles;
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if not _approve and char_length(trim(coalesce(_note, ''))) < 3 then raise exception 'Tell the maker what to change.' using errcode = 'P0001'; end if;
  update public.baksa_bundles set status = case when _approve then 'live' else 'changes' end,
    review_note = case when _approve then '' else trim(_note) end, reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
    where id = _id returning * into b;
  if not found then raise exception 'Bundle not found' using errcode = 'P0002'; end if;
  return public.baksa_bundle_json(b);
end $$;
revoke all on function public.baksa_bundle_review(uuid, boolean, text) from public, anon;
grant execute on function public.baksa_bundle_review(uuid, boolean, text) to authenticated;

-- Pause or restart a live bundle (its maker or an admin). Restarting goes live again only if it was live before.
create or replace function public.baksa_bundle_pause(_id uuid, _paused boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.baksa_bundles;
begin
  select * into b from public.baksa_bundles where id = _id for update;
  if not found then raise exception 'Bundle not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not (public.is_admin() or public.owns_maker(b.maker_id)) then raise exception 'Not your shop' using errcode = '42501'; end if;
  if _paused and b.status <> 'live' then raise exception 'Only a live bundle can be paused.' using errcode = 'P0001'; end if;
  if not _paused and b.status <> 'paused' then raise exception 'This bundle isn''t paused.' using errcode = 'P0001'; end if;
  update public.baksa_bundles set status = case when _paused then 'paused' else 'live' end, updated_at = now() where id = _id returning * into b;
  return public.baksa_bundle_json(b);
end $$;
revoke all on function public.baksa_bundle_pause(uuid, boolean) from public, anon;
grant execute on function public.baksa_bundle_pause(uuid, boolean) to authenticated;

create or replace function public.baksa_bundle_delete(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b public.baksa_bundles;
begin
  select * into b from public.baksa_bundles where id = _id;
  if not found then raise exception 'Bundle not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not (public.is_admin() or public.owns_maker(b.maker_id)) then raise exception 'Not your shop' using errcode = '42501'; end if;
  delete from public.baksa_bundles where id = _id; -- past orders keep their lines (bundle_id becomes empty)
end $$;
revoke all on function public.baksa_bundle_delete(uuid) from public, anon;
grant execute on function public.baksa_bundle_delete(uuid) to authenticated;

-- Checkout ----------------------------------------------------------------------
-- Same checks as 008 for every piece (approved listing, stock, delivery state),
-- counted across product lines and bundles together. Bundle lines are priced at
-- the bundle price, shared across its pieces by full price (rounded; the last
-- piece takes the rounding so the shares add up exactly).
create or replace function public.baksa_sales_quote(_lines jsonb,_address uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare a public.addresses; s public.baksa_sales_policy; p public.products; m public.makers; b public.baksa_bundles;
  l record; it record; items bigint:=0; ship bigint; result jsonb:='[]'::jsonb; whole bigint; given bigint; share bigint; k integer; n integer;
begin
  if auth.uid() is null or not exists(select 1 from auth.users where id=auth.uid()
    and (email_confirmed_at is not null or phone_confirmed_at is not null))
    then raise exception 'Verified account required' using errcode='42501'; end if;
  select * into a from public.addresses where id=_address and user_id=auth.uid();
  if not found then raise exception 'Choose your own saved delivery address' using errcode='42501'; end if;
  select * into s from public.baksa_sales_policy where id;
  if not found or s.shipping_fee_paise is null then raise exception 'Owner must confirm shipping settings' using errcode='55000'; end if;
  if _lines is null or jsonb_typeof(_lines)<>'array' then raise exception 'Invalid bag'; end if;
  if jsonb_array_length(_lines) not between 1 and 50 then raise exception 'Invalid bag'; end if;
  if exists(select 1 from jsonb_array_elements(_lines) x where
    jsonb_typeof(x)<>'object' or jsonb_typeof(x->'quantity') is distinct from 'number'
    or coalesce(x->>'quantity','') !~ '^[1-9][0-9]?$'
    or (x ? 'productId') = (x ? 'bundleId') or (x-'productId'-'bundleId'-'quantity')<>'{}'::jsonb)
    then raise exception 'Send product references and whole quantities only'; end if;
  if exists(select 1 from jsonb_array_elements(_lines) x where x ? 'bundleId' and not exists(
      select 1 from public.baksa_bundles bb where bb.id=(x->>'bundleId')::uuid and bb.status='live'
        and (select count(*) from public.baksa_bundle_items i where i.bundle_id=bb.id)>=2))
    then raise exception 'This bundle is no longer available' using errcode='BK409'; end if;
  -- Every piece, counted across product lines and bundles.
  for l in with req as (
      select (x->>'productId')::uuid id,(x->>'quantity')::integer q from jsonb_array_elements(_lines) x where x ? 'productId'
      union all
      select i.product_id,(x->>'quantity')::integer*i.qty from jsonb_array_elements(_lines) x
        join public.baksa_bundle_items i on i.bundle_id=(x->>'bundleId')::uuid where x ? 'bundleId')
    select id,sum(q)::integer qty from req group by id order by id loop
    if l.qty not between 1 and 50 then raise exception 'Maximum 50 of a product'; end if;
    select * into p from public.products where id=l.id;
    if not found then raise exception 'Product not available' using errcode='BK409'; end if;
    select * into m from public.makers where id=p.maker_id;
    if p.status<>'live' or not m.published or not p.maker_verified or not exists(
      select 1 from public.baksa_sales_approvals ap where ap.product_id=p.id
        and ap.snapshot=public.baksa_sales_snapshot(p.id)
    ) then raise exception 'Product facts and price are not approved for sales' using errcode='BK409'; end if;
    if p.stock<l.qty then raise exception 'Insufficient confirmed stock' using errcode='BK409'; end if;
    if not m.gst_registered and (m.state is null or m.state<>a.state)
      then raise exception 'Delivery state is not eligible' using errcode='BK409'; end if;
  end loop;
  -- Pieces bought on their own: full price, exactly as before.
  for l in select (x->>'productId')::uuid id,sum((x->>'quantity')::integer)::integer qty
    from jsonb_array_elements(_lines) x where x ? 'productId' group by 1 order by 1 loop
    select * into p from public.products where id=l.id;
    items:=items+p.price_paise::bigint*l.qty;
    result:=result||jsonb_build_array(jsonb_build_object('productId',p.id,'makerId',p.maker_id,'name',p.name,
      'quantity',l.qty,'unitPricePaise',p.price_paise,'amountPaise',p.price_paise::bigint*l.qty));
  end loop;
  -- Bundles: the bundle price shared across its pieces.
  for l in select (x->>'bundleId')::uuid id,sum((x->>'quantity')::integer)::integer qty
    from jsonb_array_elements(_lines) x where x ? 'bundleId' group by 1 order by 1 loop
    select * into b from public.baksa_bundles where id=l.id;
    select sum(pp.price_paise::bigint*i.qty),count(*) into whole,n from public.baksa_bundle_items i join public.products pp on pp.id=i.product_id where i.bundle_id=b.id;
    given:=0; k:=0;
    for it in select i.product_id,i.qty,pp.price_paise,pp.name,pp.maker_id from public.baksa_bundle_items i
      join public.products pp on pp.id=i.product_id where i.bundle_id=b.id order by i.product_id loop
      k:=k+1;
      share:=case when k=n then b.price_paise-given else round(b.price_paise::numeric*it.price_paise*it.qty/whole)::bigint end;
      given:=given+share;
      items:=items+share*l.qty;
      result:=result||jsonb_build_array(jsonb_build_object('productId',it.product_id,'makerId',it.maker_id,'name',it.name,
        'quantity',it.qty*l.qty,'unitPricePaise',(share*l.qty)/(it.qty*l.qty),'amountPaise',share*l.qty,
        'bundleId',b.id,'bundleName',b.name));
    end loop;
  end loop;
  ship:=case when items>=s.free_shipping_over_paise then 0 else s.shipping_fee_paise end;
  if items+ship>1000000000 then raise exception 'Order exceeds launch limit'; end if;
  return jsonb_build_object('lines',result,'itemsPaise',items,'shippingPaise',ship,'totalPaise',items+ship);
end $$;
revoke all on function public.baksa_sales_quote(jsonb,uuid) from public,anon;
grant execute on function public.baksa_sales_quote(jsonb,uuid) to authenticated;

create or replace function public.baksa_sales_reserve(_lines jsonb,_address uuid,_key uuid,_gift_note text default '')
returns jsonb language plpgsql security definer set search_path=public as $$
declare previous public.baksa_sales_reservations; q jsonb; payload jsonb; a public.addresses;
  cid uuid; l record; p public.products; m public.makers; financial jsonb; expired record;
begin
  if auth.uid() is null or _key is null then raise exception 'Verified identity and request key required' using errcode='42501'; end if;
  if not coalesce((select reservations_enabled from public.baksa_sales_policy where id),false)
    then raise exception 'Development reservations are disabled' using errcode='55000'; end if;
  if length(coalesce(_gift_note,''))>1000 then raise exception 'Gift note is too long'; end if;
  perform pg_advisory_xact_lock(824631);
  payload:=jsonb_build_object('lines',_lines,'addressId',_address,'giftNote',coalesce(_gift_note,''));
  select * into previous from public.baksa_sales_reservations where user_id=auth.uid() and idempotency_key=_key;
  if found then
    if previous.request<>payload then raise exception 'Request key already used for different contents' using errcode='BK409'; end if;
    if previous.inventory_state='reserved' and previous.expires_at<=now()
      and (select payment_status from public.checkouts where id=previous.checkout_id) in ('pending','failed') then
      perform public.baksa_sales_release(previous.checkout_id);
      previous.inventory_state:='released';
    end if;
    return jsonb_build_object('checkoutId',previous.checkout_id,'state',previous.inventory_state,
      'expiresAt',previous.expires_at,'paymentStatus',(select payment_status from public.checkouts where id=previous.checkout_id));
  end if;
  for expired in select r.checkout_id from public.baksa_sales_reservations r
    join public.checkouts c on c.id=r.checkout_id where r.inventory_state='reserved'
      and r.expires_at<=now() and c.payment_status in ('pending','failed') order by r.checkout_id loop
    perform public.baksa_sales_release(expired.checkout_id);
  end loop;
  if exists(select 1 from public.baksa_sales_reservations r join public.checkouts c on c.id=r.checkout_id
    where r.user_id=auth.uid() and r.inventory_state='reserved' and c.payment_status='pending')
    then raise exception 'Finish or cancel your previous checkout first' using errcode='BK409'; end if;
  -- Lock before calculating: competing requests re-read stock after the lock (pieces in bundles too).
  perform locked_product.id from public.products locked_product where locked_product.id in (
    select (x->>'productId')::uuid from jsonb_array_elements(_lines) x where x ? 'productId'
    union select i.product_id from jsonb_array_elements(_lines) x join public.baksa_bundle_items i
      on x ? 'bundleId' and i.bundle_id=(x->>'bundleId')::uuid
  ) order by locked_product.id for update;
  perform locked_maker.id from public.makers locked_maker where locked_maker.id in (
    select maker_id from public.products where id in (
      select (x->>'productId')::uuid from jsonb_array_elements(_lines) x where x ? 'productId'
      union select i.product_id from jsonb_array_elements(_lines) x join public.baksa_bundle_items i
        on x ? 'bundleId' and i.bundle_id=(x->>'bundleId')::uuid)
  ) order by locked_maker.id for share;
  perform 1 from public.addresses where id=_address and user_id=auth.uid() for share;
  q:=public.baksa_sales_quote(_lines,_address);
  select * into a from public.addresses where id=_address and user_id=auth.uid();
  select to_jsonb(s) into financial from public.settings s where id;
  if financial is null then raise exception 'Financial settings are missing'; end if;
  insert into public.checkouts(user_id,address_id,items_paise,shipping_paise,total_paise,payment_method,gift_note)
    values(auth.uid(),a.id,(q->>'itemsPaise')::integer,(q->>'shippingPaise')::integer,
      (q->>'totalPaise')::integer,'card',nullif(_gift_note,'')) returning id into cid;
  insert into public.baksa_sales_reservations(checkout_id,user_id,idempotency_key,request,address_snapshot,financial_snapshot)
    values(cid,auth.uid(),_key,payload,to_jsonb(a),financial);
  perform set_config('baksa.trusted_call','on',true);
  for l in select * from jsonb_to_recordset(q->'lines') as x("productId" uuid,"quantity" integer,"unitPricePaise" integer,"amountPaise" bigint,"bundleId" uuid) loop
    select * into p from public.products where id=l."productId";
    select * into m from public.makers where id=p.maker_id;
    update public.products set stock=stock-l.quantity where id=p.id;
    insert into public.orders(checkout_id,buyer_id,maker_id,product_id,qty,unit_price_paise,amount_paise,gst_pct,maker_gst_registered,ship_state,bundle_id)
      values(cid,auth.uid(),p.maker_id,p.id,l.quantity,l."unitPricePaise",l."amountPaise",
        case when m.gst_registered then p.gst_pct else 0 end,m.gst_registered,a.state,l."bundleId");
  end loop;
  return jsonb_build_object('checkoutId',cid,'state','reserved','expiresAt',now()+interval '15 minutes','paymentStatus','pending');
end $$;
revoke all on function public.baksa_sales_reserve(jsonb,uuid,uuid,text) from public,anon;
grant execute on function public.baksa_sales_reserve(jsonb,uuid,uuid,text) to authenticated;

commit;
