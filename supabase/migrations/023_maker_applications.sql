-- 023: apply to sell (P.23) and review applications in admin (A.5).
-- * Applications keep what the Sell form asks: who is applying, their story and
--   price range (craft stays a short line; the longer story is "about").
-- * One open application per account.
-- * Approving copies the story onto the new (unpublished) maker shop.
-- * Admin gets every application with the applicant's sign-in email.
begin;

alter table public.vendor_applications
  add column if not exists applicant_type text,
  add column if not exists about text,
  add column if not exists price_range text;
do $$ begin
  alter table public.vendor_applications add constraint vendor_applications_applicant_type_check
    check (applicant_type is null or applicant_type in ('artisan', 'olive_green', 'women_led', 'ngo', 'other'));
  alter table public.vendor_applications add constraint vendor_applications_about_length check (about is null or length(about) <= 1000);
  alter table public.vendor_applications add constraint vendor_applications_price_range_length check (price_range is null or length(price_range) <= 60);
exception when duplicate_object then null; end $$;

-- One open (pending or talking) application per account.
create unique index if not exists one_open_application_per_applicant
  on public.vendor_applications(applicant_user_id) where status in ('pending', 'call');

-- Approval: as before (verified applicant, one shop per owner, maker role), and the
-- applicant's story becomes the shop's story. The shop starts unpublished.
create or replace function public.approve_application(_app uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare a public.vendor_applications; mid uuid;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  select * into a from public.vendor_applications where id = _app for update;
  if not found then raise exception 'Application not found' using errcode = 'P0002'; end if;
  if a.status = 'approved' and a.maker_id is not null then return a.maker_id; end if;
  if a.status not in ('pending', 'call') then raise exception 'This application cannot be approved'; end if;
  if a.applicant_user_id is null or not exists (
    select 1 from auth.users where id = a.applicant_user_id and (email_confirmed_at is not null or phone_confirmed_at is not null)
  ) then raise exception 'The applicant must verify their email address before approval'; end if;
  if exists (select 1 from public.makers where owner_user_id = a.applicant_user_id) then
    raise exception 'A maker shop is already linked to this applicant';
  end if;
  insert into public.makers(owner_user_id, brand, display_name, craft, story, city, state, gst_registered, gstin, published, trusted)
    values (a.applicant_user_id, a.brand, a.contact_name, a.craft, nullif(trim(coalesce(a.about, '')), ''), a.city, a.state,
            a.gst_registered, a.gstin, false, false)
    returning id into mid;
  update public.vendor_applications set status = 'approved', maker_id = mid where id = a.id;
  insert into public.user_roles(user_id, role) values (a.applicant_user_id, 'maker') on conflict do nothing;
  return mid;
end $$;
revoke all on function public.approve_application(uuid) from public, anon, authenticated;

-- Admin: every application with full details and the applicant's sign-in email.
create or replace function public.baksa_admin_applications()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id', v.id, 'status', v.status, 'createdAt', v.created_at,
    'brand', v.brand, 'contactName', v.contact_name, 'phone', v.phone, 'craft', v.craft, 'about', coalesce(v.about, ''),
    'city', v.city, 'state', v.state, 'link', coalesce(v.link, ''), 'priceRange', coalesce(v.price_range, ''),
    'applicantType', coalesce(v.applicant_type, ''), 'gstRegistered', v.gst_registered, 'gstin', coalesce(v.gstin, ''),
    'adminNote', coalesce(v.admin_note, ''), 'makerId', v.maker_id,
    'email', coalesce(u.email, ''), 'verified', (u.email_confirmed_at is not null or u.phone_confirmed_at is not null)
  ) order by v.created_at desc)
  from (select * from public.vendor_applications order by created_at desc limit 300) v
  left join auth.users u on u.id = v.applicant_user_id), '[]'::jsonb);
end $$;
revoke all on function public.baksa_admin_applications() from public, anon;
grant execute on function public.baksa_admin_applications() to authenticated;

commit;
