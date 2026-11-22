-- Additive hardening after supplied 001_schema, 002_security and 003_logic.
-- Do NOT apply 004_seed.sql to live data: its claims, prices and stock are unverified.
-- Run on a NEW DEVELOPMENT Supabase project after review. Never use the local auth stub.
-- This migration does not enable payments or payouts.
begin;

alter table public.vendor_applications
  add column if not exists applicant_user_id uuid references auth.users(id);
create unique index if not exists one_maker_per_owner
  on public.makers(owner_user_id) where owner_user_id is not null;

-- No auto-linking to accounts based on a phone string submitted in a public form.
drop trigger if exists on_auth_user_link_maker on auth.users;
drop policy if exists "anyone can apply" on public.vendor_applications;
create policy "verified applicant submits own application"
  on public.vendor_applications for insert to authenticated
  with check (
    applicant_user_id = auth.uid() and status = 'pending'
    and maker_id is null and admin_note is null
  );
create policy "applicant reads own application"
  on public.vendor_applications for select to authenticated
  using (applicant_user_id = auth.uid());

-- Never expose private course video paths through the public courses row.
revoke select on public.courses from anon, authenticated;
grant select (id,title,creator_label,maker_id,format,price_paise,gst_pct,seats,
  schedule_text,description,tagmango_url,published,created_at)
  on public.courses to anon, authenticated;

-- Contact fields are private; public insert is restricted to the inquiry-shaped columns.
revoke insert on public.corporate_enquiries from anon, authenticated;
grant insert (id,ref,purpose,quantity,budget_per_gift_paise,needed_by,contact_name,
  company,reach,customisation,delivery_cities,reference_link,attachment_paths,message,stage)
  on public.corporate_enquiries to anon, authenticated;

-- Do not permit direct client creation of trust or approval fields.
revoke insert, update on public.products from anon, authenticated;
grant insert (maker_id,name,slug,price_paise,gst_pct,stock,made_to_order,dispatch_days,
  material,technique,size,story,feels,occasions,recipients,corporate_ok,status,maker_verified)
  on public.products to authenticated;
grant update (name,slug,price_paise,gst_pct,stock,made_to_order,dispatch_days,
  material,technique,size,story,feels,occasions,recipients,corporate_ok,maker_verified)
  on public.products to authenticated;
revoke update on public.product_images from anon, authenticated;
revoke insert, delete on public.product_images from anon, authenticated;

-- Review-sensitive content cannot change under an open review or published listing.
-- This conservative first build intentionally disables trusted-maker auto-publication.
create or replace function public.guard_maker_columns()
returns trigger language plpgsql set search_path = public as $$
begin
  if public.is_admin() or current_setting('baksa.trusted_call', true) = 'on' then return new; end if;
  if tg_table_name = 'products' then
    if old.status not in ('draft','changes') then
      raise exception 'Only a private draft or a listing with requested changes can be edited';
    end if;
    if new.maker_id is distinct from old.maker_id
      or new.status is distinct from old.status
      or new.spot_check is distinct from old.spot_check
      or new.review_note is distinct from old.review_note
      or new.review_reason is distinct from old.review_reason
      or new.in_bt_edit is distinct from old.in_bt_edit
      or new.published_at is distinct from old.published_at
      or new.submitted_at is distinct from old.submitted_at then
      raise exception 'Use the approved listing workflow';
    end if;
    new.updated_at := now();
  elsif tg_table_name = 'makers' then
    if new.trusted is distinct from old.trusted or new.approved_count is distinct from old.approved_count
      or new.published is distinct from old.published or new.gst_registered is distinct from old.gst_registered
      or new.gstin is distinct from old.gstin or new.state is distinct from old.state
      or new.owner_user_id is distinct from old.owner_user_id then
      raise exception 'Only Baksa can change ownership, publication, trust or tax details';
    end if;
  end if;
  return new;
end $$;

create or replace function public.submit_product(_product uuid)
returns public.product_status language plpgsql security definer set search_path = public as $$
declare p public.products;
begin
  select * into p from public.products where id = _product for update;
  if not found or not public.owns_maker(p.maker_id) then raise exception 'Not your product'; end if;
  if p.status not in ('draft','changes') then raise exception 'This listing is already submitted'; end if;
  if not p.maker_verified then raise exception 'Confirm the product facts first'; end if;
  if length(trim(coalesce(p.name,''))) = 0
    or length(trim(coalesce(p.material,''))) = 0
    or length(trim(coalesce(p.story,''))) = 0 then raise exception 'Complete the product facts'; end if;
  if not exists (select 1 from public.product_images where product_id = p.id) then
    raise exception 'Add a product photograph before submitting';
  end if;
  perform set_config('baksa.trusted_call','on',true);
  update public.products set status='review',submitted_at=now(),review_reason='Submitted for editorial review'
    where id=p.id;
  return 'review'::public.product_status;
end $$;

create or replace function public.review_product(_product uuid,_decision text,_gates jsonb default '{}',_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare p public.products;
begin
  if not public.is_admin() then raise exception 'Administrators only'; end if;
  select * into p from public.products where id=_product for update;
  if not found or p.status <> 'review' then raise exception 'This product is not awaiting review'; end if;
  if _decision not in ('approved','changes') then raise exception 'Unknown review decision'; end if;
  if _decision='approved' then
    if not p.maker_verified or not exists(select 1 from public.product_images where product_id=p.id) then
      raise exception 'Confirmed facts and photographs are required';
    end if;
    if not coalesce((_gates->>'gate1_handmade')::boolean,false)
      or not coalesce((_gates->>'gate1_material')::boolean,false)
      or not coalesce((_gates->>'gate2_photos')::boolean,false)
      or not coalesce((_gates->>'gate2_price')::boolean,false)
      or not coalesce((_gates->>'gate2_story')::boolean,false) then raise exception 'All five checks must pass'; end if;
    perform set_config('baksa.trusted_call','on',true);
    update public.products set status='live',published_at=now(),review_note=null,review_reason=null where id=p.id;
    update public.makers set approved_count=approved_count+1,published=true where id=p.maker_id;
  else
    if length(trim(coalesce(_note,'')))=0 then raise exception 'Explain the requested changes'; end if;
    perform set_config('baksa.trusted_call','on',true);
    update public.products set status='changes',review_note=_note,spot_check=false where id=p.id;
  end if;
  insert into public.product_reviews(product_id,reviewer,decision,gate1_handmade,gate1_material,gate2_photos,gate2_price,gate2_story,note)
    values(p.id,auth.uid(),_decision,(_gates->>'gate1_handmade')::boolean,(_gates->>'gate1_material')::boolean,
      (_gates->>'gate2_photos')::boolean,(_gates->>'gate2_price')::boolean,(_gates->>'gate2_story')::boolean,_note);
  insert into public.notifications(maker_id,text) values(p.maker_id,
    case when _decision='approved' then 'Your listing has been approved.' else 'Your listing needs changes: '||_note end);
end $$;

create or replace function public.approve_application(_app uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare a public.vendor_applications; mid uuid;
begin
  if not public.is_admin() then raise exception 'Administrators only'; end if;
  select * into a from public.vendor_applications where id=_app for update;
  if not found then raise exception 'Application not found'; end if;
  if a.status='approved' and a.maker_id is not null then return a.maker_id; end if;
  if a.status not in ('pending','call') then raise exception 'This application cannot be approved'; end if;
  if a.applicant_user_id is null or not exists (
    select 1 from auth.users where id=a.applicant_user_id and (email_confirmed_at is not null or phone_confirmed_at is not null)
  ) then raise exception 'The applicant must have a verified account'; end if;
  if exists(select 1 from public.makers where owner_user_id=a.applicant_user_id) then
    raise exception 'A maker shop is already linked to this applicant';
  end if;
  insert into public.makers(owner_user_id,brand,display_name,craft,city,state,gst_registered,gstin,published,trusted)
    values(a.applicant_user_id,a.brand,a.contact_name,a.craft,a.city,a.state,a.gst_registered,a.gstin,false,false)
    returning id into mid;
  update public.vendor_applications set status='approved',maker_id=mid where id=a.id;
  insert into public.user_roles(user_id,role) values(a.applicant_user_id,'maker') on conflict do nothing;
  return mid;
end $$;

-- PostgreSQL grants EXECUTE to PUBLIC by default: a grant to service_role alone
-- does NOT revoke that. Disable all financial and unfinished privileged endpoints.
revoke execute on function public.confirm_checkout(uuid,text) from public, anon, authenticated, service_role;
revoke execute on function public.settle_maker(uuid,date,text) from public, anon, authenticated, service_role;
revoke execute on function public.upcoming_payouts(uuid) from public, anon, authenticated;
revoke execute on function public.maker_update_order(uuid,public.order_status,text,text,text) from public, anon, authenticated;
revoke execute on function public.admin_update_order(uuid,public.order_status,text) from public, anon, authenticated;
revoke execute on function public.link_new_user_to_maker() from public, anon, authenticated;
revoke execute on function public.send_enquiry_to_makers(uuid,uuid[]) from public, anon, authenticated;
revoke execute on function public.approve_proposal(uuid) from public, anon, authenticated;
revoke execute on function public.submit_product(uuid) from public, anon;
revoke execute on function public.review_product(uuid,text,jsonb,text) from public, anon;
revoke execute on function public.approve_application(uuid) from public, anon;
grant execute on function public.submit_product(uuid),public.review_product(uuid,text,jsonb,text),public.approve_application(uuid) to authenticated;

-- Publication status exposed only after this whole transaction succeeds.
create or replace function public.baksa_security_revision() returns integer
language sql stable set search_path=public as $$ select 1 $$;
grant execute on function public.baksa_security_revision() to anon,authenticated;
commit;
-- Reviewed additive development migration. Requires supplied 001/002/003 and reviewed 005.
-- No seed data, payments, payouts or public admin privileges.
begin;

create table if not exists public.site_content (
  id boolean primary key default true check (id),
  draft jsonb,
  published jsonb,
  revision integer not null default 0,
  published_revision integer not null default 0,
  updated_at timestamptz not null default now(),
  edited_by uuid references auth.users(id)
);
create table if not exists public.site_versions (
  id bigint generated always as identity primary key,
  document jsonb not null,
  published_at timestamptz not null default now(),
  published_by uuid references auth.users(id)
);
alter table public.site_content enable row level security;
alter table public.site_versions enable row level security;
revoke all on public.site_content, public.site_versions from anon, authenticated;
grant select on public.site_content, public.site_versions to authenticated;
create policy "team reads editorial state" on public.site_content for select to authenticated using (public.is_admin());
create policy "team reads editorial history" on public.site_versions for select to authenticated using (public.is_admin());

-- Public visitors can only see the published document, never the draft or history.
create or replace function public.baksa_published_site()
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('document',published,'revision',published_revision,
    'updatedAt',coalesce((select max(published_at) from public.site_versions)::text,''))
  from public.site_content where id=true;
$$;
revoke all on function public.baksa_published_site() from public;
grant execute on function public.baksa_published_site() to anon,authenticated;

create or replace function public.baksa_site_draft()
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare s public.site_content;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode='42501'; end if;
  select * into s from public.site_content where id=true;
  if not found or s.draft is null then return null; end if;
  return jsonb_build_object('document',s.draft,'revision',s.revision,
    'publishedRevision',s.published_revision,'updatedAt',s.updated_at,
    'history',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'publishedAt',v.published_at) order by v.id desc)
      from (select id,published_at from public.site_versions order by id desc limit 30) v),'[]'::jsonb));
end $$;
revoke all on function public.baksa_site_draft() from public,anon;
grant execute on function public.baksa_site_draft() to authenticated;

create or replace function public.baksa_edit_site(_action text,_expected integer,_document jsonb default null,_version bigint default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s public.site_content; restored jsonb;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode='42501'; end if;
  if _expected is null or _expected<0 then raise exception 'Invalid revision'; end if;
  if _action not in ('save','publish','restore') then raise exception 'Invalid action'; end if;
  insert into public.site_content(id) values(true) on conflict do nothing;
  select * into s from public.site_content where id=true for update;
  if s.revision<>_expected then raise exception 'Draft changed' using errcode='40001'; end if;
  if _action='save' then
    if _document is null or jsonb_typeof(_document)<>'object' or octet_length(_document::text)>200000
      or not (_document ?& array['brand','theme','navigation','footerLinks','sections','stories','trunkCards','pages','labels'])
      then raise exception 'Invalid editorial document'; end if;
    update public.site_content set draft=_document, revision=revision+1,updated_at=now(),edited_by=auth.uid() where id=true;
  elsif _action='publish' then
    if s.draft is null then raise exception 'Save a draft first'; end if;
    if s.published_revision=s.revision then raise exception 'This version is already published' using errcode='40001'; end if;
    update public.site_content set published=draft,published_revision=revision,updated_at=now(),edited_by=auth.uid() where id=true;
    insert into public.site_versions(document,published_by) values(s.draft,auth.uid());
  else
    select document into restored from public.site_versions where id=_version;
    if not found then raise exception 'Version not found' using errcode='P0002'; end if;
    update public.site_content set draft=restored,revision=revision+1,updated_at=now(),edited_by=auth.uid() where id=true;
  end if;
  return public.baksa_site_draft();
end $$;
revoke all on function public.baksa_edit_site(text,integer,jsonb,bigint) from public,anon;
grant execute on function public.baksa_edit_site(text,integer,jsonb,bigint) to authenticated;

-- Every multi-row state change below locks its subject and checks server-owned identity.
create or replace function public.baksa_order_feed()
returns jsonb language plpgsql stable security definer set search_path=public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',o.id,'ref',o.order_no,'status',o.status,'paymentStatus',c.payment_status,
    'totalPaise',o.amount_paise,'createdAt',o.created_at,
    'trackingNumber',coalesce(o.tracking_no,''),'carrier',coalesce(o.courier,'')) order by o.created_at desc)
    from (select * from public.orders where buyer_id=auth.uid() or public.owns_maker(maker_id) or public.is_admin()
      order by created_at desc limit 100) o
    join public.checkouts c on c.id=o.checkout_id),'[]'::jsonb);
end $$;
revoke all on function public.baksa_order_feed() from public,anon;
grant execute on function public.baksa_order_feed() to authenticated;

create or replace function public.baksa_review_application(_app uuid,_decision text,_note text)
returns uuid language plpgsql security definer set search_path=public as $$
declare a public.vendor_applications; mid uuid;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode='42501'; end if;
  if _decision not in ('approved','declined','call') or length(coalesce(_note,''))>1000 then raise exception 'Invalid review'; end if;
  select * into a from public.vendor_applications where id=_app for update;
  if not found then raise exception 'Application not found' using errcode='P0002'; end if;
  if a.status not in ('pending','call') then raise exception 'This application is already closed' using errcode='40001'; end if;
  if _decision='approved' then mid:=public.approve_application(_app);
  else update public.vendor_applications set status=_decision::public.application_status where id=_app; end if;
  update public.vendor_applications set admin_note=nullif(trim(_note),'') where id=_app;
  return _app;
end $$;
revoke all on function public.baksa_review_application(uuid,text,text) from public,anon;
grant execute on function public.baksa_review_application(uuid,text,text) to authenticated;

create or replace function public.baksa_replace_product_images(_product uuid,_images text[])
returns uuid language plpgsql security definer set search_path=public as $$
declare p public.products; uri text; n integer:=0;
begin
  select * into p from public.products where id=_product for update;
  if not found or not public.owns_maker(p.maker_id) then raise exception 'Not your product' using errcode='42501'; end if;
  if p.status not in ('draft','changes') then raise exception 'Only private drafts can change' using errcode='40001'; end if;
  if coalesce(array_length(_images,1),0) not between 1 and 8 then raise exception 'Add one to eight images'; end if;
  foreach uri in array _images loop
    if uri is null or length(uri)>500 or not (uri ~ '^https://[A-Za-z0-9.-]+/' or uri ~ '^/images/baksa/[A-Za-z0-9_.-]+\.(webp|png|jpg|jpeg|avif)$')
      then raise exception 'Invalid image URL'; end if;
  end loop;
  delete from public.product_images where product_id=_product;
  foreach uri in array _images loop
    insert into public.product_images(product_id,url,sort) values(_product,uri,n); n:=n+1;
  end loop;
  return _product;
end $$;
revoke all on function public.baksa_replace_product_images(uuid,text[]) from public,anon;
grant execute on function public.baksa_replace_product_images(uuid,text[]) to authenticated;
-- Existing ownership RLS alone allowed editing images on live listings. Only the
-- locked draft-only RPC may now change this table.
revoke insert,update,delete on public.product_images from anon,authenticated;

create or replace function public.baksa_fulfil_order(_order uuid,_status text,_tracking text,_carrier text,_note text)
returns uuid language plpgsql security definer set search_path=public as $$
declare o public.orders; pay public.payment_status; allowed boolean:=false;
begin
  select * into o from public.orders where id=_order for update;
  if not found or not (public.is_admin() or public.owns_maker(o.maker_id)) then
    raise exception 'Order unavailable' using errcode='42501'; end if;
  if length(coalesce(_note,''))>1000 or length(coalesce(_tracking,''))>120 or length(coalesce(_carrier,''))>100 then raise exception 'Details are too long'; end if;
  select payment_status into pay from public.checkouts where id=o.checkout_id;
  if pay not in ('paid','cod_pending') then raise exception 'Payment is not confirmed' using errcode='40001'; end if;
  allowed := (_status='packed' and o.status in ('new','delayed'))
    or (_status='dispatched' and o.status='packed')
    or (_status='delayed' and o.status in ('new','packed'))
    or (_status='problem' and o.status in ('new','packed','dispatched','delayed'));
  if not coalesce(allowed,false) then raise exception 'Invalid order transition' using errcode='40001'; end if;
  if _status='dispatched' and (length(trim(coalesce(_tracking,'')))=0 or length(trim(coalesce(_carrier,'')))=0)
    then raise exception 'Carrier and tracking number are required'; end if;
  update public.orders set status=_status::public.order_status,
    tracking_no=case when _status='dispatched' then trim(_tracking) else tracking_no end,
    courier=case when _status='dispatched' then trim(_carrier) else courier end,
    issue_note=case when _status in ('problem','delayed') then _note else issue_note end where id=_order;
  insert into public.order_events(order_id,status,note,actor)
    values(_order,_status::public.order_status,nullif(trim(_note),''),auth.uid());
  return _order;
end $$;
revoke all on function public.baksa_fulfil_order(uuid,text,text,text,text) from public,anon;
grant execute on function public.baksa_fulfil_order(uuid,text,text,text,text) to authenticated;
commit;
-- Additive identity backfill only: no publication, revision increments or content edits.
begin;
create table public.site_analytics_keys (
  key text primary key check (key ~ '^[0-9a-f]{32}$'),
  kind text not null check (kind in ('stories','trunkCards')),
  legacy_id text
);
alter table public.site_analytics_keys enable row level security;
revoke all on public.site_analytics_keys from public,anon,authenticated;
-- These random constants identify only the supplied starter content.
insert into public.site_analytics_keys(key,kind,legacy_id) values
('e45fb32669c94bd890bf137b4e15aac2','stories','tathaastu'),
('2d12694a17df43d8b25c692f681f09bc','stories','mushhk'),
('f8a572bd947b4f4c813a64f2a0803abc','trunkCards','a-tale'),
('ba23169cfbc640529e81a2d19ebf850c','trunkCards','a-feature'),
('37dc61b5d5234f98af2cae10d49d65ab','trunkCards','your-gift');

create function public.baksa_key_site(doc jsonb, previous jsonb default null, legacy boolean default false)
returns jsonb language plpgsql security definer set search_path=public as $$
declare collection text; item jsonb; items jsonb; k text; seen text[];
begin
  if doc is null then return null; end if;
  foreach collection in array array['stories','trunkCards'] loop
    items := '[]'::jsonb; seen := array[]::text[];
    for item in select value from jsonb_array_elements(doc->collection) loop
      k := null;
      if not legacy then k := item->>'analyticsKey'; end if;
      if not legacy and k is not null and exists(
        select 1 from jsonb_array_elements(previous->collection) p
        where p->>'id'=item->>'id' and p->>'analyticsKey' is not null and p->>'analyticsKey'<>k
      ) then raise exception 'Editorial analytics keys cannot be changed' using errcode='22023'; end if;
      if k is not null and not exists(select 1 from site_analytics_keys a where a.key=k and a.kind=collection) then
        raise exception 'Unknown editorial analytics key. Remove it to import as new content.' using errcode='22023';
      end if;
      if k is null then
        select value->>'analyticsKey' into k from jsonb_array_elements(previous->collection)
          where value->>'id'=item->>'id' limit 1;
      end if;
      if k is null and legacy then
        select a.key into k from site_analytics_keys a where a.kind=collection and a.legacy_id=item->>'id' limit 1;
      end if;
      if k is null then
        k := replace(gen_random_uuid()::text,'-','');
        insert into site_analytics_keys values(k,collection,case when legacy then item->>'id' end);
      end if;
      if k=any(seen) then raise exception 'Duplicate editorial analytics key' using errcode='22023'; end if;
      seen := array_append(seen,k);
      items := items || jsonb_build_array((item-'analyticsKey') || jsonb_build_object('analyticsKey',k));
    end loop;
    doc := jsonb_set(doc,array[collection],items);
  end loop;
  return doc;
end $$;
revoke all on function public.baksa_key_site(jsonb,jsonb,boolean) from public,anon,authenticated;

-- Legacy IDs are used locally only during the one-time backfill to associate revisions.
-- No ID, title or hash of editable content becomes a measurement key.
do $$
declare v record;
begin
  for v in select id,document from public.site_versions order by id loop
    update public.site_versions set document=public.baksa_key_site(v.document,null,true) where id=v.id;
  end loop;
  update public.site_content set published=public.baksa_key_site(published,null,true),
    draft=public.baksa_key_site(draft,null,true);
end $$;

create function public.baksa_persist_site_keys()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  -- Runs under the same row lock / optimistic revision check as baksa_edit_site.
  if tg_op='INSERT' then
    new.draft := public.baksa_key_site(new.draft);
  elsif new.draft is distinct from old.draft then
    -- An exact historical snapshot may restore an older identity after an ID
    -- was deleted and reused. Still validate all its keys against the registry.
    if exists(select 1 from public.site_versions v where v.document=new.draft) then
      new.draft := public.baksa_key_site(new.draft);
    else
      new.draft := public.baksa_key_site(new.draft,old.draft);
    end if;
  end if;
  return new;
end $$;
revoke all on function public.baksa_persist_site_keys() from public,anon,authenticated;
create trigger site_keys_before_write before insert or update on public.site_content
for each row execute function public.baksa_persist_site_keys();
commit;
-- PREPARED ONLY. Apply after 005-007 on an explicitly authorized DEVELOPMENT
-- project. This migration neither seeds sample products nor enables payment.
begin;

create table public.baksa_sales_policy (
  id boolean primary key default true check(id),
  environment text not null default 'development' check(environment='development'),
  reservations_enabled boolean not null default false,
  shipping_fee_paise integer check(shipping_fee_paise>=0),
  free_shipping_over_paise integer not null default 250000 check(free_shipping_over_paise>=0)
);
insert into public.baksa_sales_policy(id) values(true);
alter table public.baksa_sales_policy enable row level security;
revoke all on public.baksa_sales_policy from public,anon,authenticated;

-- Approval is deliberate, not inferred from a live status, source image, or seed.
-- A subsequent change to any reviewed fact or price invalidates this snapshot.
create table public.baksa_sales_approvals (
  product_id uuid primary key references public.products(id),
  snapshot jsonb not null,
  approved_by uuid not null references auth.users(id),
  approved_at timestamptz not null default now()
);
alter table public.baksa_sales_approvals enable row level security;
revoke all on public.baksa_sales_approvals from public,anon,authenticated;

create table public.baksa_sales_reservations (
  checkout_id uuid primary key references public.checkouts(id),
  user_id uuid not null references auth.users(id),
  idempotency_key uuid not null,
  request jsonb not null,
  address_snapshot jsonb not null,
  financial_snapshot jsonb not null,
  expires_at timestamptz not null default (now()+interval '15 minutes'),
  inventory_state text not null default 'reserved' check(inventory_state in ('reserved','released')),
  unique(user_id,idempotency_key)
);
alter table public.baksa_sales_reservations enable row level security;
revoke all on public.baksa_sales_reservations from public,anon,authenticated;
-- All authoritative order writes go through reviewed transactions, not REST.
revoke insert,update,delete on public.checkouts,public.orders,public.order_events from anon,authenticated;

create function public.baksa_sales_snapshot(_product uuid) returns jsonb
language sql stable security definer set search_path=public as $$
  select jsonb_build_object('product',to_jsonb(p)-array['stock','updated_at'],
    'maker',jsonb_build_object('id',m.id,'published',m.published,
      'gstRegistered',m.gst_registered,'state',m.state),
    'images',coalesce((select jsonb_agg(jsonb_build_object('url',i.url,'sort',i.sort) order by i.sort,i.id)
      from public.product_images i where i.product_id=p.id),'[]'::jsonb))
  from public.products p join public.makers m on m.id=p.maker_id where p.id=_product
$$;
revoke all on function public.baksa_sales_snapshot(uuid) from public,anon,authenticated;

create function public.baksa_sales_approve_listing(_product uuid,_facts_price_stock_confirmed boolean)
returns uuid language plpgsql security definer set search_path=public as $$
declare p public.products;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode='42501'; end if;
  if not coalesce(_facts_price_stock_confirmed,false) then raise exception 'Confirm real product facts, price and stock'; end if;
  select * into p from public.products where id=_product for update;
  if not found or p.status<>'live' or not p.maker_verified or p.stock<1 or not exists(
    select 1 from public.makers where id=p.maker_id and published and (gst_registered or state is not null)
  ) then raise exception 'Reviewed live product with confirmed inventory required'; end if;
  if not exists(select 1 from public.product_reviews where product_id=p.id and decision='approved'
    and gate1_handmade and gate1_material and gate2_photos and gate2_price and gate2_story)
    or not exists(select 1 from public.product_images where product_id=p.id)
    then raise exception 'All five listing checks and photographs are required'; end if;
  insert into public.baksa_sales_approvals(product_id,snapshot,approved_by)
    values(p.id,public.baksa_sales_snapshot(p.id),auth.uid())
    on conflict(product_id) do update set snapshot=excluded.snapshot,approved_by=excluded.approved_by,approved_at=now();
  return p.id;
end $$;
revoke all on function public.baksa_sales_approve_listing(uuid,boolean) from public,anon;
grant execute on function public.baksa_sales_approve_listing(uuid,boolean) to authenticated;

create function public.baksa_sales_readiness() returns jsonb
language sql stable security definer set search_path=public as $$
  select jsonb_build_object('schemaReady',true,
    'approvedProducts',(select count(*) from public.baksa_sales_approvals a
      where a.snapshot=public.baksa_sales_snapshot(a.product_id)),
    'shippingConfigured',shipping_fee_paise is not null,
    'reservationsEnabled',reservations_enabled)
  from public.baksa_sales_policy where id
$$;
revoke all on function public.baksa_sales_readiness() from public;
grant execute on function public.baksa_sales_readiness() to anon,authenticated;

create function public.baksa_sales_quote(_lines jsonb,_address uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare a public.addresses; s public.baksa_sales_policy; p public.products; m public.makers;
  l record; items bigint:=0; ship bigint; result jsonb:='[]'::jsonb;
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
    or not (x ? 'productId') or (x-'productId'-'quantity')<>'{}'::jsonb)
    then raise exception 'Send product references and whole quantities only'; end if;
  for l in select (x->>'productId')::uuid id,sum((x->>'quantity')::integer)::integer qty
    from jsonb_array_elements(_lines) x group by 1 order by 1 loop
    if l.qty not between 1 and 50 then raise exception 'Maximum 50 of a product'; end if;
    select * into p from public.products where id=l.id;
    if not found then raise exception 'Product not available' using errcode='40001'; end if;
    select * into m from public.makers where id=p.maker_id;
    if p.status<>'live' or not m.published or not p.maker_verified or not exists(
      select 1 from public.baksa_sales_approvals ap where ap.product_id=p.id
        and ap.snapshot=public.baksa_sales_snapshot(p.id)
    ) then raise exception 'Product facts and price are not approved for sales' using errcode='40001'; end if;
    -- For launch, finite confirmed stock is also the made-to-order capacity.
    if p.stock<l.qty then raise exception 'Insufficient confirmed stock' using errcode='40001'; end if;
    if not m.gst_registered and (m.state is null or m.state<>a.state)
      then raise exception 'Delivery state is not eligible' using errcode='40001'; end if;
    items:=items+p.price_paise::bigint*l.qty;
    result:=result||jsonb_build_array(jsonb_build_object('productId',p.id,'makerId',m.id,'name',p.name,
      'quantity',l.qty,'unitPricePaise',p.price_paise,'amountPaise',p.price_paise::bigint*l.qty));
  end loop;
  ship:=case when items>=s.free_shipping_over_paise then 0 else s.shipping_fee_paise end;
  if items+ship>1000000000 then raise exception 'Order exceeds launch limit'; end if;
  return jsonb_build_object('lines',result,'itemsPaise',items,'shippingPaise',ship,'totalPaise',items+ship);
end $$;
revoke all on function public.baksa_sales_quote(jsonb,uuid) from public,anon;
grant execute on function public.baksa_sales_quote(jsonb,uuid) to authenticated;

-- Internal release helper. Shared advisory lock serializes reservations/releases.
-- A paid or refunded checkout is NEVER automatically restocked.
create function public.baksa_sales_release(_checkout uuid) returns void
language plpgsql security definer set search_path=public as $$
declare r public.baksa_sales_reservations; l record; pay public.payment_status;
begin
  perform pg_advisory_xact_lock(824631);
  select * into r from public.baksa_sales_reservations where checkout_id=_checkout for update;
  if not found or r.inventory_state='released' then return; end if;
  select payment_status into pay from public.checkouts where id=_checkout for update;
  if pay not in ('pending','failed') then raise exception 'Paid inventory requires payment reconciliation' using errcode='40001'; end if;
  perform set_config('baksa.trusted_call','on',true);
  for l in select product_id,qty from public.orders where checkout_id=_checkout order by product_id loop
    update public.products set stock=stock+l.qty where id=l.product_id;
  end loop;
  update public.baksa_sales_reservations set inventory_state='released' where checkout_id=_checkout;
  update public.checkouts set payment_status='failed' where id=_checkout;
end $$;
revoke all on function public.baksa_sales_release(uuid) from public,anon,authenticated;

create function public.baksa_sales_cancel(_checkout uuid) returns uuid
language plpgsql security definer set search_path=public as $$
begin
  if not exists(select 1 from public.baksa_sales_reservations
    where checkout_id=_checkout and (user_id=auth.uid() or public.is_admin()))
    then raise exception 'Checkout unavailable' using errcode='42501'; end if;
  perform public.baksa_sales_release(_checkout); return _checkout;
end $$;
revoke all on function public.baksa_sales_cancel(uuid) from public,anon;
grant execute on function public.baksa_sales_cancel(uuid) to authenticated;

create function public.baksa_sales_reserve(_lines jsonb,_address uuid,_key uuid,_gift_note text default '')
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
    if previous.request<>payload then raise exception 'Request key already used for different contents' using errcode='40001'; end if;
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
    then raise exception 'Finish or cancel your previous checkout first' using errcode='40001'; end if;
  -- Lock before calculating: competing requests re-read stock after the lock.
  perform locked_product.id from public.products locked_product where locked_product.id in (
    select (x->>'productId')::uuid from jsonb_array_elements(_lines) x
  ) order by locked_product.id for update;
  perform locked_maker.id from public.makers locked_maker where locked_maker.id in (
    select maker_id from public.products where id in (select (x->>'productId')::uuid from jsonb_array_elements(_lines) x)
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
  for l in select * from jsonb_to_recordset(q->'lines') as x("productId" uuid,"quantity" integer) loop
    select * into p from public.products where id=l."productId";
    select * into m from public.makers where id=p.maker_id;
    update public.products set stock=stock-l.quantity where id=p.id;
    insert into public.orders(checkout_id,buyer_id,maker_id,product_id,qty,unit_price_paise,amount_paise,gst_pct,maker_gst_registered,ship_state)
      values(cid,auth.uid(),p.maker_id,p.id,l.quantity,p.price_paise,p.price_paise*l.quantity,
        case when m.gst_registered then p.gst_pct else 0 end,m.gst_registered,a.state);
  end loop;
  return jsonb_build_object('checkoutId',cid,'state','reserved','expiresAt',now()+interval '15 minutes','paymentStatus','pending');
end $$;
revoke all on function public.baksa_sales_reserve(jsonb,uuid,uuid,text) from public,anon;
grant execute on function public.baksa_sales_reserve(jsonb,uuid,uuid,text) to authenticated;

-- No payment confirmation or refund RPC is introduced. The provider integration
-- must verify signed notifications, bind amount/currency/provider order, enforce
-- inventory reservation state, and reconcile late/duplicate events before enabling it.
create or replace function public.baksa_order_feed() returns jsonb
language plpgsql stable security definer set search_path=public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',o.id,'ref',o.order_no,'status',o.status,'paymentStatus',c.payment_status,
    'totalPaise',o.amount_paise,'createdAt',o.created_at,'trackingNumber',coalesce(o.tracking_no,''),
    'carrier',coalesce(o.courier,''),'giftNote',coalesce(c.gift_note,''),'productName',p.name,'quantity',o.qty,
    'deliveryName',coalesce(r.address_snapshot->>'full_name',a.full_name,''),
    'deliveryAddress',concat_ws(', ',coalesce(r.address_snapshot->>'house',a.house),
      coalesce(r.address_snapshot->>'road',a.road),coalesce(r.address_snapshot->>'city',a.city),
      coalesce(r.address_snapshot->>'state',a.state),coalesce(r.address_snapshot->>'pincode',a.pincode)),
    'deliveryPhone',coalesce(r.address_snapshot->>'phone',a.phone,''),'issueNote',coalesce(o.issue_note,'')
  ) order by o.created_at desc)
  from (select * from public.orders where buyer_id=auth.uid() or public.owns_maker(maker_id) or public.is_admin()
    order by created_at desc limit 100) o
  join public.checkouts c on c.id=o.checkout_id join public.products p on p.id=o.product_id
  left join public.addresses a on a.id=c.address_id
  left join public.baksa_sales_reservations r on r.checkout_id=c.id),'[]'::jsonb);
end $$;
revoke all on function public.baksa_order_feed() from public,anon;
grant execute on function public.baksa_order_feed() to authenticated;

-- Replace the existing transaction to enforce note requirements at the SQL
-- boundary too. Delivered is a deliberate operator action, never a payout.
create or replace function public.baksa_fulfil_order(_order uuid,_status text,_tracking text,_carrier text,_note text)
returns uuid language plpgsql security definer set search_path=public as $$
declare o public.orders; pay public.payment_status; allowed boolean;
begin
  select * into o from public.orders where id=_order for update;
  if not found or not (public.is_admin() or public.owns_maker(o.maker_id))
    then raise exception 'Order unavailable' using errcode='42501'; end if;
  select payment_status into pay from public.checkouts where id=o.checkout_id;
  if pay not in ('paid','cod_pending') then raise exception 'Payment is not confirmed' using errcode='40001'; end if;
  if length(coalesce(_note,''))>1000 or length(coalesce(_tracking,''))>120 or length(coalesce(_carrier,''))>100
    then raise exception 'Details are too long'; end if;
  allowed:=(_status='packed' and o.status in ('new','delayed'))
    or (_status='dispatched' and o.status='packed')
    or (_status='delivered' and o.status='dispatched' and public.is_admin())
    or (_status='delayed' and o.status in ('new','packed'))
    or (_status='problem' and o.status in ('new','packed','dispatched','delayed'));
  if not coalesce(allowed,false) then raise exception 'Invalid order transition' using errcode='40001'; end if;
  if _status='dispatched' and (length(trim(coalesce(_tracking,'')))=0 or length(trim(coalesce(_carrier,'')))=0)
    then raise exception 'Carrier and tracking number are required'; end if;
  if _status in ('delayed','problem') and length(trim(coalesce(_note,'')))=0
    then raise exception 'Explain the delay or problem'; end if;
  update public.orders set status=_status::public.order_status,
    tracking_no=case when _status='dispatched' then trim(_tracking) else tracking_no end,
    courier=case when _status='dispatched' then trim(_carrier) else courier end,
    issue_note=case when _status in ('problem','delayed') then trim(_note) else issue_note end,
    delivered_on=case when _status='delivered' then (now() at time zone 'Asia/Kolkata')::date else delivered_on end
    where id=_order;
  insert into public.order_events(order_id,status,note,actor)
    values(_order,_status::public.order_status,nullif(trim(_note),''),auth.uid());
  return _order;
end $$;
revoke all on function public.baksa_fulfil_order(uuid,text,text,text,text) from public,anon;
grant execute on function public.baksa_fulfil_order(uuid,text,text,text,text) to authenticated;
commit;
-- Buyer profile preferences and avatar
-- No new tables — extends existing profiles table
alter table public.profiles
  add column if not exists avatar_url         text,
  add column if not exists occasion_prefs     text[],
  add column if not exists style_prefs        text[],
  add column if not exists budget_max_paise   integer;

-- Allow authenticated users to upsert their own profile row
drop policy if exists "owner manages own profile" on public.profiles;
create policy "owner manages own profile"
  on public.profiles for all to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());
