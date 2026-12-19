-- Paying each other back. Each seat is paid to whoever bought it: the person who uploaded
-- its PDF unless a host says otherwise (tickets.buyer_id). Each person on a list is either
-- paid up or not (attendees.paid_at); the person who was paid, or a host, ticks it. A buyer
-- owes nothing for their own seats. People can give a Revolut username and an MB WAY number
-- (default: their first phone), shown only to people who owe them money.

alter table public.tickets add column buyer_id uuid references public.profiles (id) on delete set null;
alter table public.attendees
  add column paid_at timestamptz,
  add column paid_marked_by uuid references public.profiles (id) on delete set null;
-- Own table (not profiles, which group members can read): only I read mine; people who owe
-- me get them through payment_details.
create table public.payment_settings (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  revolut_username text check (revolut_username ~ '^[A-Za-z0-9._-]{2,40}$'),
  mbway_phone text check (mbway_phone ~ '^\+?[0-9 ()-]{6,20}$')
);
alter table public.payment_settings enable row level security;
create policy "payment_settings: read own" on public.payment_settings
  for select to authenticated using (profile_id = private.my_profile_id());
revoke all on public.payment_settings from anon, authenticated;
grant select on public.payment_settings to authenticated;

-- Who bought a ticket: the one set by a host, else whoever uploaded it.
create function private.ticket_buyer(t uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(tk.buyer_id, sf.uploaded_by)
  from public.tickets tk left join public.source_files sf on sf.id = tk.source_file_id
  where tk.id = t
$$;
revoke execute on function private.ticket_buyer(uuid) from public, anon, authenticated;

-- A buyer must be someone of the session (on its list or a host), so payment details never
-- reach people outside it.
create function private.check_ticket_buyer() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.buyer_id is not null and (tg_op = 'INSERT' or new.buyer_id is distinct from old.buyer_id)
     and not exists (select 1 from public.attendees where session_id = new.session_id and profile_id = new.buyer_id)
     and not exists (select 1 from public.session_hosts where session_id = new.session_id and profile_id = new.buyer_id) then
    raise exception 'the buyer must be on the list or a host' using errcode = '22023';
  end if;
  return new;
end
$$;
create trigger tickets_check_buyer before insert or update of buyer_id on public.tickets
  for each row execute function private.check_ticket_buyer();

-- Everything needed to work out who owes whom in some sessions (all of mine when null):
-- sessions where I'm on the list, host, or bought a ticket.
create function public.money_rows(p_session_ids uuid[] default null)
returns table (
  session_id uuid, ticket_id uuid, ticket_type text, price_cents integer,
  buyer_id uuid, buyer_name text,
  attendee_id uuid, profile_id uuid, person_name text, paid boolean
)
language sql stable security definer set search_path = '' as $$
  with mine as (
    select s.id from public.sessions s
    where (p_session_ids is null or s.id = any (p_session_ids))
      and (private.is_attendee(s.id) or private.is_session_host(s.id)
           or exists (select 1 from public.tickets t where t.session_id = s.id and private.ticket_buyer(t.id) = private.my_profile_id()))
  )
  select t.session_id, t.id, t.ticket_type, pr.price_cents,
         private.ticket_buyer(t.id),
         (select coalesce(b.display_name, nullif(btrim(b.first_name || ' ' || b.last_name), ''), '?') from public.profiles b where b.id = private.ticket_buyer(t.id)),
         a.id, a.profile_id,
         coalesce(p.display_name, nullif(btrim(p.first_name || ' ' || p.last_name), ''), a.raw_name),
         a.paid_at is not null
  from public.tickets t
  join mine on mine.id = t.session_id
  left join public.ticket_prices pr on pr.ticket_id = t.id
  left join public.attendees a on a.id = t.attendee_id
  left join public.profiles p on p.id = a.profile_id
$$;

-- Payment details of people I owe for a seat (or my own).
create function public.payment_details(p_profile_ids uuid[])
returns table (profile_id uuid, revolut_username text, mbway_phone text)
language sql stable security definer set search_path = '' as $$
  select p.id, ps.revolut_username,
         coalesce(ps.mbway_phone, (select ph.phone from public.profile_phones ph where ph.profile_id = p.id order by ph.created_at limit 1))
  from public.profiles p
  left join public.payment_settings ps on ps.profile_id = p.id
  where p.id = any (p_profile_ids)
    and (p.id = private.my_profile_id() or exists (
      select 1 from public.tickets t join public.attendees a on a.id = t.attendee_id
      where a.profile_id = private.my_profile_id() and private.ticket_buyer(t.id) = p.id))
$$;

-- Tick (or untick) people as paid: the buyer of one of their seats, or a host. When two
-- people sit on each other's tickets only the difference is paid, so whoever receives it
-- also ticks themselves (their seat's buyer sits on a seat they bought).
create function public.set_paid(p_attendee_ids uuid[], p_paid boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
  n integer;
begin
  if exists (
    select 1 from public.attendees a
    where a.id = any (p_attendee_ids)
      and not private.is_session_host(a.session_id)
      and not exists (select 1 from public.tickets t where t.attendee_id = a.id and private.ticket_buyer(t.id) = me)
      and not (a.profile_id = me and exists (
        select 1 from public.tickets t
        join public.attendees b on b.session_id = a.session_id and b.profile_id = private.ticket_buyer(t.id)
        join public.tickets t2 on t2.attendee_id = b.id
        where t.attendee_id = a.id and private.ticket_buyer(t2.id) = me))
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.attendees
  set paid_at = case when p_paid then coalesce(paid_at, now()) end,
      paid_marked_by = case when p_paid then coalesce(paid_marked_by, me) end
  where id = any (p_attendee_ids);
  get diagnostics n = row_count;
  return n;
end
$$;

create function public.set_payment_details(p_revolut text, p_mbway text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.my_profile_id() is null then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.payment_settings (profile_id, revolut_username, mbway_phone)
  values (private.my_profile_id(),
          nullif(btrim(ltrim(coalesce(p_revolut, ''), '@')), ''),
          nullif(btrim(coalesce(p_mbway, '')), ''))
  on conflict (profile_id) do update
  set revolut_username = excluded.revolut_username, mbway_phone = excluded.mbway_phone;
end
$$;

revoke execute on function public.money_rows(uuid[]) from public, anon;
revoke execute on function public.payment_details(uuid[]) from public, anon;
revoke execute on function public.set_paid(uuid[], boolean) from public, anon;
revoke execute on function public.set_payment_details(text, text) from public, anon;
grant execute on function public.money_rows(uuid[]) to authenticated;
grant execute on function public.payment_details(uuid[]) to authenticated;
grant execute on function public.set_paid(uuid[], boolean) to authenticated;
grant execute on function public.set_payment_details(text, text) to authenticated;

-- Sessions that already started are settled.
update public.attendees a set paid_at = now()
from public.sessions s
where s.id = a.session_id and s.starts_at < now() and a.paid_at is null;

-- The typed list can mark people as paid ("paid": true on an entry).
CREATE OR REPLACE FUNCTION public.save_session_list(p_session_id uuid, p_entries jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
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
  paid_ids uuid[] := '{}';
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
    -- "✅" next to the name on the typed list: this person has paid.
    if coalesce((e->>'paid')::boolean, false) then paid_ids := paid_ids || aid; end if;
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

  update public.attendees set paid_at = now(), paid_marked_by = private.my_profile_id()
  where id = any (paid_ids) and paid_at is null;

  update public.session_lists
  set raw_text = coalesce((
        select string_agg(x->>'name', E'\n' order by ord)
        from jsonb_array_elements(p_entries) with ordinality as t(x, ord)), ''),
      updated_at = now()
  where id = lid;

  return jsonb_build_object('people', i, 'seats', n_seats, 'assigned', assigned, 'hosts_added', hosts_added);
end
$$;

-- Merging a guest into someone also moves the tickets they bought.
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

  update public.tickets set buyer_id = p_into where buyer_id = p_from;
  update public.access_log set profile_id = p_into where profile_id = p_from;
  delete from public.profiles where id = p_from;
  return dropped;
end
$$;
