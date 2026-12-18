-- A session's hosts already know about it: no "new session" for them (e.g. when another host
-- links one more group).
create or replace function private.session_linked() returns trigger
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
      and not exists (select 1 from public.session_hosts h where h.session_id = s.id and h.profile_id = gm.profile_id)
  loop
    perform private.notify(p, 'new_session', s.id, '{}'::jsonb, 'new_session:' || s.id || ':' || p);
  end loop;
  return null;
end
$$;
