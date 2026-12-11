-- Guests: name optional (a nickname is enough); incomplete people in an import become guests.
--
-- * A guest profile needs a name or a nickname; first and last name are both optional.
-- * A "new guest" on a session list is stored as a nickname (lists usually say what friends
--   call each other); it is the guest's main nickname, shown and matched first.
-- * import_people: a new row without first AND last name becomes a guest instead of an error;
--   its emails/phones are not kept (guests have no contacts) and are returned as `skipped`.
--   A row with neither a name nor a nickname is still an error.

alter table public.profiles drop constraint profiles_first_name_check;
alter table public.profiles add constraint profiles_first_name_check
  check (is_guest or btrim(first_name) <> '');

create or replace function private.create_guest(s uuid, nm text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  pid uuid;
begin
  insert into public.profiles (first_name, last_name, is_guest, created_by)
  values ('', '', true, private.my_profile_id())
  returning id into pid;
  insert into public.profile_nicknames (profile_id, nickname) values (pid, btrim(nm));
  insert into public.group_members (group_id, profile_id, role)
  select sg.group_id, pid, 'member' from public.session_groups sg where sg.session_id = s
  on conflict do nothing;
  return pid;
end
$$;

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

      -- People who already own any of this row's emails.
      select coalesce(array_agg(distinct pe.profile_id), '{}') into owners
      from public.profile_emails pe where lower(pe.email) = any (emails);

      if cardinality(owners) > 1 then
        raise exception 'emails belong to different people';
      elsif cardinality(owners) = 1 then
        pid := owners[1];
        status := 'existing';
        -- Share only the emails the importer typed; other new emails are ignored, as before.
        update public.profile_emails set shared_with = private.share_all(shared_with, groups)
        where profile_id = pid and lower(email) = any (emails);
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
        if guest then
          select coalesce(array_agg(x), '{}') into skipped from (
            select unnest(emails) x
            union all
            select btrim(e) from jsonb_array_elements_text(coalesce(r->'phones', '[]')) e where btrim(e) <> ''
          ) t;
        else
          foreach v in array emails loop
            insert into public.profile_emails (profile_id, email, shared_with)
            values (pid, v, groups);
          end loop;
        end if;
        status := case when guest then 'guest' else 'created' end;
      end if;

      for v in select btrim(e) from jsonb_array_elements_text(coalesce(r->'phones', '[]')) e loop
        if v <> '' and not guest and not (select is_guest from public.profiles where id = pid) then
          insert into public.profile_phones (profile_id, phone, shared_with)
          values (pid, v, groups)
          on conflict (profile_id, phone) do update
            set shared_with = private.share_all(public.profile_phones.shared_with, groups);
        end if;
      end loop;
      -- Nicknames from a group import belong to each chosen group (global only when a site
      -- admin imports without groups).
      for v in select btrim(e) from jsonb_array_elements_text(coalesce(r->'nicknames', '[]')) e loop
        if v = '' then continue; end if;
        if cardinality(groups) = 0 then
          insert into public.profile_nicknames (profile_id, nickname) values (pid, v) on conflict do nothing;
        end if;
        foreach g in array groups loop
          insert into public.profile_nicknames (profile_id, nickname, group_id)
          values (pid, v, g) on conflict do nothing;
        end loop;
      end loop;

      foreach g in array groups loop
        insert into public.group_members (group_id, profile_id, role)
        values (g, pid, 'member') on conflict do nothing;
      end loop;

      results := results || jsonb_build_object('status', status, 'profile_id', pid, 'skipped', to_jsonb(skipped));
    exception when others then
      results := results || jsonb_build_object('status', 'error', 'error', sqlerrm);
    end;
  end loop;
  return results;
end
$$;

create or replace function public.merge_profiles(p_from uuid, p_into uuid)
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
    and btrim(g.first_name || ' ' || g.last_name) <> ''
    and lower(btrim(g.first_name || ' ' || g.last_name)) <> lower(t.first_name || ' ' || t.last_name)
  on conflict do nothing;

  update public.access_log set profile_id = p_into where profile_id = p_from;
  delete from public.profiles where id = p_from;
  return dropped;
end
$$;
