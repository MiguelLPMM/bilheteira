-- Nicknames are an admin tool (matching names in lists). People don't manage their own, and
-- everyone else sees one display name per person: their first nickname, the same everywhere.

-- Older imports wrote the same nickname both globally and for the group: keep the group one.
delete from public.profile_nicknames g
where g.group_id is null
  and exists (
    select 1 from public.profile_nicknames n
    where n.profile_id = g.profile_id and n.group_id is not null and lower(n.nickname) = lower(g.nickname)
  );

-- People no longer add nicknames to themselves.
drop policy if exists "nicknames: add own global" on public.profile_nicknames;

-- One name per person, whoever looks and wherever: the first nickname ever added (any group,
-- or global), else "first last". Only for people I may see.
create or replace function public.display_names(p_profile_ids uuid[])
returns table (profile_id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select p.id,
         coalesce(
           (select n.nickname from public.profile_nicknames n
            where n.profile_id = p.id order by n.created_at, n.id limit 1),
           nullif(btrim(p.first_name || ' ' || p.last_name), '')
         )
  from public.profiles p
  where p.id = any (p_profile_ids) and private.can_see_profile(p.id);
$$;
revoke all on function public.display_names(uuid[]) from public, anon;
grant execute on function public.display_names(uuid[]) to authenticated;
