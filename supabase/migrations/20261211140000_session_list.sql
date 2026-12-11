-- Phase 4c: the list of people and seat assignment.
--
-- The host types the list (one name per line). The app matches names to profiles; the host
-- resolves what is ambiguous or unknown (pick a person or keep as guest) and saves.
-- save_session_list keeps existing assignments: removed people free their seat, newcomers
-- take the first free seats in ticket order (row, then seat), more people than seats is an
-- error. Hosts can swap/move seats by hand and turn a guest into a profile.
--
-- Hosts: only the creator and the people added as hosts. A group admin put on the list
-- becomes a host (a real row, so they can be removed like anyone else). The old implicit rule
-- (every admin of a linked group is a host) is gone.

create or replace function private.is_session_host(s uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_site_admin()
    or exists (
      select 1 from public.session_hosts
      where session_id = s and profile_id = private.my_profile_id()
    )
$$;

-- Ticket order used for assignment: row (shorter first: Z before AA), then seat.
create function private.ticket_order(r text, n integer) returns text
language sql immutable set search_path = '' as $$
  select lpad(length(r)::text, 2, '0') || upper(r) || lpad(n::text, 4, '0')
$$;

-- People the host may put on the list: members of the session's groups, or people already on it.
create function private.can_list_profile(s uuid, p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_site_admin()
    or exists (
      select 1 from public.session_groups sg
      join public.group_members gm on gm.group_id = sg.group_id
      where sg.session_id = s and gm.profile_id = p
    )
    or exists (select 1 from public.attendees where session_id = s and profile_id = p)
$$;

-- p_entries: [{ "name": "Zé", "profile_id": "<uuid>" | null }] in list order (null = guest).
create function public.save_session_list(p_session_id uuid, p_entries jsonb)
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
  keep uuid[] := '{}';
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

    -- Keep the same attendee (and so the same seat): same person, else a guest with the
    -- same name (e.g. a guest now matched to a profile).
    aid := null;
    if pid is not null then
      select id into aid from public.attendees where list_id = lid and profile_id = pid;
    end if;
    if aid is null then
      select id into aid from public.attendees
      where list_id = lid and profile_id is null and lower(raw_name) = lower(nm) and not (id = any (keep))
      order by position limit 1;
    end if;

    if aid is not null then
      update public.attendees
      set position = i, raw_name = nm, profile_id = pid,
          match_status = case when pid is null then 'guest' else 'matched' end::public.match_status
      where id = aid;
    else
      insert into public.attendees (session_id, list_id, position, raw_name, profile_id, match_status)
      values (p_session_id, lid, i, nm, pid, case when pid is null then 'guest' else 'matched' end::public.match_status)
      returning id into aid;
    end if;
    keep := keep || aid;
    i := i + 1;
  end loop;

  -- Removed people: their seat becomes free (tickets.attendee_id is set null).
  delete from public.attendees where list_id = lid and not (id = any (keep));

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

  -- Group admins newly on the list become hosts (once; removing them later sticks).
  with added as (
    insert into public.session_hosts (session_id, profile_id)
    select p_session_id, a.profile_id from public.attendees a
    where a.list_id = lid and a.profile_id is not null and not (a.profile_id = any (before))
      and exists (
        select 1 from public.session_groups sg
        join public.group_members gm on gm.group_id = sg.group_id
        where sg.session_id = p_session_id and gm.profile_id = a.profile_id and gm.role = 'admin'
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

-- Swap the people on two seats of the same session (either seat may be free: that's a move).
create function public.swap_seats(p_ticket_a uuid, p_ticket_b uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.tickets;
  b public.tickets;
begin
  select * into a from public.tickets where id = p_ticket_a for update;
  select * into b from public.tickets where id = p_ticket_b for update;
  if a.id is null or b.id is null or a.session_id <> b.session_id then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  if not private.is_session_host(a.session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.tickets set attendee_id = null where id in (a.id, b.id);
  update public.tickets set attendee_id = b.attendee_id, assigned_at = case when b.attendee_id is null then null else now() end where id = a.id;
  update public.tickets set attendee_id = a.attendee_id, assigned_at = case when a.attendee_id is null then null else now() end where id = b.id;
end
$$;

-- Turn a guest on the list into a profile in one of the session's groups (host + admin of
-- that group). The name as typed becomes a group nickname, so it matches next time.
create function public.promote_guest(p_attendee_id uuid, p_first text, p_last text, p_group_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  att public.attendees;
  pid uuid;
begin
  select * into att from public.attendees where id = p_attendee_id for update;
  if att.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  if not private.is_session_host(att.session_id)
     or not (private.is_group_admin(p_group_id) or private.is_site_admin())
     or not exists (select 1 from public.session_groups where session_id = att.session_id and group_id = p_group_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if att.profile_id is not null then raise exception 'not a guest' using errcode = '22023'; end if;
  if coalesce(btrim(p_first), '') = '' or coalesce(btrim(p_last), '') = '' then
    raise exception 'first and last name are required' using errcode = '22023';
  end if;

  insert into public.profiles (first_name, last_name, created_by)
  values (btrim(p_first), btrim(p_last), private.my_profile_id()) returning id into pid;
  insert into public.group_members (group_id, profile_id, role) values (p_group_id, pid, 'member');
  if lower(att.raw_name) not in (lower(btrim(p_first)), lower(btrim(p_first) || ' ' || btrim(p_last))) then
    insert into public.profile_nicknames (profile_id, nickname, group_id)
    values (pid, att.raw_name, p_group_id) on conflict do nothing;
  end if;
  update public.attendees set profile_id = pid, match_status = 'matched' where id = att.id;
  return pid;
end
$$;

revoke execute on function private.ticket_order(text, integer) from public, anon;
revoke execute on function private.can_list_profile(uuid, uuid) from public, anon;
revoke execute on function public.save_session_list(uuid, jsonb) from public, anon;
revoke execute on function public.swap_seats(uuid, uuid) from public, anon;
revoke execute on function public.promote_guest(uuid, text, text, uuid) from public, anon;
grant execute on function private.ticket_order(text, integer) to authenticated;
grant execute on function private.can_list_profile(uuid, uuid) to authenticated;
grant execute on function public.save_session_list(uuid, jsonb) to authenticated;
grant execute on function public.swap_seats(uuid, uuid) to authenticated;
grant execute on function public.promote_guest(uuid, text, text, uuid) to authenticated;
