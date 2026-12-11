-- Phase 5c: seat swap requests and check-in.
--
-- Someone on the list proposes swapping their seat with another person's. Who decides follows
-- the group setting (the strictest one when the session is in several groups):
--   both          the other person accepts
--   both_or_admin the other person accepts, or an approver approves
--   admin         an approver approves
-- Approvers: the session's hosts and the admins of its groups. An approver's own proposal
-- applies at once. A request is dropped ("stale") when either seat changes hands meanwhile.

create table public.swap_requests (
  id             uuid primary key default gen_random_uuid(),
  session_id     uuid not null references public.sessions (id) on delete cascade,
  from_ticket    uuid not null references public.tickets (id) on delete cascade,
  to_ticket      uuid not null references public.tickets (id) on delete cascade,
  from_attendee  uuid not null references public.attendees (id) on delete cascade,
  to_attendee    uuid not null references public.attendees (id) on delete cascade,
  policy         public.swap_policy not null,
  status         text not null default 'pending'
                 check (status in ('pending', 'applied', 'rejected', 'cancelled', 'stale')),
  created_at     timestamptz not null default now(),
  decided_by     uuid references public.profiles (id) on delete set null,
  decided_at     timestamptz
);
-- One open proposal per person (a new one replaces it).
create unique index swap_requests_one_open on public.swap_requests (from_attendee) where status = 'pending';
create index on public.swap_requests (session_id) where status = 'pending';

-- ---------- helpers ----------

create function private.swap_policy_of(s uuid) returns public.swap_policy
language sql stable security definer set search_path = '' as $$
  select case
    when bool_or(g.swap_policy = 'admin') then 'admin'::public.swap_policy
    when bool_or(g.swap_policy = 'both') then 'both'::public.swap_policy
    else 'both_or_admin'::public.swap_policy
  end
  from public.session_groups sg join public.groups g on g.id = sg.group_id
  where sg.session_id = s
$$;

create function private.can_approve_swaps(s uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_session_host(s) or exists (
    select 1 from public.session_groups sg where sg.session_id = s and private.is_group_admin(sg.group_id)
  )
$$;

create function private.can_see_swap(r uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.swap_requests q
    join public.attendees fa on fa.id = q.from_attendee
    join public.attendees ta on ta.id = q.to_attendee
    where q.id = r and (
      private.can_approve_swaps(q.session_id)
      or fa.profile_id = private.my_profile_id()
      or ta.profile_id = private.my_profile_id()
    )
  )
$$;

alter table public.swap_requests enable row level security;
create policy "swap requests: read" on public.swap_requests
  for select to authenticated using (private.can_see_swap(id));
grant select on public.swap_requests to authenticated;
grant all on public.swap_requests to service_role;

-- Swap the people on two seats (either may be free). No permission check: callers check.
create function private.do_swap(p_a uuid, p_b uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.tickets;
  b public.tickets;
begin
  select * into a from public.tickets where id = p_a for update;
  select * into b from public.tickets where id = p_b for update;
  update public.tickets set attendee_id = null where id in (a.id, b.id);
  update public.tickets set attendee_id = b.attendee_id, assigned_at = case when b.attendee_id is null then null else now() end where id = a.id;
  update public.tickets set attendee_id = a.attendee_id, assigned_at = case when a.attendee_id is null then null else now() end where id = b.id;
end
$$;

-- Carry out a pending request (if its seats are still as proposed).
create function private.apply_swap(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  q public.swap_requests;
begin
  select * into q from public.swap_requests where id = p_id for update;
  if q.status <> 'pending' then return q.status; end if;
  if not exists (select 1 from public.tickets where id = q.from_ticket and attendee_id = q.from_attendee)
     or not exists (select 1 from public.tickets where id = q.to_ticket and attendee_id = q.to_attendee) then
    update public.swap_requests set status = 'stale', decided_at = now() where id = p_id;
    return 'stale';
  end if;
  -- Marked first, so the seat changes below only make *other* requests stale.
  update public.swap_requests set status = 'applied', decided_by = private.my_profile_id(), decided_at = now() where id = p_id;
  perform private.do_swap(q.from_ticket, q.to_ticket);
  return 'applied';
end
$$;

-- Any change of who sits where drops the requests that assumed the old seats.
create function private.stale_swaps() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.swap_requests set status = 'stale', decided_at = now()
  where status = 'pending'
    and ((from_ticket = new.id and from_attendee is distinct from new.attendee_id)
      or (to_ticket = new.id and to_attendee is distinct from new.attendee_id));
  return new;
end
$$;
create trigger stale_swaps after update of attendee_id on public.tickets
  for each row execute function private.stale_swaps();

-- Hosts' direct swaps go through the same code.
create or replace function public.swap_seats(p_ticket_a uuid, p_ticket_b uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.tickets;
  b public.tickets;
begin
  select * into a from public.tickets where id = p_ticket_a;
  select * into b from public.tickets where id = p_ticket_b;
  if a.id is null or b.id is null or a.session_id <> b.session_id then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  if not private.is_session_host(a.session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.do_swap(a.id, b.id);
end
$$;

-- ---------- what people call ----------

-- Propose swapping my seat with someone else's. Returns 'applied' or 'pending'.
create function public.request_swap(p_my_ticket uuid, p_their_ticket uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  mine public.tickets;
  theirs public.tickets;
  me_att uuid;
  req uuid;
begin
  select * into mine from public.tickets where id = p_my_ticket;
  select * into theirs from public.tickets where id = p_their_ticket;
  if mine.id is null or theirs.id is null or mine.session_id <> theirs.session_id or mine.id = theirs.id then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  select a.id into me_att from public.attendees a
  where a.id = mine.attendee_id and a.profile_id = private.my_profile_id();
  if me_att is null then raise exception 'not your seat' using errcode = '42501'; end if;
  if theirs.attendee_id is null or theirs.attendee_id = me_att then
    raise exception 'nobody to swap with' using errcode = '22023';
  end if;

  -- A new proposal replaces my previous one.
  update public.swap_requests set status = 'cancelled', decided_at = now()
  where from_attendee = me_att and status = 'pending';
  insert into public.swap_requests (session_id, from_ticket, to_ticket, from_attendee, to_attendee, policy)
  values (mine.session_id, mine.id, theirs.id, me_att, theirs.attendee_id, private.swap_policy_of(mine.session_id))
  returning swap_requests.id into req;

  if private.can_approve_swaps(mine.session_id) then return private.apply_swap(req); end if;
  return 'pending';
end
$$;

-- The other person answers (when the policy lets them decide).
create function public.respond_swap(p_id uuid, p_accept boolean)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  q public.swap_requests;
begin
  select * into q from public.swap_requests where id = p_id and status = 'pending';
  if q.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.attendees where id = q.to_attendee and profile_id = private.my_profile_id()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not p_accept then
    update public.swap_requests set status = 'rejected', decided_by = private.my_profile_id(), decided_at = now() where id = p_id;
    return 'rejected';
  end if;
  if q.policy = 'admin' then raise exception 'an admin decides' using errcode = '42501'; end if;
  return private.apply_swap(p_id);
end
$$;

-- An approver decides (when the policy allows approvers).
create function public.decide_swap(p_id uuid, p_approve boolean)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  q public.swap_requests;
begin
  select * into q from public.swap_requests where id = p_id and status = 'pending';
  if q.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  if not private.can_approve_swaps(q.session_id) or q.policy = 'both' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not p_approve then
    update public.swap_requests set status = 'rejected', decided_by = private.my_profile_id(), decided_at = now() where id = p_id;
    return 'rejected';
  end if;
  return private.apply_swap(p_id);
end
$$;

create function public.cancel_swap(p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.swap_requests q set status = 'cancelled', decided_at = now()
  where q.id = p_id and q.status = 'pending'
    and exists (select 1 from public.attendees a where a.id = q.from_attendee and a.profile_id = private.my_profile_id());
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
end
$$;

-- Check-in: mark myself (p_attendee_id null) or, as a host, anyone on the list.
create function public.check_in(p_session_id uuid, p_attendee_id uuid default null, p_arrived boolean default true)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
begin
  if p_attendee_id is null then
    select id into target from public.attendees
    where session_id = p_session_id and profile_id = private.my_profile_id();
  elsif private.is_session_host(p_session_id) then
    select id into target from public.attendees where id = p_attendee_id and session_id = p_session_id;
  else
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if target is null then raise exception 'not on the list' using errcode = 'P0002'; end if;
  update public.attendees set checked_in_at = case when p_arrived then now() end where id = target;
end
$$;

revoke execute on function private.do_swap(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.apply_swap(uuid) from public, anon, authenticated;
revoke execute on function private.swap_policy_of(uuid) from public, anon;
revoke execute on function private.can_approve_swaps(uuid) from public, anon;
revoke execute on function private.can_see_swap(uuid) from public, anon;
grant execute on function private.swap_policy_of(uuid) to authenticated;
grant execute on function private.can_approve_swaps(uuid) to authenticated;
grant execute on function private.can_see_swap(uuid) to authenticated;

revoke execute on function public.request_swap(uuid, uuid) from public, anon;
revoke execute on function public.respond_swap(uuid, boolean) from public, anon;
revoke execute on function public.decide_swap(uuid, boolean) from public, anon;
revoke execute on function public.cancel_swap(uuid) from public, anon;
revoke execute on function public.check_in(uuid, uuid, boolean) from public, anon;
grant execute on function public.request_swap(uuid, uuid) to authenticated;
grant execute on function public.respond_swap(uuid, boolean) to authenticated;
grant execute on function public.decide_swap(uuid, boolean) to authenticated;
grant execute on function public.cancel_swap(uuid) to authenticated;
grant execute on function public.check_in(uuid, uuid, boolean) to authenticated;
