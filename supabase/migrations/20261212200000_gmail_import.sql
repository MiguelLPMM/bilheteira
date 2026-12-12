-- Phase 9: importing sessions from NOS emails in Gmail.
-- The browser reads Gmail (the person's own Google token, never stored) and sends the
-- tickets through the same functions as an upload. These changes let it record where a file
-- came from and skip storing files for sessions that are already over.

-- add_session_tickets: p_files entries may carry { origin: 'gmail', gmail_message_id }.
create or replace function public.add_session_tickets(p_session_id uuid, p_files jsonb, p_tickets jsonb)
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
      insert into public.source_files (id, session_id, storage_path, sha256, origin, gmail_message_id, uploaded_by)
      values (fid, p_session_id, p_session_id || '/' || fid || '.pdf', f->>'sha256',
              case when f->>'origin' = 'gmail' then 'gmail'::public.file_origin else 'upload'::public.file_origin end,
              nullif(f->>'gmail_message_id', ''), me);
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

-- An imported session that is already over keeps no files: mark it like the cleanup job does,
-- so its page says the tickets are gone. Hosts, past sessions only.
create function public.mark_session_files_gone(p_session_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_session_host(p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.sessions set files_deleted_at = coalesce(files_deleted_at, now())
  where id = p_session_id and starts_at < now();
end
$$;

-- Which of these Gmail messages were already imported (so they aren't downloaded again).
-- Site admins only: the import is an admin tool.
create function public.imported_gmail_messages(p_ids text[])
returns setof text
language sql stable security definer set search_path = '' as $$
  select distinct gmail_message_id from public.source_files
  where private.is_site_admin() and gmail_message_id = any (p_ids)
$$;

revoke execute on function public.mark_session_files_gone(uuid) from public, anon;
revoke execute on function public.imported_gmail_messages(text[]) from public, anon;
grant execute on function public.mark_session_files_gone(uuid) to authenticated;
grant execute on function public.imported_gmail_messages(text[]) to authenticated;
