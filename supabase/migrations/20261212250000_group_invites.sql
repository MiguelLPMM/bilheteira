-- Nobody joins a group without saying yes. A group admin who adds someone they don't "own"
-- (a person with a login, or in a group this admin doesn't administer) sends an invite; the
-- person accepts or declines it. Site admins still add people directly. The side doors that
-- could put someone in a group, on a list or among the hosts without that are closed too.

create table public.group_invites (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.groups (id) on delete cascade,
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  invited_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (group_id, profile_id)
);
alter table public.group_invites enable row level security;
grant select, delete on public.group_invites to authenticated;
grant all on public.group_invites to service_role;

create policy "invites: invitee and group admins read" on public.group_invites
  for select to authenticated
  using (profile_id = (select private.my_profile_id()) or private.is_group_admin(group_id) or (select private.is_site_admin()));
create policy "invites: invitee declines, group admins cancel" on public.group_invites
  for delete to authenticated
  using (profile_id = (select private.my_profile_id()) or private.is_group_admin(group_id) or (select private.is_site_admin()));

-- Put p in group g, or invite them. Returns 'already', 'member' or 'invited'. The caller
-- has already checked that I administer g.
create function private.add_or_invite(g uuid, p uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
  owned boolean;
  inserted uuid;
begin
  if exists (select 1 from public.group_members where group_id = g and profile_id = p) then
    return 'already';
  end if;
  owned := private.is_site_admin() or (
    not exists (select 1 from public.profile_logins where profile_id = p)
    and not exists (select 1 from public.group_members gm where gm.profile_id = p and not private.is_group_admin(gm.group_id))
  );
  if owned then
    insert into public.group_members (group_id, profile_id, role) values (g, p, 'member') on conflict do nothing;
    delete from public.group_invites where group_id = g and profile_id = p;
    return 'member';
  end if;
  insert into public.group_invites (group_id, profile_id, invited_by) values (g, p, me)
  on conflict (group_id, profile_id) do nothing
  returning id into inserted;
  if inserted is not null then
    perform private.notify(p, 'group_invite', null, jsonb_build_object(
      'group', (select name from public.groups where id = g),
      'by', (select coalesce(display_name, nullif(btrim(first_name || ' ' || last_name), ''), '') from public.profiles where id = me)));
  end if;
  return 'invited';
end
$$;
revoke execute on function private.add_or_invite(uuid, uuid) from public, anon, authenticated;

-- My open invites, with the group's name (I can't read the group itself yet).
create function public.my_group_invites()
returns table (id uuid, group_id uuid, group_name text, invited_by_name text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.id, i.group_id, g.name,
         (select coalesce(p.display_name, nullif(btrim(p.first_name || ' ' || p.last_name), '')) from public.profiles p where p.id = i.invited_by),
         i.created_at
  from public.group_invites i join public.groups g on g.id = i.group_id
  where i.profile_id = private.my_profile_id()
  order by i.created_at
$$;

-- A group's open invites, with each person's name (group admins only).
create function public.group_invites_of(p_group_id uuid)
returns table (id uuid, profile_id uuid, name text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.id, i.profile_id,
         coalesce(p.display_name, nullif(btrim(p.first_name || ' ' || p.last_name), ''), ''),
         i.created_at
  from public.group_invites i join public.profiles p on p.id = i.profile_id
  where i.group_id = p_group_id and private.is_group_admin(p_group_id)
  order by i.created_at
$$;

create function public.respond_group_invite(p_id uuid, p_accept boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  inv public.group_invites;
begin
  select * into inv from public.group_invites where id = p_id and profile_id = private.my_profile_id();
  if inv.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  if p_accept then
    insert into public.group_members (group_id, profile_id, role) values (inv.group_id, inv.profile_id, 'member')
    on conflict do nothing;
  end if;
  delete from public.group_invites where id = inv.id;
  return inv.group_id;
end
$$;

revoke execute on function public.my_group_invites() from public, anon;
revoke execute on function public.group_invites_of(uuid) from public, anon;
revoke execute on function public.respond_group_invite(uuid, boolean) from public, anon;
grant execute on function public.my_group_invites() to authenticated;
grant execute on function public.group_invites_of(uuid) to authenticated;
grant execute on function public.respond_group_invite(uuid, boolean) to authenticated;

-- Import: existing people (and new ones) go through add_or_invite. Contacts, phones and
-- group nicknames only reach the groups the person is really in.
create or replace function public.import_people(p_group_ids uuid[], p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  pid uuid;
  owners uuid[];
  results jsonb := '[]'::jsonb;
  status text;
  v text;
  emails text[];
  g uuid;
  fn text;
  ln text;
  nicks text[];
  guest boolean;
  skipped text[];
  direct uuid[];
  invited uuid[];
  groups uuid[] := coalesce((select array_agg(distinct x) from unnest(p_group_ids) x where x is not null), '{}');
begin
  if cardinality(groups) = 0 and not private.is_site_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  foreach g in array groups loop
    if not (private.is_group_admin(g) or private.is_site_admin()) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end loop;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'rows must be an array'; end if;

  for r in select value from jsonb_array_elements(p_rows) loop
    begin
      select coalesce(array_agg(lower(btrim(e))), '{}') into emails
      from jsonb_array_elements_text(coalesce(r->'emails', '[]')) e where btrim(e) <> '';
      select coalesce(array_agg(btrim(e)), '{}') into nicks
      from jsonb_array_elements_text(coalesce(r->'nicknames', '[]')) e where btrim(e) <> '';
      fn := btrim(coalesce(r->>'first_name', ''));
      ln := btrim(coalesce(r->>'last_name', ''));
      guest := false;
      skipped := '{}';
      direct := '{}';
      invited := '{}';

      -- People who already own any of this row's emails.
      select coalesce(array_agg(distinct pe.profile_id), '{}') into owners
      from public.profile_emails pe where lower(pe.email) = any (emails);

      if cardinality(owners) > 1 then
        raise exception 'emails belong to different people';
      elsif cardinality(owners) = 1 then
        pid := owners[1];
        status := 'existing';
      else
        -- Without first AND last name the person is a guest (no contacts: those are reported
        -- back as skipped). A guest needs at least a name or a nickname.
        if fn = '' and ln = '' and cardinality(nicks) = 0 then
          raise exception 'a name or a nickname is required';
        end if;
        guest := fn = '' or ln = '';
        insert into public.profiles (first_name, last_name, is_guest, created_by)
        values (fn, ln, guest, private.my_profile_id())
        returning id into pid;
        status := case when guest then 'guest' else 'created' end;
      end if;

      foreach g in array groups loop
        if private.add_or_invite(g, pid) = 'invited' then invited := invited || g; else direct := direct || g; end if;
      end loop;
      if cardinality(invited) > 0 then status := 'invited'; end if;

      if status = 'existing' or status = 'invited' then
        -- Share only the emails the importer typed; other new emails are ignored, as before.
        update public.profile_emails set shared_with = private.share_all(shared_with, direct)
        where profile_id = pid and lower(email) = any (emails) and cardinality(direct) > 0;
      elsif guest then
        select coalesce(array_agg(x), '{}') into skipped from (
          select unnest(emails) x
          union all
          select btrim(e) from jsonb_array_elements_text(coalesce(r->'phones', '[]')) e where btrim(e) <> ''
        ) t;
      else
        foreach v in array emails loop
          insert into public.profile_emails (profile_id, email, shared_with) values (pid, v, direct);
        end loop;
      end if;

      -- Phones only for people this import may change (new, or already in my group).
      if cardinality(direct) > 0 or cardinality(groups) = 0 then
        for v in select btrim(e) from jsonb_array_elements_text(coalesce(r->'phones', '[]')) e loop
          if v <> '' and not guest and not (select is_guest from public.profiles where id = pid) then
            insert into public.profile_phones (profile_id, phone, shared_with)
            values (pid, v, direct)
            on conflict (profile_id, phone) do update
              set shared_with = private.share_all(public.profile_phones.shared_with, direct);
          end if;
        end loop;
      end if;
      -- Nicknames from a group import belong to each group the person is in (global only
      -- when a site admin imports without groups).
      for v in select btrim(e) from jsonb_array_elements_text(coalesce(r->'nicknames', '[]')) e loop
        if v = '' then continue; end if;
        if cardinality(groups) = 0 then
          insert into public.profile_nicknames (profile_id, nickname) values (pid, v) on conflict do nothing;
        end if;
        foreach g in array direct loop
          insert into public.profile_nicknames (profile_id, nickname, group_id)
          values (pid, v, g) on conflict do nothing;
        end loop;
      end loop;

      results := results || jsonb_build_object('status', status, 'profile_id', pid, 'skipped', to_jsonb(skipped));
    exception when others then
      results := results || jsonb_build_object('status', 'error', 'error', sqlerrm);
    end;
  end loop;
  return results;
end
$$;

-- Merging a guest into someone: they must already share one of the guest's groups (unless
-- a site admin merges); the guest's other groups become invites for them.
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

  -- The guest's nicknames, and the guest's name as a nickname in each of its groups.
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

-- Group admins: change roles and remove members, but add nobody directly (and never turn a
-- row into someone else).
drop policy "group members: admins manage" on public.group_members;
create policy "group members: admins update roles" on public.group_members
  for update to authenticated
  using (private.is_group_admin(group_id)) with check (private.is_group_admin(group_id));
create policy "group members: admins remove" on public.group_members
  for delete to authenticated
  using (private.is_group_admin(group_id));
revoke update on public.group_members from authenticated;
grant update (role) on public.group_members to authenticated;

-- Hosts: lists and hosts only take people from the session's groups (or already on it).
drop policy "attendees: hosts manage" on public.attendees;
create policy "attendees: hosts remove" on public.attendees
  for delete to authenticated using (private.is_session_host(session_id));
create policy "attendees: hosts add" on public.attendees
  for insert to authenticated
  with check (private.is_session_host(session_id)
              and (profile_id is null or private.can_list_profile(session_id, profile_id)));
create policy "attendees: hosts change" on public.attendees
  for update to authenticated
  using (private.is_session_host(session_id))
  with check (private.is_session_host(session_id)
              and (profile_id is null or private.can_list_profile(session_id, profile_id)));

drop policy "session hosts: hosts manage" on public.session_hosts;
create policy "session hosts: hosts remove" on public.session_hosts
  for delete to authenticated using (private.is_session_host(session_id));
create policy "session hosts: hosts add" on public.session_hosts
  for insert to authenticated
  with check (private.is_session_host(session_id) and private.can_list_profile(session_id, profile_id));
create policy "session hosts: hosts change" on public.session_hosts
  for update to authenticated
  using (private.is_session_host(session_id))
  with check (private.is_session_host(session_id) and private.can_list_profile(session_id, profile_id));

-- A push subscription moves to another person only with its own keys (same device).
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if coalesce(p_endpoint, '') !~ '^https://' or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then
    raise exception 'invalid' using errcode = '22023';
  end if;
  insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth)
  values (me, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set profile_id = excluded.profile_id, p256dh = excluded.p256dh, auth = excluded.auth
    where public.push_subscriptions.profile_id = excluded.profile_id
       or (public.push_subscriptions.p256dh = excluded.p256dh and public.push_subscriptions.auth = excluded.auth);
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
end
$$;

-- "Buy tickets" links: NOS only (for now).
alter table public.sessions drop constraint sessions_nos_url_check;
alter table public.sessions add constraint sessions_nos_url_check
  check (nos_url is null or nos_url ~ '^https://([a-z0-9-]+\.)*cinemas\.nos\.pt(/|$)');
