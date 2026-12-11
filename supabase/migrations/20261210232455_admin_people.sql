-- Admin functions for people and groups. They check permissions themselves (security
-- definer) because group admins need to create profiles and find people by email, which
-- plain RLS would not allow.

-- Add people (one or many, e.g. from a CSV). Each row:
--   { "first_name": "...", "last_name": "...", "emails": [...], "phones": [...], "nicknames": [...] }
-- If an email already belongs to someone, that person is reused (and added to the group)
-- instead of creating a duplicate. p_group_id null = no group (site admins only).
-- Returns one result per row: { "status": "created"|"existing"|"error", "profile_id", "error" }.
create function public.import_people(p_group_id uuid, p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  pid uuid;
  owners uuid[];
  results jsonb := '[]'::jsonb;
  status text;
  v text;
begin
  if p_group_id is null then
    if not private.is_site_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  elsif not private.is_group_admin(p_group_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'rows must be an array'; end if;

  for r in select value from jsonb_array_elements(p_rows) loop
    begin
      -- People who already own any of this row's emails.
      select coalesce(array_agg(distinct pe.profile_id), '{}') into owners
      from public.profile_emails pe
      where lower(pe.email) in (
        select lower(btrim(e)) from jsonb_array_elements_text(coalesce(r->'emails', '[]')) e
      );

      if cardinality(owners) > 1 then
        raise exception 'emails belong to different people';
      elsif cardinality(owners) = 1 then
        pid := owners[1];
        status := 'existing';
      else
        if coalesce(btrim(r->>'first_name'), '') = '' or coalesce(btrim(r->>'last_name'), '') = '' then
          raise exception 'first and last name are required';
        end if;
        insert into public.profiles (first_name, last_name, created_by)
        values (btrim(r->>'first_name'), btrim(r->>'last_name'), private.my_profile_id())
        returning id into pid;

        for v in select btrim(e) from jsonb_array_elements_text(coalesce(r->'emails', '[]')) e loop
          if v <> '' then insert into public.profile_emails (profile_id, email) values (pid, lower(v)); end if;
        end loop;
        for v in select btrim(e) from jsonb_array_elements_text(coalesce(r->'phones', '[]')) e loop
          if v <> '' then
            insert into public.profile_phones (profile_id, phone) values (pid, v) on conflict do nothing;
          end if;
        end loop;
        for v in select btrim(e) from jsonb_array_elements_text(coalesce(r->'nicknames', '[]')) e loop
          if v <> '' then
            insert into public.profile_nicknames (profile_id, nickname) values (pid, v) on conflict do nothing;
          end if;
        end loop;
        status := 'created';
      end if;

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

-- Add an email or phone to someone. Site admins: anyone. Group admins: members of their
-- groups — phones always, emails only while the person has never logged in (an email is a
-- way in, so it must not be added to an account someone already uses).
create function public.admin_add_contact(p_profile_id uuid, p_kind text, p_value text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  allowed boolean;
  v text := btrim(p_value);
begin
  if v is null or v = '' then raise exception 'empty value'; end if;
  allowed := private.is_site_admin() or (
    exists (
      select 1 from public.group_members adm
      join public.group_members theirs on theirs.group_id = adm.group_id
      where adm.profile_id = private.my_profile_id() and adm.role = 'admin'
        and theirs.profile_id = p_profile_id
    )
    and (p_kind = 'phone' or not exists (
      select 1 from public.profile_logins where profile_id = p_profile_id
    ))
  );
  if not allowed then raise exception 'forbidden' using errcode = '42501'; end if;

  if p_kind = 'email' then
    insert into public.profile_emails (profile_id, email) values (p_profile_id, lower(v));
  elsif p_kind = 'phone' then
    insert into public.profile_phones (profile_id, phone) values (p_profile_id, v);
  else
    raise exception 'unknown kind %', p_kind;
  end if;
end
$$;

-- Does the person have a login yet? (Shown to admins: "never logged in".)
create function public.profile_has_login(p_profile_id uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_see_profile(p_profile_id)
     and exists (select 1 from public.profile_logins where profile_id = p_profile_id)
$$;

-- Groups the current person administers (site admins: all groups).
create function public.my_admin_groups()
returns setof public.groups
language sql stable security definer set search_path = '' as $$
  select g.* from public.groups g
  where private.is_site_admin() or exists (
    select 1 from public.group_members gm
    where gm.group_id = g.id and gm.profile_id = private.my_profile_id() and gm.role = 'admin'
  )
  order by g.name
$$;

revoke execute on function public.import_people(uuid, jsonb) from public, anon;
revoke execute on function public.admin_add_contact(uuid, text, text) from public, anon;
revoke execute on function public.profile_has_login(uuid) from public, anon;
revoke execute on function public.my_admin_groups() from public, anon;
grant execute on function public.import_people(uuid, jsonb) to authenticated;
grant execute on function public.admin_add_contact(uuid, text, text) to authenticated;
grant execute on function public.profile_has_login(uuid) to authenticated;
grant execute on function public.my_admin_groups() to authenticated;

-- Site admins create groups and set the first admin; keep the creator recorded.
alter table public.groups alter column created_by set default private.my_profile_id();
