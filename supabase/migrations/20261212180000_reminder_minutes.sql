-- Each person picks how long before a session the reminder comes (default 1 hour; 0 = none).
alter table public.profiles
  add column reminder_minutes integer not null default 60 check (reminder_minutes between 0 and 10080);

create function public.set_reminder_minutes(p_minutes integer)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_minutes is null or p_minutes < 0 or p_minutes > 10080 then
    raise exception 'invalid' using errcode = '22023';
  end if;
  update public.profiles set reminder_minutes = p_minutes where id = me;
end
$$;
revoke all on function public.set_reminder_minutes(integer) from public, anon;
grant execute on function public.set_reminder_minutes(integer) to authenticated;

create or replace function private.queue_reminders() returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (profile_id, kind, session_id, dedupe)
  select distinct a.profile_id, 'reminder', s.id, 'reminder:' || s.id || ':' || a.profile_id
  from public.sessions s
  join public.attendees a on a.session_id = s.id
  join public.profiles p on p.id = a.profile_id
  where p.reminder_minutes > 0
    and s.starts_at > now()
    and s.starts_at <= now() + make_interval(mins => p.reminder_minutes)
  on conflict (dedupe) where dedupe is not null do nothing;
  delete from public.notifications where created_at < now() - interval '30 days';
end
$$;

-- Every minute, so a reminder comes at the chosen time (not up to 5 minutes late).
select cron.unschedule('push-reminders');
select cron.schedule('push-reminders', '* * * * *', $$select private.queue_reminders()$$);
