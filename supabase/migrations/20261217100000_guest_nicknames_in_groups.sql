-- A name typed on a session's list belongs to that session's groups, not everywhere: a guest
-- made from a list gets its nickname in each of the session's groups (global only if the
-- session has none), and a guest's global nicknames become its groups' ones when it is made
-- a real person or merged into someone. Existing nicknames made from lists move too.

create or replace function private.create_guest(s uuid, nm text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  pid uuid;
begin
  insert into public.profiles (first_name, last_name, is_guest, created_by)
  values ('', '', true, private.my_profile_id())
  returning id into pid;
  insert into public.group_members (group_id, profile_id, role)
  select sg.group_id, pid, 'member' from public.session_groups sg where sg.session_id = s
  on conflict do nothing;
  insert into public.profile_nicknames (profile_id, nickname, group_id)
  select pid, btrim(nm), sg.group_id from public.session_groups sg where sg.session_id = s
  on conflict do nothing;
  if not found then
    insert into public.profile_nicknames (profile_id, nickname) values (pid, btrim(nm));
  end if;
  return pid;
end
$$;

-- p's global nicknames → one per group p is in (kept global if p is in no group).
create function private.scope_nicknames_to_groups(p uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.group_members where profile_id = p) then return; end if;
  insert into public.profile_nicknames (profile_id, nickname, group_id)
  select n.profile_id, n.nickname, gm.group_id
  from public.profile_nicknames n join public.group_members gm on gm.profile_id = n.profile_id
  where n.profile_id = p and n.group_id is null
  on conflict do nothing;
  delete from public.profile_nicknames where profile_id = p and group_id is null;
end
$$;
revoke execute on function private.scope_nicknames_to_groups(uuid) from public, anon, authenticated;

create or replace function public.make_profile_real(p_profile_id uuid, p_first text, p_last text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles where id = p_profile_id and is_guest) then
    raise exception 'not a guest' using errcode = '22023';
  end if;
  if not private.admins_some_group_of(p_profile_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if coalesce(btrim(p_first), '') = '' or coalesce(btrim(p_last), '') = '' then
    raise exception 'first and last name are required' using errcode = '22023';
  end if;
  perform private.scope_nicknames_to_groups(p_profile_id);
  update public.profiles set first_name = btrim(p_first), last_name = btrim(p_last), is_guest = false
  where id = p_profile_id;
  update public.attendees set match_status = 'matched' where profile_id = p_profile_id;
end
$$;

-- Merging: scope the guest's nicknames to its groups first, so the target gets them per group.
create or replace function public.merge_profiles(p_from uuid, p_into uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  g public.profiles;
  grp uuid;
  dropped integer;
begin
  select * into g from public.profiles where id = p_from for update;
  if g.id is null or not g.is_guest then raise exception 'not a guest' using errcode = '22023'; end if;
  if p_from = p_into or not exists (select 1 from public.profiles where id = p_into) then
    raise exception 'invalid target' using errcode = '22023';
  end if;
  if not private.admins_every_group_of(p_from) or not private.can_see_profile(p_into) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not private.is_site_admin() and not exists (
    select 1 from public.group_members a join public.group_members b on b.group_id = a.group_id
    where a.profile_id = p_from and b.profile_id = p_into
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with d as (
    delete from public.attendees a
    where a.profile_id = p_from
      and exists (select 1 from public.attendees b where b.session_id = a.session_id and b.profile_id = p_into)
    returning 1
  ) select count(*) into dropped from d;
  update public.attendees a set profile_id = p_into,
    match_status = case when (select is_guest from public.profiles where id = p_into) then 'guest' else 'matched' end::public.match_status
  where a.profile_id = p_from;

  for grp in select group_id from public.group_members where profile_id = p_from loop
    perform private.add_or_invite(grp, p_into);
  end loop;

  -- The guest's nicknames (per group), and the guest's name as a nickname in each of its groups.
  perform private.scope_nicknames_to_groups(p_from);
  insert into public.profile_nicknames (profile_id, nickname, group_id)
  select p_into, nickname, group_id from public.profile_nicknames where profile_id = p_from
  on conflict do nothing;
  insert into public.profile_nicknames (profile_id, nickname, group_id)
  select p_into, btrim(g.first_name || ' ' || g.last_name), gm.group_id
  from public.group_members gm
  join public.profiles t on t.id = p_into
  where gm.profile_id = p_from
    and btrim(g.first_name || ' ' || g.last_name) <> ''
    and lower(btrim(g.first_name || ' ' || g.last_name)) <> lower(t.first_name || ' ' || t.last_name)
  on conflict do nothing;

  update public.access_log set profile_id = p_into where profile_id = p_from;
  delete from public.profiles where id = p_from;
  return dropped;
end
$$;

-- Existing ones: a global nickname written together with a list entry (same transaction)
-- came from a list; it moves to the person's groups.
with from_lists as (
  select n.id, n.profile_id, n.nickname
  from public.profile_nicknames n
  where n.group_id is null
    and exists (select 1 from public.attendees a where a.profile_id = n.profile_id and a.created_at = n.created_at)
    and exists (select 1 from public.group_members gm where gm.profile_id = n.profile_id)
), scoped as (
  insert into public.profile_nicknames (profile_id, nickname, group_id)
  select f.profile_id, f.nickname, gm.group_id
  from from_lists f join public.group_members gm on gm.profile_id = f.profile_id
  on conflict do nothing
)
delete from public.profile_nicknames where id in (select id from from_lists);
