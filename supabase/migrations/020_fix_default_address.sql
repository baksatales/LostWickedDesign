-- 020: saving a second address failed with "duplicate key ... one_default_address".
-- The default-address trigger demotes the old default with an UPDATE; that UPDATE
-- fired the same trigger, which saw no other default yet and promoted the old row
-- straight back. Nested runs now leave the row alone.
create or replace function public.one_default_address() returns trigger
language plpgsql set search_path = public as $$
begin
  if pg_trigger_depth() > 1 then
    return new; -- this is our own demotion below; do not re-promote it
  end if;
  if new.is_default then
    update public.addresses set is_default = false
      where user_id = new.user_id and id <> new.id and is_default;
  elsif not exists (select 1 from public.addresses where user_id = new.user_id and is_default and id <> new.id) then
    new.is_default := true;
  end if;
  return new;
end $$;
