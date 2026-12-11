-- Guests are profiles; group setting for admins becoming hosts.
--
-- * "Guest" on a list now creates a guest profile (is_guest): name (surname optional) and
--   nicknames, no emails/phones, can't log in. It joins the session's groups so the same name
--   matches next time. A group admin can make it a real profile, or merge it into an existing
--   one (merge_conflicts lists sessions where that would put someone twice; the merge then
--   drops the guest from those, freeing the seat).
-- * groups.admins_auto_host (Advanced, default on): admins of the group who are put on a
--   session's list become hosts of that session.

alter table public.groups add column admins_auto_host boolean not null default true;

alter table public.profiles add column is_guest boolean not null default false;
alter table public.profiles drop constraint profiles_last_name_check;
alter table public.profiles add constraint profiles_last_name_check
  check (is_guest or btrim(last_name) <> '');

-- Guests have no contacts.
create function private.no_guest_contacts() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.profiles where id = new.profile_id and is_guest) then
    raise exception 'guests have no contacts' using errcode = '22023';
  end if;
  return new;
end
$$;
create trigger no_guest_emails before insert on public.profile_emails
  for each row execute function private.no_guest_contacts();
create trigger no_guest_phones before insert on public.profile_phones
  for each row execute function private.no_guest_contacts();
revoke execute on function private.no_guest_contacts() from public, anon, authenticated;

-- A guest profile for a session: "Tia Rosa" → first "Tia", last "Rosa"; joins the session's groups.
create function private.create_guest(s uuid, nm text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  parts text[] := regexp_split_to_array(btrim(nm), '\s+');
  pid uuid;
begin
  insert into public.profiles (first_name, last_name, is_guest, created_by)
  values (parts[1], array_to_string(parts[2:], ' '), true, private.my_profile_id())
  returning id into pid;
  insert into public.group_members (group_id, profile_id, role)
  select sg.group_id, pid, 'member' from public.session_groups sg where sg.session_id = s
  on conflict do nothing;
  return pid;
end
$$;
revoke execute on function private.create_guest(uuid, text) from public, anon, authenticated;

-- Existing guest entries (no profile) become guest profiles.
do $$
declare a record;
begin
  for a in select id, session_id, raw_name from public.attendees where profile_id is null loop
    update public.attendees
    set profile_id = private.create_guest(a.session_id, a.raw_name), match_status = 'guest'
    where id = a.id;
  end loop;
end
$$;

-- ---------- save_session_list: guests are profiles; admins_auto_host ----------

-- p_entries: [{ "name": "Zé", "profile_id": "<uuid>" | null }] in list order (null = new guest).
create or replace function public.save_session_list(p_session_id uuid, p_entries jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  lid uuid;
  n_seats integer;
  e jsonb;
  i integer := 0;
  nm text;
  pid uuid;
  aid uuid;
  old_pid uuid;
  keep uuid[] := '{}';
  dropped_guests uuid[] := '{}';
  before uuid[];
  hosts_added integer := 0;
  assigned integer := 0;
  tid uuid;
begin
  if not private.is_session_host(p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(p_entries) <> 'array' then raise exception 'entries must be an array' using errcode = '22023'; end if;
  perform 1 from public.sessions where id = p_session_id for update;

  select id into lid from public.session_lists where session_id = p_session_id and is_main;
  if lid is null then
    insert into public.session_lists (session_id, is_main, owner_profile_id)
    values (p_session_id, true, private.my_profile_id()) returning id into lid;
  end if;

  select count(*) into n_seats from public.tickets where list_id = lid;
  if jsonb_array_length(p_entries) > n_seats then
    raise exception 'more people (%) than seats (%)', jsonb_array_length(p_entries), n_seats
      using errcode = 'P0413';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_entries) x
    where nullif(x->>'profile_id', '') is not null
    group by x->>'profile_id' having count(*) > 1
  ) then
    raise exception 'same person twice' using errcode = '22023';
  end if;

  select coalesce(array_agg(profile_id), '{}') into before
  from public.attendees where list_id = lid and profile_id is not null;

  for e in select value from jsonb_array_elements(p_entries) loop
    nm := btrim(coalesce(e->>'name', ''));
    if nm = '' then raise exception 'empty name' using errcode = '22023'; end if;
    pid := nullif(e->>'profile_id', '')::uuid;
    if pid is not null and not private.can_list_profile(p_session_id, pid) then
      raise exception 'person not in the session''s groups' using errcode = '22023';
    end if;

    -- Keep the same attendee (and so the same seat): same person, else a guest on this list
    -- with the same name (e.g. a guest now matched to a real profile).
    aid := null;
    if pid is not null then
      select id into aid from public.attendees where list_id = lid and profile_id = pid;
    end if;
    if aid is null then
      select a.id into aid from public.attendees a
      join public.profiles p on p.id = a.profile_id
      where a.list_id = lid and p.is_guest and lower(a.raw_name) = lower(nm) and not (a.id = any (keep))
        and (pid is null or not (a.profile_id = any (
          select nullif(x->>'profile_id', '')::uuid from jsonb_array_elements(p_entries) x
          where nullif(x->>'profile_id', '') is not null)))
      order by a.position limit 1;
    end if;

    if aid is not null then
      select profile_id into old_pid from public.attendees where id = aid;
      if pid is null then pid := old_pid; end if;
      if old_pid is distinct from pid then dropped_guests := dropped_guests || old_pid; end if;
      update public.attendees set position = i, raw_name = nm, profile_id = pid where id = aid;
    else
      if pid is null then pid := private.create_guest(p_session_id, nm); end if;
      insert into public.attendees (session_id, list_id, position, raw_name, profile_id)
      values (p_session_id, lid, i, nm, pid)
      returning id into aid;
    end if;
    update public.attendees
    set match_status = case when (select is_guest from public.profiles where id = pid) then 'guest' else 'matched' end::public.match_status
    where id = aid;
    keep := keep || aid;
    i := i + 1;
  end loop;

  -- Removed people: their seat becomes free (tickets.attendee_id is set null).
  delete from public.attendees where list_id = lid and not (id = any (keep));

  -- A placeholder guest replaced by a real person and on no other list is not needed anymore.
  delete from public.profiles p
  where p.id = any (dropped_guests) and p.is_guest
    and not exists (select 1 from public.attendees a where a.profile_id = p.id);

  -- Newcomers take the first free seats, in list order.
  for aid in
    select a.id from public.attendees a
    where a.list_id = lid and not exists (select 1 from public.tickets t where t.attendee_id = a.id)
    order by a.position
  loop
    select id into tid from public.tickets
    where list_id = lid and attendee_id is null
    order by private.ticket_order(seat_row, seat_number) limit 1;
    update public.tickets set attendee_id = aid, assigned_at = now() where id = tid;
    assigned := assigned + 1;
  end loop;

  -- Admins of a linked group that has admins_auto_host, newly on the list, become hosts once.
  with added as (
    insert into public.session_hosts (session_id, profile_id)
    select p_session_id, a.profile_id from public.attendees a
    where a.list_id = lid and a.profile_id is not null and not (a.profile_id = any (before))
      and exists (
        select 1 from public.session_groups sg
        join public.groups g on g.id = sg.group_id
        join public.group_members gm on gm.group_id = sg.group_id
        where sg.session_id = p_session_id and g.admins_auto_host
          and gm.profile_id = a.profile_id and gm.role = 'admin'
      )
    on conflict do nothing
    returning 1
  )
  select count(*) into hosts_added from added;

  update public.session_lists
  set raw_text = coalesce((
        select string_agg(x->>'name', E'\n' order by ord)
        from jsonb_array_elements(p_entries) with ordinality as t(x, ord)), ''),
      updated_at = now()
  where id = lid;

  return jsonb_build_object('people', i, 'seats', n_seats, 'assigned', assigned, 'hosts_added', hosts_added);
end
$$;

-- ---------- guests: make real / merge ----------

drop function public.promote_guest(uuid, text, text, uuid);

-- Admin of at least one / every group the person is in (and they are in one), or site admin.
create function private.admins_some_group_of(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_site_admin() or exists (
    select 1 from public.group_members gm where gm.profile_id = p and private.is_group_admin(gm.group_id))
$$;
create function private.admins_every_group_of(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_site_admin() or (
    exists (select 1 from public.group_members where profile_id = p)
    and not exists (
      select 1 from public.group_members gm where gm.profile_id = p and not private.is_group_admin(gm.group_id))
  )
$$;
revoke execute on function private.admins_some_group_of(uuid) from public, anon;
revoke execute on function private.admins_every_group_of(uuid) from public, anon;
grant execute on function private.admins_some_group_of(uuid) to authenticated;
grant execute on function private.admins_every_group_of(uuid) to authenticated;

-- A guest becomes a real profile (first and last name required). Emails can then be added.
create function public.make_profile_real(p_profile_id uuid, p_first text, p_last text)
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
  update public.profiles set first_name = btrim(p_first), last_name = btrim(p_last), is_guest = false
  where id = p_profile_id;
  update public.attendees set match_status = 'matched' where profile_id = p_profile_id;
end
$$;

-- Sessions where merging guest p_from into p_into would put the same person twice.
create function public.merge_conflicts(p_from uuid, p_into uuid)
returns table (session_id uuid, film_title text, starts_at timestamptz, guest_seat text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.admins_every_group_of(p_from) or not private.can_see_profile(p_into) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select s.id, s.film_title, s.starts_at,
           (select t.seat_row || t.seat_number from public.tickets t where t.attendee_id = a.id)
    from public.attendees a
    join public.sessions s on s.id = a.session_id
    where a.profile_id = p_from
      and exists (select 1 from public.attendees b where b.session_id = a.session_id and b.profile_id = p_into)
    order by s.starts_at;
end
$$;

-- Merge guest p_from into p_into: seats, groups and nicknames move over (the guest's name
-- becomes a group nickname, so it matches next time); where both were on the same session the
-- guest's place is dropped (seat freed). The guest profile is deleted.
create function public.merge_profiles(p_from uuid, p_into uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  g public.profiles;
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

  with d as (
    delete from public.attendees a
    where a.profile_id = p_from
      and exists (select 1 from public.attendees b where b.session_id = a.session_id and b.profile_id = p_into)
    returning 1
  ) select count(*) into dropped from d;
  update public.attendees a set profile_id = p_into,
    match_status = case when (select is_guest from public.profiles where id = p_into) then 'guest' else 'matched' end::public.match_status
  where a.profile_id = p_from;

  insert into public.group_members (group_id, profile_id, role)
  select group_id, p_into, 'member' from public.group_members where profile_id = p_from
  on conflict do nothing;

  -- The guest's nicknames, and the guest's name as a nickname in each of its groups.
  insert into public.profile_nicknames (profile_id, nickname, group_id)
  select p_into, nickname, group_id from public.profile_nicknames where profile_id = p_from
  on conflict do nothing;
  insert into public.profile_nicknames (profile_id, nickname, group_id)
  select p_into, btrim(g.first_name || ' ' || g.last_name), gm.group_id
  from public.group_members gm
  join public.profiles t on t.id = p_into
  where gm.profile_id = p_from
    and lower(btrim(g.first_name || ' ' || g.last_name)) <> lower(t.first_name || ' ' || t.last_name)
  on conflict do nothing;

  update public.access_log set profile_id = p_into where profile_id = p_from;
  delete from public.profiles where id = p_from;
  return dropped;
end
$$;

revoke execute on function public.make_profile_real(uuid, text, text) from public, anon;
revoke execute on function public.merge_conflicts(uuid, uuid) from public, anon;
revoke execute on function public.merge_profiles(uuid, uuid) from public, anon;
grant execute on function public.make_profile_real(uuid, text, text) to authenticated;
grant execute on function public.merge_conflicts(uuid, uuid) to authenticated;
grant execute on function public.merge_profiles(uuid, uuid) to authenticated;
