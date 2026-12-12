-- Sessions I look after: I'm one of its hosts, or an admin of a group it's shared with. The
-- session lists (Sessions, history) show these besides the ones I'm on the list of, since
-- whoever fills a session's list needs to find it. Site admins aren't included by default
-- (they would get every session); they reach the rest from the admin pages.
create function public.my_hosted_sessions()
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select h.session_id from public.session_hosts h where h.profile_id = private.my_profile_id()
  union
  select sg.session_id from public.session_groups sg
  join public.group_members gm on gm.group_id = sg.group_id
  where gm.profile_id = private.my_profile_id() and gm.role = 'admin'
$$;

revoke execute on function public.my_hosted_sessions() from public, anon;
grant execute on function public.my_hosted_sessions() to authenticated;
