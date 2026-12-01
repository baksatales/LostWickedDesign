-- 038 Sidebar counts (bug list 1 Dec, #2): the little numbers beside the admin
-- and maker portal menus show real to-dos on every page, not 0.
-- Also (#22): the team sets each product's gifting moods from admin Products.
-- Run after 037.
begin;

create or replace function public.baksa_admin_counts()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'orders', (select count(*) from public.orders o join public.checkouts c on c.id = o.checkout_id
      where c.payment_status = 'paid' and o.status in ('new', 'packed', 'problem', 'delayed')),
    'reviews', (select count(*) from public.products where status = 'review'),
    'products', (select count(*) from public.products p join public.makers m on m.id = p.maker_id where p.status = 'live' and m.published),
    'makers', (select count(*) from public.makers where page_submitted_at is not null and page_draft is not null),
    'applications', (select count(*) from public.vendor_applications where status in ('pending', 'call')),
    'enquiries', (select count(*) from public.corporate_enquiries where stage = 'new'),
    'messages', (select count(*) from public.baksa_threads t where exists (select 1 from public.baksa_thread_messages m
        where m.thread_id = t.id and not m.from_team and m.created_at > t.team_read_at))
      + (select count(*) from public.baksa_contact_messages where status = 'new'),
    'payouts', (select count(*) from public.baksa_transfers where status = 'manual'),
    'bea', (select count(*) from public.baksa_bea_conversations where updated_at > now() - interval '7 days'));
end $$;

create or replace function public.baksa_maker_counts()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare mid uuid;
begin
  select id into mid from public.makers where owner_user_id = auth.uid();
  if mid is null then return '{}'::jsonb; end if;
  return jsonb_build_object(
    'orders', (select count(*) from public.orders o join public.checkouts c on c.id = o.checkout_id
      where o.maker_id = mid and c.payment_status = 'paid' and o.status in ('new', 'packed', 'problem', 'delayed')),
    'products', (select count(*) from public.products where maker_id = mid and status in ('live', 'review')),
    'opportunities', (select count(*) from public.opportunities where maker_id = mid and status = 'open'),
    'messages', (select count(*) from public.baksa_threads t where t.maker_id = mid and exists (select 1 from public.baksa_thread_messages m
        where m.thread_id = t.id and m.from_team and m.created_at > t.maker_read_at)));
end $$;

create or replace function public.baksa_admin_set_feels(_product uuid, _feels text[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare f public.gift_feel[];
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  begin
    select coalesce(array_agg(distinct x::public.gift_feel), '{}') into f from unnest(coalesce(_feels, '{}')) x;
  exception when invalid_text_representation then raise exception 'Unknown gifting mood' using errcode = '22023';
  end;
  update public.products set feels = f where id = _product;
  if not found then raise exception 'Product not found' using errcode = 'P0002'; end if;
  return to_jsonb(f);
end $$;
revoke all on function public.baksa_admin_set_feels(uuid, text[]) from public, anon;
grant execute on function public.baksa_admin_set_feels(uuid, text[]) to authenticated;

revoke all on function public.baksa_admin_counts() from public, anon;
grant execute on function public.baksa_admin_counts() to authenticated;
revoke all on function public.baksa_maker_counts() from public, anon;
grant execute on function public.baksa_maker_counts() to authenticated;

commit;
