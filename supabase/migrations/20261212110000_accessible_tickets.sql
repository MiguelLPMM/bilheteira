-- Phase 5b: the tickets whose files I can open in a session (storage rules check again).
create function public.accessible_tickets(p_session_id uuid)
returns table (ticket_id uuid, seat_row text, seat_number integer, ticket_type text,
               attendee_id uuid, png_path text, pdf_path text, mine boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, t.seat_row, t.seat_number, t.ticket_type, t.attendee_id, t.png_path, t.pdf_path,
         exists (select 1 from public.attendees a where a.id = t.attendee_id and a.profile_id = private.my_profile_id())
  from public.tickets t
  where t.session_id = p_session_id and private.can_access_ticket(t.id)
  order by private.ticket_order(t.seat_row, t.seat_number)
$$;
revoke execute on function public.accessible_tickets(uuid) from public, anon;
grant execute on function public.accessible_tickets(uuid) to authenticated;
