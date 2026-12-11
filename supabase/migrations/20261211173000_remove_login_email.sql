-- request_removal: the email I'm logged in with can be removed (I'm then logged out);
-- only my last email can't.

-- Remove one of my emails, phones or nicknames. Returns {status: 'removed'|'pending',
-- waiting: [group ids]}.
create or replace function public.request_removal(p_kind text, p_id uuid)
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

