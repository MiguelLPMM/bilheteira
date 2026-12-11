-- Phase 4d: removing things from your own profile needs the group admins' approval.
--
-- Adding an email, phone or nickname is immediate. Removing one (or no longer sharing a
-- contact with a group) is a request: the admins of each group that sees it decide for their
-- own group. A person who administers a group decides for it at once; site admins can decide
-- anything (as a last resort). Something no group sees goes at once.
--
-- One request per item at a time (removal_requests), with one row per group that has to agree
-- (removal_request_groups). Approvals take effect group by group: the contact stops being
-- shared with that group, a group nickname is deleted. When nothing is pending any more the
-- request closes: a removed item is deleted unless some group refused (it then stays in the
-- groups that refused; a global nickname becomes a nickname of those groups only).

create table public.removal_requests (
  id            uuid primary key default gen_random_uuid(),
  profile_id    uuid not null references public.profiles (id) on delete cascade,
  kind          text not null check (kind in ('email', 'phone', 'nickname')),
  item_id       uuid not null,
  -- What it was, for the admins' list (they could already see it in their group).
  value         text not null,
  -- For nicknames: the nickname's group (null = global).
  item_group_id uuid references public.groups (id) on delete set null,
  -- true: delete the item; false: only stop sharing it with the groups below.
  remove_item   boolean not null,
  status        text not null default 'open' check (status in ('open', 'closed', 'cancelled')),
  created_at    timestamptz not null default now(),
  closed_at     timestamptz
);
create unique index removal_requests_one_open on public.removal_requests (item_id) where status = 'open';
create index on public.removal_requests (profile_id);

create table public.removal_request_groups (
  request_id  uuid not null references public.removal_requests (id) on delete cascade,
  group_id    uuid not null references public.groups (id) on delete cascade,
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by  uuid references public.profiles (id) on delete set null,
  decided_at  timestamptz,
  primary key (request_id, group_id)
);
create index on public.removal_request_groups (group_id) where status = 'pending';

alter table public.removal_requests enable row level security;
alter table public.removal_request_groups enable row level security;

-- Read only; every change goes through the functions below. (Helpers are security definer:
-- the two policies would otherwise query each other's table forever.)
create function private.can_see_removal(req uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_site_admin()
    or exists (select 1 from public.removal_requests r
               where r.id = req and r.profile_id = private.my_profile_id())
    or exists (select 1 from public.removal_request_groups rg
               where rg.request_id = req and private.is_group_admin(rg.group_id))
$$;
create policy "removal requests: read" on public.removal_requests
  for select to authenticated using (private.can_see_removal(id));
create policy "removal request groups: read" on public.removal_request_groups
  for select to authenticated using (
    private.is_group_admin(group_id)
    or exists (select 1 from public.removal_requests r
               where r.id = request_id and r.profile_id = (select private.my_profile_id()))
  );
grant select on public.removal_requests, public.removal_request_groups to authenticated;
grant all on public.removal_requests, public.removal_request_groups to service_role;

-- ---------- helpers ----------

-- Whose item it is, its text, and the groups that see it (so must agree to remove it).
create function private.removal_item(p_kind text, p_id uuid,
  out owner uuid, out val text, out item_group uuid, out groups uuid[])
language plpgsql stable security definer set search_path = '' as $$
declare
  shared uuid[];
begin
  if p_kind = 'email' then
    select profile_id, email, shared_with into owner, val, shared from public.profile_emails where id = p_id;
  elsif p_kind = 'phone' then
    select profile_id, phone, shared_with into owner, val, shared from public.profile_phones where id = p_id;
  elsif p_kind = 'nickname' then
    select profile_id, nickname, group_id into owner, val, item_group from public.profile_nicknames where id = p_id;
  else
    raise exception 'unknown kind %', p_kind using errcode = '22023';
  end if;
  if owner is null then raise exception 'not found' using errcode = 'P0002'; end if;

  select coalesce(array_agg(gm.group_id), '{}') into groups
  from public.group_members gm
  where gm.profile_id = owner
    and case
      when p_kind = 'nickname' and item_group is null then true   -- global: every group
      when p_kind = 'nickname' then gm.group_id = item_group
      else gm.group_id = any (shared)
    end;
end
$$;

-- One group agreed: the item leaves that group.
create function private.apply_removal(p_kind text, p_id uuid, g uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind = 'email' then
    update public.profile_emails set shared_with = array_remove(shared_with, g) where id = p_id;
  elsif p_kind = 'phone' then
    update public.profile_phones set shared_with = array_remove(shared_with, g) where id = p_id;
  else
    -- A global nickname stays until every group has decided (see finish_removal).
    delete from public.profile_nicknames where id = p_id and group_id = g;
  end if;
end
$$;

-- Close the request once no group is pending, and carry out the removal.
create function private.finish_removal(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.removal_requests;
  refused uuid[];
  nick public.profile_nicknames;
begin
  select * into r from public.removal_requests where id = p_request for update;
  if r.id is null or r.status <> 'open' then return; end if;

  -- Groups the person has left no longer need to agree.
  update public.removal_request_groups rg set status = 'approved', decided_at = now()
  where rg.request_id = p_request and rg.status = 'pending'
    and not exists (
      select 1 from public.group_members gm where gm.group_id = rg.group_id and gm.profile_id = r.profile_id
    );
  if exists (select 1 from public.removal_request_groups where request_id = p_request and status = 'pending') then
    return;
  end if;

  update public.removal_requests set status = 'closed', closed_at = now() where id = p_request;
  if not r.remove_item then return; end if;

  select coalesce(array_agg(group_id), '{}') into refused
  from public.removal_request_groups where request_id = p_request and status = 'rejected';

  if r.kind in ('email', 'phone') then
    -- Approved groups were already unshared; a refusal keeps it for that group.
    if cardinality(refused) = 0 then
      if r.kind = 'email' then
        delete from public.profile_emails where id = r.item_id;
      else
        delete from public.profile_phones where id = r.item_id;
      end if;
    end if;
  else
    select * into nick from public.profile_nicknames where id = r.item_id;
    if nick.id is not null and nick.group_id is null then
      -- A global nickname: kept only in the groups that refused (same age, so the order of
      -- the person's nicknames does not change there).
      insert into public.profile_nicknames (profile_id, group_id, nickname, created_at)
      select nick.profile_id, g, nick.nickname, nick.created_at from unnest(refused) g
      on conflict do nothing;
      delete from public.profile_nicknames where id = nick.id;
    end if;
  end if;
end
$$;

-- Ask (or extend the open request) to take an item out of some groups, or delete it.
-- Groups I administer agree at once. Returns the groups still pending.
create function private.open_removal(p_kind text, p_id uuid, p_targets uuid[], p_remove boolean)
returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
  it record;
  req uuid;
  g uuid;
  waiting uuid[];
begin
  select * into it from private.removal_item(p_kind, p_id);

  select id into req from public.removal_requests where item_id = p_id and status = 'open' for update;
  if req is null then
    insert into public.removal_requests (profile_id, kind, item_id, value, item_group_id, remove_item)
    values (it.owner, p_kind, p_id, it.val, it.item_group, p_remove)
    returning id into req;
  elsif p_remove then
    update public.removal_requests set remove_item = true where id = req;
  end if;

  foreach g in array coalesce(p_targets, '{}') loop
    if private.is_group_admin(g) then
      insert into public.removal_request_groups (request_id, group_id, status, decided_by, decided_at)
      values (req, g, 'approved', me, now())
      on conflict (request_id, group_id) do update
        set status = 'approved', decided_by = me, decided_at = now()
        where public.removal_request_groups.status = 'pending';
      perform private.apply_removal(p_kind, p_id, g);
    else
      insert into public.removal_request_groups (request_id, group_id)
      values (req, g) on conflict do nothing;
    end if;
  end loop;

  perform private.finish_removal(req);
  select coalesce(array_agg(group_id), '{}') into waiting
  from public.removal_request_groups where request_id = req and status = 'pending';
  return waiting;
end
$$;

-- Drop the pending part of an item's open request for some groups (the person changed their
-- mind). A full removal becomes "stop sharing with the other groups".
create function private.cancel_pending(p_id uuid, p_groups uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  req uuid;
begin
  select id into req from public.removal_requests where item_id = p_id and status = 'open' for update;
  if req is null then return; end if;
  with gone as (
    delete from public.removal_request_groups
    where request_id = req and status = 'pending' and group_id = any (p_groups)
    returning 1
  )
  update public.removal_requests set remove_item = false
  where id = req and exists (select 1 from gone);
  if not exists (select 1 from public.removal_request_groups where request_id = req) then
    update public.removal_requests set status = 'cancelled', closed_at = now() where id = req;
  else
    perform private.finish_removal(req);
  end if;
end
$$;

-- A group's pending part is settled as approved (an admin took the item out of it directly).
create function private.settle_group(p_id uuid, g uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  req uuid;
begin
  select id into req from public.removal_requests where item_id = p_id and status = 'open';
  if req is null then return; end if;
  update public.removal_request_groups
  set status = 'approved', decided_by = private.my_profile_id(), decided_at = now()
  where request_id = req and group_id = g and status = 'pending';
  perform private.finish_removal(req);
end
$$;

-- ---------- what people call ----------

-- Remove one of my emails, phones or nicknames. Returns {status: 'removed'|'pending',
-- waiting: [group ids]}.
create function public.request_removal(p_kind text, p_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  it record;
  waiting uuid[];
begin
  select * into it from private.removal_item(p_kind, p_id);
  if it.owner is distinct from private.my_profile_id() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- Not my last email (no way to log in any more). Other emails being removed don't count.
  if p_kind = 'email' and not exists (
    select 1 from public.profile_emails e
    where e.profile_id = it.owner and e.id <> p_id and not e.pending
      and not exists (select 1 from public.removal_requests r
                      where r.item_id = e.id and r.status = 'open' and r.remove_item)
  ) then
    raise exception 'last email' using errcode = 'P0423';
  end if;
  waiting := private.open_removal(p_kind, p_id, it.groups, true);
  return jsonb_build_object(
    'status', case when cardinality(waiting) = 0 then 'removed' else 'pending' end,
    'waiting', to_jsonb(waiting));
end
$$;

-- Cancel my open request for an item (approvals already given stay).
create function public.cancel_removal(p_request_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.removal_requests;
begin
  select * into r from public.removal_requests where id = p_request_id and status = 'open';
  if r.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  if r.profile_id <> private.my_profile_id() then raise exception 'forbidden' using errcode = '42501'; end if;
  perform private.cancel_pending(r.item_id,
    array(select group_id from public.removal_request_groups where request_id = r.id));
end
$$;

-- A group admin (or a site admin) decides for some of the request's groups.
create function public.decide_removal(p_request_id uuid, p_approve boolean, p_group_ids uuid[])
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
  r public.removal_requests;
  g uuid;
  n int := 0;
begin
  select * into r from public.removal_requests where id = p_request_id and status = 'open' for update;
  if r.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  for g in
    select rg.group_id from public.removal_request_groups rg
    where rg.request_id = r.id and rg.status = 'pending' and rg.group_id = any (coalesce(p_group_ids, '{}'))
  loop
    if not private.is_group_admin(g) then raise exception 'forbidden' using errcode = '42501'; end if;
    update public.removal_request_groups
    set status = case when p_approve then 'approved' else 'rejected' end, decided_by = me, decided_at = now()
    where request_id = r.id and group_id = g;
    if p_approve then perform private.apply_removal(r.kind, r.item_id, g); end if;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'nothing to decide' using errcode = 'P0002'; end if;
  perform private.finish_removal(r.id);
end
$$;

-- Sharing chips: adding a group is immediate; taking one away is a request for groups I
-- don't administer. Site admins change it directly. Returns the groups still pending.
drop function public.set_contact_sharing(text, uuid, uuid[]);
create function public.set_contact_sharing(p_kind text, p_id uuid, p_group_ids uuid[])
returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  it record;
  cur uuid[];
  wanted uuid[];
  dropped uuid[];
  now_shared uuid[];
  grp uuid;
begin
  if p_kind not in ('email', 'phone') then raise exception 'unknown kind %', p_kind using errcode = '22023'; end if;
  select * into it from private.removal_item(p_kind, p_id);
  if it.owner <> private.my_profile_id() and not private.is_site_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- Only groups the person is in.
  select coalesce(array_agg(gm.group_id), '{}') into wanted
  from public.group_members gm
  where gm.profile_id = it.owner and gm.group_id = any (coalesce(p_group_ids, '{}'));
  cur := it.groups;
  select coalesce(array_agg(g), '{}') into dropped from unnest(cur) g where not g = any (wanted);

  if p_kind = 'email' then
    select shared_with into now_shared from public.profile_emails where id = p_id;
  else
    select shared_with into now_shared from public.profile_phones where id = p_id;
  end if;
  -- Add the new groups (and stop asking to remove ones I want again).
  select coalesce(array_agg(distinct g), '{}') into now_shared from unnest(now_shared || wanted) g;
  if private.is_site_admin() then
    select coalesce(array_agg(g), '{}') into now_shared from unnest(now_shared) g where not g = any (dropped);
  end if;
  if p_kind = 'email' then
    update public.profile_emails set shared_with = now_shared where id = p_id;
  else
    update public.profile_phones set shared_with = now_shared where id = p_id;
  end if;
  if it.owner = private.my_profile_id() then
    perform private.cancel_pending(p_id, wanted);
  end if;
  if private.is_site_admin() then
    foreach grp in array dropped loop perform private.settle_group(p_id, grp); end loop;
  end if;

  if private.is_site_admin() or cardinality(dropped) = 0 then
    return coalesce((select array_agg(rg.group_id) from public.removal_request_groups rg
      join public.removal_requests r on r.id = rg.request_id
      where r.item_id = p_id and r.status = 'open' and rg.status = 'pending'), '{}');
  end if;
  return private.open_removal(p_kind, p_id, dropped, false);
end
$$;

-- An admin who unshares a contact from their group settles that group's pending request.
create or replace function public.unshare_contact(p_kind text, p_id uuid, p_group_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_group_admin(p_group_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_kind = 'email' then
    update public.profile_emails set shared_with = array_remove(shared_with, p_group_id) where id = p_id;
  elsif p_kind = 'phone' then
    update public.profile_phones set shared_with = array_remove(shared_with, p_group_id) where id = p_id;
  else
    raise exception 'unknown kind %', p_kind;
  end if;
  perform private.settle_group(p_id, p_group_id);
end
$$;

-- ---------- keeping requests in step ----------

-- An item deleted some other way closes its request.
create function private.close_removal_of_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.removal_requests set status = 'closed', closed_at = now()
  where item_id = old.id and status = 'open';
  return old;
end
$$;
create trigger close_removal after delete on public.profile_emails
  for each row execute function private.close_removal_of_deleted();
create trigger close_removal after delete on public.profile_phones
  for each row execute function private.close_removal_of_deleted();
create trigger close_removal after delete on public.profile_nicknames
  for each row execute function private.close_removal_of_deleted();

-- Leaving a group: that group no longer has a say.
create function private.settle_removals_on_leave() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  req uuid;
begin
  for req in
    select r.id from public.removal_requests r
    join public.removal_request_groups rg on rg.request_id = r.id
    where r.profile_id = old.profile_id and r.status = 'open'
      and rg.group_id = old.group_id and rg.status = 'pending'
  loop
    perform private.finish_removal(req);
  end loop;
  return old;
end
$$;
create trigger settle_removals after delete on public.group_members
  for each row execute function private.settle_removals_on_leave();

-- A removed email no longer logs in to this person.
create function private.unlink_removed_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.profile_logins pl
  using auth.users u
  where pl.user_id = u.id and pl.profile_id = old.profile_id and lower(u.email) = lower(old.email);
  return old;
end
$$;
create trigger unlink_login after delete on public.profile_emails
  for each row execute function private.unlink_removed_email();

revoke execute on function private.removal_item(text, uuid) from public, anon, authenticated;
revoke execute on function private.apply_removal(text, uuid, uuid) from public, anon, authenticated;
revoke execute on function private.finish_removal(uuid) from public, anon, authenticated;
revoke execute on function private.open_removal(text, uuid, uuid[], boolean) from public, anon, authenticated;
revoke execute on function private.cancel_pending(uuid, uuid[]) from public, anon, authenticated;
revoke execute on function private.settle_group(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.can_see_removal(uuid) from public, anon;
grant execute on function private.can_see_removal(uuid) to authenticated;

revoke execute on function public.request_removal(text, uuid) from public, anon;
revoke execute on function public.cancel_removal(uuid) from public, anon;
revoke execute on function public.decide_removal(uuid, boolean, uuid[]) from public, anon;
revoke execute on function public.set_contact_sharing(text, uuid, uuid[]) from public, anon;
grant execute on function public.request_removal(text, uuid) to authenticated;
grant execute on function public.cancel_removal(uuid) to authenticated;
grant execute on function public.decide_removal(uuid, boolean, uuid[]) to authenticated;
grant execute on function public.set_contact_sharing(text, uuid, uuid[]) to authenticated;
