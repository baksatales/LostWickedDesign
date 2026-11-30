-- 033: The Buzz Lab for makers, and Growth Studio access (roadmap M.10).
-- * Buzz Lab: courses run on TagMango (payment, GST-inclusive price, live and
--   recorded delivery). Here the Baksa team lists each course with a photo and
--   its TagMango page; makers see published maker courses and join on TagMango.
-- * Growth Studio: a yearly paid upgrade. The team switches it on per maker with
--   an "active until" date; the tools' data is served only while it is active.
begin;

alter table public.courses
  add column if not exists image_url text check (image_url is null or image_url ~ '^https://'),
  add column if not exists for_makers boolean not null default true,
  add column if not exists duration_text text check (duration_text is null or length(duration_text) <= 80),
  add column if not exists sort integer not null default 0;
do $$ begin
  alter table public.courses add constraint courses_tagmango_https check (tagmango_url is null or tagmango_url ~ '^https://');
exception when duplicate_object then null; end $$;
grant select (image_url, for_makers, duration_text, sort) on public.courses to anon, authenticated;

-- Maker: published maker courses, in the team's order.
create or replace function public.baksa_maker_courses()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.makers where owner_user_id = auth.uid()) and not public.is_admin() then
    raise exception 'No maker shop is linked to this account' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'format', c.format, 'pricePaise', c.price_paise,
      'scheduleText', coalesce(c.schedule_text, ''), 'durationText', coalesce(c.duration_text, ''), 'seats', c.seats,
      'description', coalesce(c.description, ''), 'imageUrl', coalesce(c.image_url, ''), 'url', coalesce(c.tagmango_url, ''), 'by', c.creator_label)
    order by c.sort, c.created_at desc) from public.courses c where c.published and c.for_makers), '[]'::jsonb);
end $$;

-- Team: all courses, and add or edit one.
create or replace function public.baksa_admin_courses()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'format', c.format, 'pricePaise', c.price_paise,
      'scheduleText', coalesce(c.schedule_text, ''), 'durationText', coalesce(c.duration_text, ''), 'seats', c.seats,
      'description', coalesce(c.description, ''), 'imageUrl', coalesce(c.image_url, ''), 'url', coalesce(c.tagmango_url, ''),
      'by', c.creator_label, 'published', c.published, 'forMakers', c.for_makers, 'sort', c.sort)
    order by c.sort, c.created_at desc) from public.courses c), '[]'::jsonb);
end $$;

create or replace function public.baksa_admin_save_course(_id uuid, _title text, _format text, _price_paise integer, _schedule text,
  _duration text, _seats integer, _description text, _image text, _url text, _published boolean, _sort integer)
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := _id;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  if length(trim(coalesce(_title, ''))) < 3 or length(_title) > 120 then raise exception 'Give the course a title (3 to 120 characters)'; end if;
  if _format not in ('live', 'recorded') then raise exception 'Choose live or recorded'; end if;
  if _price_paise is null or _price_paise < 0 or _price_paise > 10000000 then raise exception 'Enter the price (0 for free)'; end if;
  if coalesce(_url, '') !~ '^https://' then raise exception 'Paste the course''s TagMango link (starting https://)'; end if;
  if nullif(_image, '') is not null and _image !~ '^https://' then raise exception 'The photo link must start with https://'; end if;
  if _seats is not null and (_seats < 1 or _seats > 100000) then raise exception 'Seats: a number, or leave it empty'; end if;
  if cid is null then
    insert into public.courses(title, creator_label, format, price_paise, gst_pct, seats, schedule_text, duration_text, description, image_url, tagmango_url, published, for_makers, sort)
    values (trim(_title), 'Baksa Tales', _format::public.course_format, _price_paise, 0, _seats, nullif(trim(_schedule), ''), nullif(trim(_duration), ''),
      nullif(trim(_description), ''), nullif(_image, ''), _url, coalesce(_published, false), true, coalesce(_sort, 0))
    returning id into cid;
  else
    update public.courses set title = trim(_title), format = _format::public.course_format, price_paise = _price_paise, seats = _seats,
      schedule_text = nullif(trim(_schedule), ''), duration_text = nullif(trim(_duration), ''), description = nullif(trim(_description), ''),
      image_url = nullif(_image, ''), tagmango_url = _url, published = coalesce(_published, false), sort = coalesce(_sort, 0)
    where id = cid;
    if not found then raise exception 'Course not found' using errcode = 'P0002'; end if;
  end if;
  return cid;
end $$;

-- Growth Studio access.
alter table public.makers add column if not exists growth_until date;

create or replace function public.baksa_admin_set_growth(_maker uuid, _until date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  update public.makers set growth_until = _until where id = _maker;
  if not found then raise exception 'Maker not found' using errcode = 'P0002'; end if;
end $$;

-- Maker: whether Growth Studio is on, Baksa's fee rates, and (only while on)
-- each product's price, GST rate and the cost they entered.
create or replace function public.baksa_maker_growth()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare m public.makers; s public.settings; on_ boolean;
begin
  select * into m from public.makers where owner_user_id = auth.uid();
  if not found then raise exception 'No maker shop is linked to this account' using errcode = '42501'; end if;
  select * into s from public.settings limit 1;
  on_ := m.growth_until is not null and m.growth_until >= (now() at time zone 'Asia/Kolkata')::date;
  return jsonb_build_object('active', on_, 'until', m.growth_until, 'gstRegistered', m.gst_registered,
    'rates', jsonb_build_object('commissionPct', s.commission_pct, 'commissionGstPct', s.commission_gst_pct, 'tcsPct', s.tcs_pct, 'paymentFeePct', s.payment_fee_pct),
    'products', case when on_ then coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'status', p.status,
        'pricePaise', p.price_paise, 'gstPct', p.gst_pct, 'costPaise', pc.cost_paise) order by p.name)
      from public.products p left join public.product_costs pc on pc.product_id = p.id
      where p.maker_id = m.id and p.status in ('live', 'review', 'changes', 'draft')), '[]'::jsonb) else '[]'::jsonb end);
end $$;

-- The directory shows each maker's Growth Studio date.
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
      'email', coalesce((select email from auth.users u where u.id = m.owner_user_id), ''),
      'growthUntil', m.growth_until)
      order by m.brand)
    from public.makers m), '[]'::jsonb);
end $$;

do $$ declare f text; begin
  foreach f in array array['public.baksa_maker_courses()', 'public.baksa_admin_courses()',
    'public.baksa_admin_save_course(uuid,text,text,integer,text,text,integer,text,text,text,boolean,integer)',
    'public.baksa_admin_set_growth(uuid,date)', 'public.baksa_maker_growth()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;
