-- The display name already counts as a nickname for matching, so it isn't kept in the nickname
-- list as well.
delete from public.profile_nicknames n
using public.profiles p
where p.id = n.profile_id and p.display_name is not null and lower(n.nickname) = lower(p.display_name);

create or replace function public.set_display_name(p_profile_id uuid, p_name text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v text := nullif(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), '');
begin
  if not (
    private.is_site_admin()
    or exists (select 1 from public.group_members gm
               where gm.profile_id = p_profile_id and private.is_group_admin(gm.group_id))
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v is not null and char_length(v) > 40 then
    raise exception 'too long' using errcode = '22023';
  end if;
  update public.profiles set display_name = v where id = p_profile_id;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  -- Not twice: the same text as a nickname goes.
  if v is not null then
    delete from public.profile_nicknames where profile_id = p_profile_id and lower(nickname) = lower(v);
  end if;
end
$$;
