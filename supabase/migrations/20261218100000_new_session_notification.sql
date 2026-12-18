-- A new session (or a group newly linked to one) tells the group's members, once per person
-- and session: not the person who did it, not guests, not for sessions that already started,
-- and only if the group's members may see the session.

create function private.session_linked() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  s public.sessions;
  p uuid;
begin
  select * into s from public.sessions where id = new.session_id;
  if s.id is null or s.starts_at <= now() or s.group_visibility < 'session' then return null; end if;
  for p in
    select gm.profile_id from public.group_members gm
    join public.profiles pr on pr.id = gm.profile_id
    where gm.group_id = new.group_id and not pr.is_guest
  loop
    perform private.notify(p, 'new_session', s.id, '{}'::jsonb, 'new_session:' || s.id || ':' || p);
  end loop;
  return null;
end
$$;
revoke execute on function private.session_linked() from public, anon, authenticated;

create trigger session_groups_notify
  after insert on public.session_groups
  for each row execute function private.session_linked();
