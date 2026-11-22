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
