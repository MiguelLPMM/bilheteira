-- Contacts are shared per group, like nicknames.
--
-- Before: an admin of any group a person was in could read every email and phone of that
-- person, including ones added in other groups. A group admin who added someone by an email
-- they already knew would then see that person's phone numbers from elsewhere.
--
-- Now each email/phone lists the groups it is shared with (`shared_with`):
--   * the person and site admins see all of them;
--   * a group's admins (or its members, if the group allows it) see only contacts shared with
--     that group, while the person is still in it;
--   * people on a session (by its setting) see contacts shared with a group linked to it.
-- A group admin's additions (one by one or by CSV) are shared with their group only; matching
-- an email they typed shares that email (which they already know) and nothing else.
-- Contacts the person adds themselves start private; they choose which groups see each one.

alter table public.profile_emails add column shared_with uuid[] not null default '{}';
alter table public.profile_phones add column shared_with uuid[] not null default '{}';

-- Keep what is visible today: existing contacts are shared with the person's current groups.
update public.profile_emails e set shared_with = coalesce(
  (select array_agg(gm.group_id) from public.group_members gm where gm.profile_id = e.profile_id), '{}');
update public.profile_phones p set shared_with = coalesce(
  (select array_agg(gm.group_id) from public.group_members gm where gm.profile_id = p.profile_id), '{}');

-- Can I see a contact of person p that is shared with `groups`?
create function private.can_see_contact(p uuid, groups uuid[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_site_admin()
    or p = private.my_profile_id()
    or exists (
      select 1 from public.group_members theirs
      join public.groups g on g.id = theirs.group_id
      join public.group_members mine on mine.group_id = g.id
      where theirs.profile_id = p
        and g.id = any (groups)
        and mine.profile_id = private.my_profile_id()
        and (mine.role = 'admin' or g.contacts_visible_to_members)
    )
    or exists (
      select 1 from public.attendees theirs
      join public.sessions s on s.id = theirs.session_id
      join public.session_groups sg on sg.session_id = s.id
      where theirs.profile_id = p
        and sg.group_id = any (groups)
        and (
          private.is_session_host(s.id)
          or (s.contacts_visible_to_attendees and private.is_attendee(s.id))
        )
    )
$$;
revoke execute on function private.can_see_contact(uuid, uuid[]) from public, anon;
grant execute on function private.can_see_contact(uuid, uuid[]) to authenticated;

drop policy "emails: read" on public.profile_emails;
create policy "emails: read" on public.profile_emails
  for select to authenticated using (private.can_see_contact(profile_id, shared_with));
drop policy "phones: read" on public.profile_phones;
create policy "phones: read" on public.profile_phones
  for select to authenticated using (private.can_see_contact(profile_id, shared_with));

-- The per-person check is no longer used for contacts.
drop function private.can_see_contacts(uuid);

-- Share a contact with one more group (no-op if already shared).
create function private.share_with(arr uuid[], g uuid) returns uuid[]
language sql immutable set search_path = '' as $$
  select case when g is null or g = any (arr) then arr else arr || g end
$$;

-- ---------- admin_add_contact: now per group ----------

drop function public.admin_add_contact(uuid, text, text);

-- p_group_id: the group the admin is adding in (null = site admin, shared with nobody).
create function public.admin_add_contact(p_profile_id uuid, p_kind text, p_value text, p_group_id uuid default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
  v text := btrim(p_value);
  site_admin boolean := private.is_site_admin();
  owns_person boolean;
  existing public.profile_emails;
begin
  if v is null or v = '' then raise exception 'empty value'; end if;
  if p_group_id is null then
    if not site_admin then raise exception 'forbidden' using errcode = '42501'; end if;
  elsif not (private.is_group_admin(p_group_id) or site_admin)
     or not exists (select 1 from public.group_members where group_id = p_group_id and profile_id = p_profile_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_kind = 'phone' then
    insert into public.profile_phones (profile_id, phone, shared_with)
    values (p_profile_id, v, private.share_with('{}', p_group_id))
    on conflict (profile_id, phone) do update
      set shared_with = private.share_with(public.profile_phones.shared_with, p_group_id);
  elsif p_kind = 'email' then
    select * into existing from public.profile_emails where lower(email) = lower(v);
    if found then
      if existing.profile_id <> p_profile_id then
        raise exception 'email taken' using errcode = '23505';
      end if;
      -- Same person: the admin already knows this email; share it with their group.
      update public.profile_emails set shared_with = private.share_with(shared_with, p_group_id)
      where id = existing.id;
      return;
    end if;
    owns_person := not exists (select 1 from public.profile_logins where profile_id = p_profile_id)
      and not exists (
        select 1 from public.group_members theirs
        where theirs.profile_id = p_profile_id
          and not exists (
            select 1 from public.group_members adm
            where adm.group_id = theirs.group_id and adm.profile_id = me and adm.role = 'admin'
          )
      );
    insert into public.profile_emails (profile_id, email, pending, added_by, shared_with)
    values (p_profile_id, lower(v), not (site_admin or owns_person), me, private.share_with('{}', p_group_id));
  else
    raise exception 'unknown kind %', p_kind;
  end if;
end
$$;
revoke execute on function public.admin_add_contact(uuid, text, text, uuid) from public, anon;
grant execute on function public.admin_add_contact(uuid, text, text, uuid) to authenticated;

-- ---------- import_people: everything scoped to the importing group ----------

create or replace function public.import_people(p_group_id uuid, p_rows jsonb)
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
begin
  if p_group_id is null then
    if not private.is_site_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  elsif not private.is_group_admin(p_group_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'rows must be an array'; end if;

  for r in select value from jsonb_array_elements(p_rows) loop
    begin
      select coalesce(array_agg(lower(btrim(e))), '{}') into emails
      from jsonb_array_elements_text(coalesce(r->'emails', '[]')) e where btrim(e) <> '';

      -- People who already own any of this row's emails.
      select coalesce(array_agg(distinct pe.profile_id), '{}') into owners
      from public.profile_emails pe where lower(pe.email) = any (emails);

      if cardinality(owners) > 1 then
        raise exception 'emails belong to different people';
      elsif cardinality(owners) = 1 then
        pid := owners[1];
        status := 'existing';
        -- Share only the emails the importer typed; other new emails are ignored, as before.
        update public.profile_emails set shared_with = private.share_with(shared_with, p_group_id)
        where profile_id = pid and lower(email) = any (emails);
      else
        if coalesce(btrim(r->>'first_name'), '') = '' or coalesce(btrim(r->>'last_name'), '') = '' then
          raise exception 'first and last name are required';
        end if;
        insert into public.profiles (first_name, last_name, created_by)
        values (btrim(r->>'first_name'), btrim(r->>'last_name'), private.my_profile_id())
        returning id into pid;
        foreach v in array emails loop
          insert into public.profile_emails (profile_id, email, shared_with)
          values (pid, v, private.share_with('{}', p_group_id));
        end loop;
        status := 'created';
      end if;

      for v in select btrim(e) from jsonb_array_elements_text(coalesce(r->'phones', '[]')) e loop
        if v <> '' then
          insert into public.profile_phones (profile_id, phone, shared_with)
          values (pid, v, private.share_with('{}', p_group_id))
          on conflict (profile_id, phone) do update
            set shared_with = private.share_with(public.profile_phones.shared_with, p_group_id);
        end if;
      end loop;
      -- Nicknames from a group import belong to that group (global only for site admins).
      for v in select btrim(e) from jsonb_array_elements_text(coalesce(r->'nicknames', '[]')) e loop
        if v <> '' then
          insert into public.profile_nicknames (profile_id, nickname, group_id)
          values (pid, v, p_group_id) on conflict do nothing;
        end if;
      end loop;

      if p_group_id is not null then
        insert into public.group_members (group_id, profile_id, role)
        values (p_group_id, pid, 'member') on conflict do nothing;
      end if;

      results := results || jsonb_build_object('status', status, 'profile_id', pid);
    exception when others then
      results := results || jsonb_build_object('status', 'error', 'error', sqlerrm);
    end;
  end loop;
  return results;
end
$$;

-- ---------- sharing controls ----------

-- The person (or a site admin) picks which of the person's groups see a contact.
create function public.set_contact_sharing(p_kind text, p_id uuid, p_group_ids uuid[])
returns void
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
  allowed uuid[];
begin
  if p_kind = 'email' then
    select profile_id into owner from public.profile_emails where id = p_id;
  elsif p_kind = 'phone' then
    select profile_id into owner from public.profile_phones where id = p_id;
  else
    raise exception 'unknown kind %', p_kind;
  end if;
  if owner is null then raise exception 'not found' using errcode = 'P0002'; end if;
  if owner <> private.my_profile_id() and not private.is_site_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select coalesce(array_agg(gm.group_id), '{}') into allowed
  from public.group_members gm
  where gm.profile_id = owner and gm.group_id = any (coalesce(p_group_ids, '{}'));

  if p_kind = 'email' then
    update public.profile_emails set shared_with = allowed where id = p_id;
  else
    update public.profile_phones set shared_with = allowed where id = p_id;
  end if;
end
$$;
revoke execute on function public.set_contact_sharing(text, uuid, uuid[]) from public, anon;
grant execute on function public.set_contact_sharing(text, uuid, uuid[]) to authenticated;

-- A group admin stops sharing a contact with their group. Only the person (or a site admin)
-- can delete it.
create function public.unshare_contact(p_kind text, p_id uuid, p_group_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (private.is_group_admin(p_group_id) or private.is_site_admin()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_kind = 'email' then
    update public.profile_emails set shared_with = array_remove(shared_with, p_group_id) where id = p_id;
  elsif p_kind = 'phone' then
    update public.profile_phones set shared_with = array_remove(shared_with, p_group_id) where id = p_id;
  else
    raise exception 'unknown kind %', p_kind;
  end if;
end
$$;
revoke execute on function public.unshare_contact(text, uuid, uuid) from public, anon;
grant execute on function public.unshare_contact(text, uuid, uuid) to authenticated;
