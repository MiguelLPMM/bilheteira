-- Anyone with a profile can create a group and becomes its first admin.
-- Limit against spam: 3 per hour and 10 per day (site admins: no limit).
create function public.create_group(p_name text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
  v text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  gid uuid;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if v = '' or length(v) > 60 then raise exception 'invalid name' using errcode = '22023'; end if;
  if not private.is_site_admin() and (
    (select count(*) from public.groups where created_by = me and created_at > now() - interval '1 hour') >= 3
    or (select count(*) from public.groups where created_by = me and created_at > now() - interval '1 day') >= 10
  ) then
    raise exception 'too many groups' using errcode = 'P0429';
  end if;

  insert into public.groups (name, created_by) values (v, me) returning id into gid;
  insert into public.group_members (group_id, profile_id, role) values (gid, me, 'admin');
  return gid;
end
$$;

revoke execute on function public.create_group(text) from public, anon;
grant execute on function public.create_group(text) to authenticated;
