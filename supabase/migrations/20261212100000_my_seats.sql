-- Phase 5a: my own seats, for home cards and the session page. Works even when the session
-- hides seats or the list from attendees (you always know where you sit).
create function public.my_seats(p_session_ids uuid[])
returns table (session_id uuid, ticket_id uuid, seat_row text, seat_number integer,
               ticket_type text, png_path text, pdf_path text)
language sql stable security definer set search_path = '' as $$
  select t.session_id, t.id, t.seat_row, t.seat_number, t.ticket_type, t.png_path, t.pdf_path
  from public.tickets t
  join public.attendees a on a.id = t.attendee_id
  where a.profile_id = private.my_profile_id()
    and t.session_id = any (coalesce(p_session_ids, '{}'))
  order by t.session_id, private.ticket_order(t.seat_row, t.seat_number)
$$;
revoke execute on function public.my_seats(uuid[]) from public, anon;
grant execute on function public.my_seats(uuid[]) to authenticated;

-- Sessions I'm on the list of (also those hidden from attendees by visibility).
create function public.my_sessions()
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct a.session_id from public.attendees a where a.profile_id = private.my_profile_id()
$$;
revoke execute on function public.my_sessions() from public, anon;
grant execute on function public.my_sessions() to authenticated;
