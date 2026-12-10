-- Contact visibility settings ("Advanced" settings in the UI).
--   Group:   members may see each other's emails/phones — off by default.
--   Session: people on the session may see each other's — on by default.
-- People outside both never see contacts. The person, site admins, admins of the person's
-- groups and hosts of a session the person is on always can.
-- Also: people on the same session can see each other's profile (name, nicknames).

alter table public.groups
  add column contacts_visible_to_members boolean not null default false;
alter table public.sessions
  add column contacts_visible_to_attendees boolean not null default true;

create or replace function private.can_see_contacts(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_site_admin()
    or p = private.my_profile_id()
    -- shared group where I am admin, or where the group lets members see contacts
    or exists (
      select 1 from public.group_members mine
      join public.group_members theirs on theirs.group_id = mine.group_id
      join public.groups g on g.id = mine.group_id
      where mine.profile_id = private.my_profile_id() and theirs.profile_id = p
        and (mine.role = 'admin' or g.contacts_visible_to_members)
    )
    -- a session they are on, where I am host, or I am on it too and the session allows it
    or exists (
      select 1 from public.attendees theirs
      join public.sessions s on s.id = theirs.session_id
      where theirs.profile_id = p
        and (
          private.is_session_host(s.id)
          or (s.contacts_visible_to_attendees and private.is_attendee(s.id))
        )
    )
$$;

create or replace function private.can_see_profile(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_site_admin()
    or p = private.my_profile_id()
    or exists (
      select 1 from public.group_members mine
      join public.group_members theirs on theirs.group_id = mine.group_id
      where mine.profile_id = private.my_profile_id() and theirs.profile_id = p
    )
    or exists (
      select 1 from public.attendees theirs
      where theirs.profile_id = p
        and (private.is_session_host(theirs.session_id) or private.is_attendee(theirs.session_id))
    )
$$;
