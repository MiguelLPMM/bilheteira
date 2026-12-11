-- Emails added by a group admin can be a way into someone else's account (the admin adds an
-- address they control, then logs in with it). So such an email starts "pending" and is not
-- used for login until it is approved — by the person (in their profile) or by a site admin.
--
-- Exception: it works straight away when the person has never logged in AND every group they
-- are in is administered by whoever adds it (that admin effectively manages this person).
-- Emails added by site admins, by import of new people, or by the person themselves (with a
-- code) are trusted as before.

alter table public.profile_emails
  add column pending boolean not null default false,
  add column added_by uuid references public.profiles (id) on delete set null;

-- Logging in links only to approved emails.
create or replace function private.link_user_by_email(uid uuid, addr text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if uid is null or addr is null then return; end if;
  update public.profile_emails set verified = true where lower(email) = lower(addr) and not pending;
  insert into public.profile_logins (user_id, profile_id)
  select uid, pe.profile_id from public.profile_emails pe
  where lower(pe.email) = lower(addr) and not pe.pending
  on conflict (user_id) do nothing;
end
$$;

-- Link existing logins when an email is added already approved, or when it gets approved.
create or replace function private.on_profile_email_added() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
begin
  if new.pending then return new; end if;
  if tg_op = 'UPDATE' and not old.pending then return new; end if;
  select u.id into uid from auth.users u
  where lower(u.email) = lower(new.email) and u.email_confirmed_at is not null;
  if uid is not null then
    perform private.link_user_by_email(uid, new.email);
  end if;
  return new;
end
$$;

create trigger link_profile_on_email_approved
  after update of pending on public.profile_emails
  for each row execute function private.on_profile_email_added();

-- Group admins: phones always; emails pending unless the exception above applies.
create or replace function public.admin_add_contact(p_profile_id uuid, p_kind text, p_value text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
  v text := btrim(p_value);
  site_admin boolean := private.is_site_admin();
  owns_person boolean;
begin
  if v is null or v = '' then raise exception 'empty value'; end if;
  if not site_admin and not exists (
    select 1 from public.group_members adm
    join public.group_members theirs on theirs.group_id = adm.group_id
    where adm.profile_id = me and adm.role = 'admin' and theirs.profile_id = p_profile_id
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_kind = 'phone' then
    insert into public.profile_phones (profile_id, phone) values (p_profile_id, v);
  elsif p_kind = 'email' then
    owns_person := not exists (select 1 from public.profile_logins where profile_id = p_profile_id)
      and not exists (
        select 1 from public.group_members theirs
        where theirs.profile_id = p_profile_id
          and not exists (
            select 1 from public.group_members adm
            where adm.group_id = theirs.group_id and adm.profile_id = me and adm.role = 'admin'
          )
      );
    insert into public.profile_emails (profile_id, email, pending, added_by)
    values (p_profile_id, lower(v), not (site_admin or owns_person), me);
  else
    raise exception 'unknown kind %', p_kind;
  end if;
end
$$;

-- Approve or reject a pending email: the person themselves, or a site admin.
create function public.review_email(p_email_id uuid, p_approve boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
begin
  select profile_id into owner from public.profile_emails where id = p_email_id and pending;
  if owner is null then raise exception 'not found' using errcode = 'P0002'; end if;
  if not (private.is_site_admin() or owner = private.my_profile_id()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_approve then
    update public.profile_emails set pending = false where id = p_email_id;
  else
    delete from public.profile_emails where id = p_email_id;
  end if;
end
$$;

revoke execute on function public.review_email(uuid, boolean) from public, anon;
grant execute on function public.review_email(uuid, boolean) to authenticated;
