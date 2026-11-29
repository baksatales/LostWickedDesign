-- Contact form messages (roadmap P.10) and the admin inbox to answer them.
-- Visitors never touch the table: the API saves messages with the service
-- role after validating and rate-limiting; only the operator can read them.
begin;

create table public.baksa_contact_messages (
  id uuid primary key default gen_random_uuid(),
  ref text unique not null default ('BT-MSG-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))),
  topic text not null check (topic in ('order', 'gift', 'corporate', 'selling', 'press', 'other')),
  name text not null check (length(btrim(name)) between 1 and 80),
  reach text not null check (length(btrim(reach)) between 3 and 120),   -- WhatsApp number or email to reply on
  order_ref text check (order_ref is null or length(order_ref) <= 40),
  message text not null check (length(btrim(message)) between 1 and 2000),
  status text not null default 'new' check (status in ('new', 'replied', 'closed')),
  note text not null default '' check (length(note) <= 1000),           -- the team's own note, never shown to the sender
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index baksa_contact_messages_created on public.baksa_contact_messages (created_at desc);
alter table public.baksa_contact_messages enable row level security;
revoke all on public.baksa_contact_messages from public, anon, authenticated;

-- Server only: save one validated message and return its reference.
create function public.baksa_contact_submit(_topic text, _name text, _reach text, _order_ref text, _message text)
returns text language plpgsql volatile security definer set search_path = public as $$
declare saved text;
begin
  insert into public.baksa_contact_messages (topic, name, reach, order_ref, message)
  values (_topic, btrim(_name), btrim(_reach), nullif(upper(btrim(coalesce(_order_ref, ''))), ''), btrim(_message))
  returning ref into saved;
  return saved;
end $$;
revoke all on function public.baksa_contact_submit(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.baksa_contact_submit(text, text, text, text, text) to service_role;

-- Operator inbox: latest 300 messages, newest first.
create function public.baksa_admin_contact_messages()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', m.id, 'ref', m.ref, 'topic', m.topic, 'name', m.name, 'reach', m.reach, 'orderRef', coalesce(m.order_ref, ''),
      'message', m.message, 'status', m.status, 'note', m.note, 'createdAt', m.created_at, 'updatedAt', m.updated_at)
      order by m.created_at desc)
    from (select * from public.baksa_contact_messages order by created_at desc limit 300) m), '[]'::jsonb);
end $$;

-- Operator: mark a message replied / closed / new again, with an optional note.
create function public.baksa_admin_contact_update(_id uuid, _status text, _note text)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  if _status not in ('new', 'replied', 'closed') then raise exception 'Unknown status' using errcode = '22023'; end if;
  update public.baksa_contact_messages
     set status = _status, note = left(coalesce(_note, note), 1000), updated_at = now()
   where id = _id;
  if not found then raise exception 'That message no longer exists.' using errcode = 'P0001'; end if;
end $$;

revoke all on function public.baksa_admin_contact_messages() from public, anon;
revoke all on function public.baksa_admin_contact_update(uuid, text, text) from public, anon;
grant execute on function public.baksa_admin_contact_messages() to authenticated;
grant execute on function public.baksa_admin_contact_update(uuid, text, text) to authenticated;

commit;
