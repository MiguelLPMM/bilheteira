-- The name other people see is its own field, set by admins; nicknames are only for matching
-- names in lists. (Picking "the first nickname" was unreliable: an import adds them all at the
-- same instant.)
alter table public.profiles
  add column display_name text check (display_name is null or char_length(display_name) between 1 and 40);

-- Start from the nickname that was clearly added first; when several share the first instant
-- it's a guess, so leave it empty for an admin to choose.
update public.profiles p set display_name = f.nickname
from (
  select n.profile_id, min(n.nickname) as nickname
  from public.profile_nicknames n
  where n.created_at = (select min(x.created_at) from public.profile_nicknames x where x.profile_id = n.profile_id)
  group by n.profile_id
  having count(*) = 1
) f
where f.profile_id = p.id;

-- One name per person, whoever looks: the display name, else "first last", else (guests with
-- only nicknames) the oldest nickname.
create or replace function public.display_names(p_profile_ids uuid[])
returns table (profile_id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select p.id,
         coalesce(
           p.display_name,
           nullif(btrim(p.first_name || ' ' || p.last_name), ''),
           (select n.nickname from public.profile_nicknames n
            where n.profile_id = p.id order by n.created_at, n.id limit 1)
         )
  from public.profiles p
  where p.id = any (p_profile_ids) and private.can_see_profile(p.id);
$$;

-- Site admins, or admins of a group the person is in. Empty clears it.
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
end
$$;
revoke all on function public.set_display_name(uuid, text) from public, anon;
grant execute on function public.set_display_name(uuid, text) to authenticated;
