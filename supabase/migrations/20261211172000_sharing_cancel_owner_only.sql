-- set_contact_sharing: only the person's own changes withdraw their pending requests (a site
-- admin editing the chips on the person page must not cancel them).

-- Sharing chips: adding a group is immediate; taking one away is a request for groups I
-- don't administer. Site admins change it directly. Returns the groups still pending.
create or replace function public.set_contact_sharing(p_kind text, p_id uuid, p_group_ids uuid[])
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

