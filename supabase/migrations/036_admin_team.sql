-- 036 Admin team (launch clean-up): the Team page lists the real Baksa team
-- (accounts with the admin role) and lets an admin add or remove one.
-- * Adding needs an existing account whose email is confirmed: nobody gets
--   access by typing an address that hasn't signed up.
-- * You can't remove yourself, and the last admin can't be removed.
-- Run after 035.
begin;

create or replace function public.baksa_admin_team()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('userId', u.id, 'email', coalesce(u.email, ''),
      'name', coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', ''),
      'lastSignIn', to_jsonb(u)->>'last_sign_in_at', 'me', u.id = auth.uid())
    order by (u.id = auth.uid()) desc, lower(coalesce(u.email, '')))
    from public.user_roles r join auth.users u on u.id = r.user_id where r.role = 'admin'), '[]'::jsonb);
end $$;

create or replace function public.baksa_admin_add_admin(_email text)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  if coalesce(trim(_email), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter their email address'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(_email)) and email_confirmed_at is not null limit 1;
  if uid is null then raise exception 'No confirmed Baksa account uses that email. Ask them to create an account and confirm their email first.'; end if;
  if exists (select 1 from public.user_roles where user_id = uid and role = 'admin') then raise exception 'They are already on the team'; end if;
  insert into public.user_roles(user_id, role) values (uid, 'admin') on conflict do nothing;
  return uid;
end $$;

create or replace function public.baksa_admin_remove_admin(_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  if _user = auth.uid() then raise exception 'You can''t remove yourself. Ask another admin to do it.'; end if;
  lock table public.user_roles in share row exclusive mode;
  if (select count(*) from public.user_roles where role = 'admin' and user_id <> _user) < 1 then raise exception 'The team needs at least one admin'; end if;
  delete from public.user_roles where user_id = _user and role = 'admin';
  if not found then raise exception 'That person is not on the team' using errcode = 'P0002'; end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['public.baksa_admin_team()', 'public.baksa_admin_add_admin(text)', 'public.baksa_admin_remove_admin(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;
