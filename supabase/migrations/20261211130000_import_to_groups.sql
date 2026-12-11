-- Adding people (form or CSV) picks one or more groups; import_people takes a list.
-- Everything from the row (emails, phones, group nicknames, membership) goes to each group.
-- No groups = site admins only (contacts private, nicknames global), as before.

drop function public.import_people(uuid, jsonb);

-- Share a contact with several more groups.
create function private.share_all(arr uuid[], gs uuid[]) returns uuid[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct x), '{}') from unnest(arr || coalesce(gs, '{}')) x
$$;

create function public.import_people(p_group_ids uuid[], p_rows jsonb)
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
        if coalesce(btrim(r->>'first_name'), '') = '' or coalesce(btrim(r->>'last_name'), '') = '' then
          raise exception 'first and last name are required';
        end if;
        insert into public.profiles (first_name, last_name, created_by)
        values (btrim(r->>'first_name'), btrim(r->>'last_name'), private.my_profile_id())
        returning id into pid;
        foreach v in array emails loop
          insert into public.profile_emails (profile_id, email, shared_with)
          values (pid, v, groups);
        end loop;
        status := 'created';
      end if;

      for v in select btrim(e) from jsonb_array_elements_text(coalesce(r->'phones', '[]')) e loop
        if v <> '' then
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

      results := results || jsonb_build_object('status', status, 'profile_id', pid);
    exception when others then
      results := results || jsonb_build_object('status', 'error', 'error', sqlerrm);
    end;
  end loop;
  return results;
end
$$;
revoke execute on function public.import_people(uuid[], jsonb) from public, anon;
grant execute on function public.import_people(uuid[], jsonb) to authenticated;
