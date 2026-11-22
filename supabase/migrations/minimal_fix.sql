-- Minimal fix: unblock the /api/workspace endpoint.
-- Run this in Supabase SQL Editor.

-- 1. Create the security sentinel function (signals migrations are applied)
create or replace function public.baksa_security_revision() returns integer
language sql stable set search_path=public as $$ select 1 $$;
grant execute on function public.baksa_security_revision() to anon, authenticated;

-- 2. Add missing columns to profiles (migration 009)
alter table public.profiles
  add column if not exists avatar_url         text,
  add column if not exists occasion_prefs     text[],
  add column if not exists style_prefs        text[],
  add column if not exists budget_max_paise   integer;

-- 3. Fix the profiles RLS policy so users can read/write their own row
drop policy if exists "owner manages own profile" on public.profiles;
create policy "owner manages own profile"
  on public.profiles for all to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());
