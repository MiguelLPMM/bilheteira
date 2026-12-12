-- Phase 8a: push notifications.
--
-- Events write rows to an outbox (`notifications`); inserting rows pokes the app
-- (POST /api/push/send through pg_net), which sends them as Web Push to that person's devices.
-- Events: a seat given to me or taken from me, a swap proposed to me (or to approve as host),
-- my swap refused, being put on a list, and a reminder 30 minutes before the start
-- (pg_cron, every 5 minutes). Nobody is notified about their own action.
-- The app URL and the cron secret come from Vault (`app_url`, `cron_secret`).

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ---------- tables ----------

create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now()
);
create index on public.push_subscriptions (profile_id);
alter table public.push_subscriptions enable row level security;
create policy "push: own read" on public.push_subscriptions
  for select to authenticated using (profile_id = (select private.my_profile_id()));
create policy "push: own delete" on public.push_subscriptions
  for delete to authenticated using (profile_id = (select private.my_profile_id()));

create table public.notifications (
  id          bigint generated always as identity primary key,
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  kind        text not null,
  session_id  uuid references public.sessions (id) on delete cascade,
  data        jsonb not null default '{}',
  -- Same key = sent once (reminders, "you're on the list").
  dedupe      text,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);
create unique index notifications_dedupe on public.notifications (dedupe) where dedupe is not null;
create index notifications_unsent on public.notifications (created_at) where sent_at is null;
alter table public.notifications enable row level security;
create policy "notifications: own read" on public.notifications
  for select to authenticated using (profile_id = (select private.my_profile_id()));

-- This device gets my notifications (a device that was someone else's moves to me).
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if coalesce(p_endpoint, '') !~ '^https://' or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then
    raise exception 'invalid' using errcode = '22023';
  end if;
  insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth)
  values (me, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set profile_id = excluded.profile_id, p256dh = excluded.p256dh, auth = excluded.auth;
end
$$;
revoke all on function public.save_push_subscription(text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;

-- ---------- helpers ----------

-- How a person on a list is named in a notification.
create function private.attendee_label(a uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(p.display_name, nullif(btrim(p.first_name || ' ' || p.last_name), ''), at.raw_name)
  from public.attendees at left join public.profiles p on p.id = at.profile_id
  where at.id = a
$$;

create function private.seat_label(t uuid) returns text
language sql stable security definer set search_path = '' as $$
  select seat_row || seat_number from public.tickets where id = t
$$;

create function private.notify(p uuid, k text, s uuid, d jsonb, key text default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p is null or p is not distinct from private.my_profile_id() then return; end if;
  insert into public.notifications (profile_id, kind, session_id, data, dedupe)
  values (p, k, s, coalesce(d, '{}'), key)
  on conflict (dedupe) where dedupe is not null do nothing;
end
$$;

-- Ask the app to send what's waiting (no-op until Vault has the app URL and secret).
create function private.kick_push() returns void
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select decrypted_secret from vault.decrypted_secrets where name = 'app_url');
  secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret');
begin
  if base is null or secret is null then return; end if;
  perform net.http_post(
    url := rtrim(base, '/') || '/api/push/send',
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json'),
    body := '{}'::jsonb
  );
end
$$;

create function private.notifications_inserted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from inserted) then perform private.kick_push(); end if;
  return null;
end
$$;
create trigger notifications_kick after insert on public.notifications
  referencing new table as inserted
  for each statement execute function private.notifications_inserted();

-- ---------- events ----------

-- Seats: checked at commit, so a swap (two updates) reads as "your seat is now X", and losing
-- a seat is only told when no seat is left in that session.
create function private.seat_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  new_p uuid;
  old_p uuid;
begin
  if tg_op = 'UPDATE' and new.attendee_id is not distinct from old.attendee_id then return null; end if;
  -- Only if the seat still belongs to that person at commit.
  if new.attendee_id is not null
     and exists (select 1 from public.tickets t where t.id = new.id and t.attendee_id = new.attendee_id) then
    select profile_id into new_p from public.attendees where id = new.attendee_id;
    perform private.notify(new_p, 'seat_assigned', new.session_id, jsonb_build_object('seat', private.seat_label(new.id)));
  end if;
  if tg_op = 'UPDATE' and old.attendee_id is not null then
    select profile_id into old_p from public.attendees where id = old.attendee_id;
    if old_p is not null and old_p is distinct from new_p and not exists (
      select 1 from public.tickets t join public.attendees a on a.id = t.attendee_id
      where t.session_id = new.session_id and a.profile_id = old_p
    ) then
      perform private.notify(old_p, 'seat_removed', new.session_id, jsonb_build_object('seat', private.seat_label(new.id)));
    end if;
  end if;
  return null;
end
$$;
create constraint trigger tickets_seat_notify
  after insert or update of attendee_id on public.tickets
  deferrable initially deferred
  for each row execute function private.seat_changed();

-- On a list: once per person and session, however often the list is re-saved.
create function private.attendee_listed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.profile_id is not null and (tg_op = 'INSERT' or old.profile_id is distinct from new.profile_id) then
    perform private.notify(new.profile_id, 'listed', new.session_id, '{}'::jsonb,
                           'listed:' || new.session_id || ':' || new.profile_id);
  end if;
  return null;
end
$$;
create trigger attendees_listed_notify
  after insert or update of profile_id on public.attendees
  for each row execute function private.attendee_listed();

-- Swaps: proposed to the other person (or to the hosts when only an approver decides), and
-- refused back to whoever asked.
create function private.swap_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  d jsonb;
  h uuid;
begin
  d := jsonb_build_object(
    'from', private.attendee_label(new.from_attendee),
    'to', private.attendee_label(new.to_attendee),
    'fromSeat', private.seat_label(new.from_ticket),
    'toSeat', private.seat_label(new.to_ticket));
  if tg_op = 'INSERT' and new.status = 'pending' then
    if new.policy <> 'admin' then
      perform private.notify((select profile_id from public.attendees where id = new.to_attendee), 'swap_proposed', new.session_id, d);
    else
      for h in select profile_id from public.session_hosts where session_id = new.session_id loop
        perform private.notify(h, 'swap_approval', new.session_id, d);
      end loop;
    end if;
  elsif tg_op = 'UPDATE' and old.status = 'pending' and new.status = 'rejected' then
    perform private.notify((select profile_id from public.attendees where id = new.from_attendee), 'swap_rejected', new.session_id, d);
  end if;
  return null;
end
$$;
create trigger swap_requests_notify
  after insert or update of status on public.swap_requests
  for each row execute function private.swap_notify();

-- ---------- reminders (every 5 minutes) ----------

create function private.queue_reminders() returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (profile_id, kind, session_id, dedupe)
  select distinct a.profile_id, 'reminder', s.id, 'reminder:' || s.id || ':' || a.profile_id
  from public.sessions s join public.attendees a on a.session_id = s.id
  where a.profile_id is not null
    and s.starts_at > now() and s.starts_at <= now() + interval '30 minutes'
  on conflict (dedupe) where dedupe is not null do nothing;
  -- Old notifications aren't needed (dedupe keys of past sessions included).
  delete from public.notifications where created_at < now() - interval '30 days';
end
$$;

select cron.schedule('push-reminders', '*/5 * * * *', $$select private.queue_reminders()$$);
