-- Phase 4b: creating sessions from NOS ticket PDFs.
-- The browser reads the PDFs, cuts one PDF + PNG per seat and uploads them to storage; these
-- functions create the rows and check permissions.

-- Can the current person create sessions in this group? (group setting session_creation)
create function private.can_create_session_in(g uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_site_admin() or exists (
    select 1 from public.groups gr
    join public.group_members gm on gm.group_id = gr.id
    where gr.id = g and gm.profile_id = private.my_profile_id()
      and (gr.session_creation = 'members' or (gr.session_creation = 'admins' and gm.role = 'admin'))
  )
$$;

-- Groups where the current person can create sessions.
create function public.my_session_groups()
returns setof public.groups
language sql stable security definer set search_path = '' as $$
  select g.* from public.groups g where private.can_create_session_in(g.id) order by g.name
$$;

-- Is the current person a host of this session (creator, co-host, admin of a linked group, site admin)?
create function public.is_host(p_session_id uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_session_host(p_session_id)
$$;

-- Which of these NOS ticket codes are already in the app, and in which session (only shown
-- if the caller can see that session). Knowing a code means holding the ticket.
create function public.find_tickets(p_uuids text[])
returns table (nos_uuid text, session_id uuid)
language sql stable security definer set search_path = '' as $$
  select t.nos_uuid,
         case when coalesce(private.session_visibility(t.session_id) >= 'session', false)
              then t.session_id end
  from public.tickets t
  where t.nos_uuid = any (p_uuids) and private.my_profile_id() is not null
$$;

-- Create a session shared with the given groups. The creator becomes a host and the main
-- list is created empty. p_session: { film_title, film_format, cinema, room, starts_at,
-- ends_at, nos_url }.
create function public.create_session(p_session jsonb, p_group_ids uuid[])
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
  sid uuid;
  g uuid;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if coalesce(cardinality(p_group_ids), 0) = 0 and not private.is_site_admin() then
    raise exception 'a session needs a group' using errcode = '22023';
  end if;
  foreach g in array coalesce(p_group_ids, '{}') loop
    if not private.can_create_session_in(g) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end loop;

  insert into public.sessions (film_title, film_format, cinema, room, starts_at, ends_at, nos_url, created_by)
  values (
    btrim(p_session->>'film_title'),
    nullif(btrim(p_session->>'film_format'), ''),
    btrim(p_session->>'cinema'),
    nullif(btrim(p_session->>'room'), ''),
    (p_session->>'starts_at')::timestamptz,
    (p_session->>'ends_at')::timestamptz,
    nullif(btrim(p_session->>'nos_url'), ''),
    me
  )
  returning id into sid;

  insert into public.session_groups (session_id, group_id)
  select sid, x from unnest(coalesce(p_group_ids, '{}')) x on conflict do nothing;
  insert into public.session_hosts (session_id, profile_id) values (sid, me);
  insert into public.session_lists (session_id, is_main, owner_profile_id) values (sid, true, me);
  return sid;
end
$$;

-- Add tickets (and the PDFs they came from) to a session. Hosts only.
-- p_files:   [{ sha256 }]
-- p_tickets: [{ nos_uuid, row, seat, ticket_type, price_cents, page, top, sha256 }]
-- A ticket already in this session (same code or seat) is returned as "existing"; one in
-- another session stops everything. Returns
--   { files: [{ sha256, id, storage_path }],
--     tickets: [{ row, seat, id, status: created|existing, pdf_path, png_path }] }
create function public.add_session_tickets(p_session_id uuid, p_files jsonb, p_tickets jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
  main_list uuid;
  f jsonb;
  t jsonb;
  fid uuid;
  tid uuid;
  other uuid;
  files_out jsonb := '[]'::jsonb;
  tickets_out jsonb := '[]'::jsonb;
  hit public.tickets;
begin
  if not private.is_session_host(p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select id into main_list from public.session_lists where session_id = p_session_id and is_main;
  if main_list is null then
    insert into public.session_lists (session_id, is_main, owner_profile_id)
    values (p_session_id, true, me) returning id into main_list;
  end if;

  for f in select value from jsonb_array_elements(coalesce(p_files, '[]')) loop
    select id into fid from public.source_files where session_id = p_session_id and sha256 = f->>'sha256';
    if fid is null then
      fid := gen_random_uuid();
      insert into public.source_files (id, session_id, storage_path, sha256, uploaded_by)
      values (fid, p_session_id, p_session_id || '/' || fid || '.pdf', f->>'sha256', me);
    end if;
    files_out := files_out || jsonb_build_object(
      'sha256', f->>'sha256', 'id', fid, 'storage_path', p_session_id || '/' || fid || '.pdf');
  end loop;

  for t in select value from jsonb_array_elements(coalesce(p_tickets, '[]')) loop
    hit := null;
    if nullif(t->>'nos_uuid', '') is not null then
      select session_id into other from public.tickets where nos_uuid = t->>'nos_uuid';
      if other is not null and other <> p_session_id then
        raise exception 'ticket % is already in another session', t->>'nos_uuid' using errcode = 'P0409';
      end if;
    end if;
    select * into hit from public.tickets
    where session_id = p_session_id
      and ((nullif(t->>'nos_uuid', '') is not null and nos_uuid = t->>'nos_uuid')
           or (seat_row = t->>'row' and seat_number = (t->>'seat')::int))
    limit 1;

    if hit.id is not null then
      tickets_out := tickets_out || jsonb_build_object(
        'row', hit.seat_row, 'seat', hit.seat_number, 'id', hit.id, 'status', 'existing',
        'pdf_path', hit.pdf_path, 'png_path', hit.png_path);
    else
      select (x->>'id')::uuid into fid from jsonb_array_elements(files_out) x
      where x->>'sha256' = t->>'sha256' limit 1;
      insert into public.tickets (session_id, list_id, source_file_id, nos_uuid, seat_row, seat_number,
                                  ticket_type, page, crop_top)
      values (p_session_id, main_list, fid, nullif(t->>'nos_uuid', ''), t->>'row', (t->>'seat')::int,
              nullif(t->>'ticket_type', ''), coalesce((t->>'page')::int, 0), (t->>'top')::real)
      returning id into tid;
      if t->>'price_cents' is not null then
        insert into public.ticket_prices (ticket_id, price_cents) values (tid, (t->>'price_cents')::int);
      end if;
      tickets_out := tickets_out || jsonb_build_object(
        'row', t->>'row', 'seat', (t->>'seat')::int, 'id', tid, 'status', 'created',
        'pdf_path', null, 'png_path', null);
    end if;
  end loop;

  return jsonb_build_object('files', files_out, 'tickets', tickets_out);
end
$$;

-- Share a session with one more group / stop sharing. Hosts; adding needs session-creation
-- rights in that group. A session keeps at least one group (site admins excepted).
create function public.set_session_group(p_session_id uuid, p_group_id uuid, p_linked boolean)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_session_host(p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_linked then
    if not private.can_create_session_in(p_group_id) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    insert into public.session_groups (session_id, group_id) values (p_session_id, p_group_id)
    on conflict do nothing;
  else
    if not private.is_site_admin()
       and (select count(*) from public.session_groups where session_id = p_session_id and group_id <> p_group_id) = 0 then
      raise exception 'last group' using errcode = 'P0422';
    end if;
    delete from public.session_groups where session_id = p_session_id and group_id = p_group_id;
  end if;
end
$$;

revoke execute on function public.my_session_groups() from public, anon;
revoke execute on function public.is_host(uuid) from public, anon;
revoke execute on function public.find_tickets(text[]) from public, anon;
revoke execute on function public.create_session(jsonb, uuid[]) from public, anon;
revoke execute on function public.add_session_tickets(uuid, jsonb, jsonb) from public, anon;
revoke execute on function public.set_session_group(uuid, uuid, boolean) from public, anon;
grant execute on function public.my_session_groups() to authenticated;
grant execute on function public.is_host(uuid) to authenticated;
grant execute on function public.find_tickets(text[]) to authenticated;
grant execute on function public.create_session(jsonb, uuid[]) to authenticated;
grant execute on function public.add_session_tickets(uuid, jsonb, jsonb) to authenticated;
grant execute on function public.set_session_group(uuid, uuid, boolean) to authenticated;

alter table public.sessions alter column created_by set default private.my_profile_id();
