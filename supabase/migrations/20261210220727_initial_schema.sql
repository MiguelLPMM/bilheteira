-- Bilheteira — initial schema: people, groups, sessions, lists, tickets, access log.
-- Permissions are enforced with Row Level Security. Helper functions live in the
-- `private` schema, which is not exposed through the Data API.

create extension if not exists unaccent with schema extensions;

create schema if not exists private;
grant usage on schema private to anon, authenticated;

-- ============================================================================
-- Types
-- ============================================================================

create type public.member_role as enum ('member', 'admin');
-- Who in a group may do something.
create type public.group_permission as enum ('nobody', 'admins', 'members');
create type public.swap_policy as enum ('both_or_admin', 'both', 'admin');
-- Cumulative: each level includes the ones before it.
--   session = film, cinema, time · seats = the seat grid · full = also the list of people
create type public.visibility_level as enum ('none', 'session', 'seats', 'full');
create type public.ticket_access as enum ('all', 'own', 'own_plus');
create type public.match_status as enum ('matched', 'ambiguous', 'unmatched', 'guest');
create type public.file_origin as enum ('upload', 'gmail');
create type public.access_action as enum ('view', 'download_png', 'download_pdf', 'copy', 'share');

-- ============================================================================
-- People
-- ============================================================================

create table public.profiles (
  id          uuid primary key default gen_random_uuid(),
  first_name  text not null check (btrim(first_name) <> ''),
  last_name   text not null check (btrim(last_name) <> ''),
  -- Set when someone logs in with one of the profile's emails.
  user_id     uuid unique references auth.users (id) on delete set null,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);

create table public.profile_emails (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  email       text not null check (email ~ '^[^@\s]+@[^@\s]+$'),
  -- True once the owner has logged in with it (or confirmed it with a code).
  verified    boolean not null default false,
  created_at  timestamptz not null default now()
);
create unique index profile_emails_email_key on public.profile_emails (lower(email));
create index on public.profile_emails (profile_id);

create table public.profile_phones (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  phone       text not null check (btrim(phone) <> ''),
  created_at  timestamptz not null default now(),
  unique (profile_id, phone)
);

create table public.site_admins (
  profile_id  uuid primary key references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now()
);

-- ============================================================================
-- Groups
-- ============================================================================

create table public.groups (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null check (btrim(name) <> ''),
  -- Group settings (defaults agreed in the plan).
  session_creation   public.group_permission not null default 'admins',
  ticket_adding      public.group_permission not null default 'members',
  free_seat_joining  public.group_permission not null default 'nobody',
  swap_policy        public.swap_policy not null default 'both_or_admin',
  created_by         uuid references public.profiles (id) on delete set null,
  created_at         timestamptz not null default now()
);

create table public.group_members (
  group_id    uuid not null references public.groups (id) on delete cascade,
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  role        public.member_role not null default 'member',
  created_at  timestamptz not null default now(),
  primary key (group_id, profile_id)
);
create index on public.group_members (profile_id);

-- Global nicknames (group_id null) and nicknames used only inside one group.
create table public.profile_nicknames (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  group_id    uuid references public.groups (id) on delete cascade,
  nickname    text not null check (btrim(nickname) <> ''),
  created_at  timestamptz not null default now()
);
create unique index profile_nicknames_key
  on public.profile_nicknames (profile_id, coalesce(group_id, '00000000-0000-0000-0000-000000000000'), lower(nickname));

-- ============================================================================
-- Sessions
-- ============================================================================

create table public.sessions (
  id                   uuid primary key default gen_random_uuid(),
  film_title           text not null,
  film_format          text,
  cinema               text not null,
  room                 text,
  starts_at            timestamptz not null,
  ends_at              timestamptz,
  -- Exact NOS session link; null → the app links to the NOS film listing.
  nos_url              text check (nos_url is null or nos_url ~ '^https://'),
  poster_url           text,
  -- What each category of viewer can see.
  public_visibility    public.visibility_level not null default 'none',
  group_visibility     public.visibility_level not null default 'full',
  attendee_visibility  public.visibility_level not null default 'full',
  keep_files           boolean not null default false,
  files_deleted_at     timestamptz,
  created_by           uuid references public.profiles (id) on delete set null,
  created_at           timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);
create index on public.sessions (starts_at);

-- Groups whose members can see the session.
create table public.session_groups (
  session_id  uuid not null references public.sessions (id) on delete cascade,
  group_id    uuid not null references public.groups (id) on delete cascade,
  primary key (session_id, group_id)
);
create index on public.session_groups (group_id);

-- Creator and co-hosts.
create table public.session_hosts (
  session_id  uuid not null references public.sessions (id) on delete cascade,
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (session_id, profile_id)
);
create index on public.session_hosts (profile_id);

-- The main list, plus sub-lists of people who added their own tickets.
create table public.session_lists (
  id                uuid primary key default gen_random_uuid(),
  session_id        uuid not null references public.sessions (id) on delete cascade,
  is_main           boolean not null default false,
  owner_profile_id  uuid references public.profiles (id) on delete set null,
  -- The list as typed: one name per line, in order.
  raw_text          text not null default '',
  -- Which tickets of THIS list the session's attendees can open.
  ticket_access     public.ticket_access not null default 'all',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index session_lists_one_main on public.session_lists (session_id) where is_main;

create table public.attendees (
  id             uuid primary key default gen_random_uuid(),
  session_id     uuid not null references public.sessions (id) on delete cascade,
  list_id        uuid not null references public.session_lists (id) on delete cascade,
  position       integer not null check (position >= 0),
  raw_name       text not null check (btrim(raw_name) <> ''),
  profile_id     uuid references public.profiles (id) on delete set null,
  match_status   public.match_status not null default 'unmatched',
  checked_in_at  timestamptz,
  created_at     timestamptz not null default now(),
  unique (list_id, position) deferrable initially deferred,
  -- A person appears at most once per session.
  unique (session_id, profile_id)
);
create index on public.attendees (profile_id);

-- ============================================================================
-- Files and tickets
-- ============================================================================

-- Original purchase PDFs (storage bucket "originals": <session_id>/<id>.pdf).
create table public.source_files (
  id                uuid primary key default gen_random_uuid(),
  session_id        uuid not null references public.sessions (id) on delete cascade,
  storage_path      text not null,
  sha256            text not null,
  origin            public.file_origin not null default 'upload',
  gmail_message_id  text,
  uploaded_by       uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  unique (session_id, sha256)
);

-- One row per seat (storage bucket "tickets": <session_id>/<id>.pdf and .png).
create table public.tickets (
  id              uuid primary key default gen_random_uuid(),
  session_id      uuid not null references public.sessions (id) on delete cascade,
  list_id         uuid not null references public.session_lists (id) on delete restrict,
  source_file_id  uuid references public.source_files (id) on delete set null,
  -- Per-seat UUID printed by NOS; stops the same ticket being added twice anywhere.
  nos_uuid        text unique,
  seat_row        text not null,
  seat_number     integer not null check (seat_number > 0),
  ticket_type     text,
  page            integer not null default 0,
  crop_top        real not null,
  pdf_path        text,
  png_path        text,
  -- Seat assignment; once set it stays until changed on purpose.
  attendee_id     uuid unique references public.attendees (id) on delete set null,
  assigned_at     timestamptz,
  created_at      timestamptz not null default now(),
  unique (session_id, seat_row, seat_number)
);
create index on public.tickets (list_id);

-- Prices are only for hosts and admins, so they live in their own table.
create table public.ticket_prices (
  ticket_id    uuid primary key references public.tickets (id) on delete cascade,
  price_cents  integer not null check (price_cents >= 0)
);

-- Extra tickets an attendee may open when the list uses 'own_plus'.
create table public.ticket_grants (
  ticket_id    uuid not null references public.tickets (id) on delete cascade,
  attendee_id  uuid not null references public.attendees (id) on delete cascade,
  primary key (ticket_id, attendee_id)
);

create table public.access_log (
  id          bigint generated always as identity primary key,
  session_id  uuid not null references public.sessions (id) on delete cascade,
  ticket_id   uuid references public.tickets (id) on delete set null,
  profile_id  uuid references public.profiles (id) on delete set null,
  action      public.access_action not null,
  created_at  timestamptz not null default now()
);
create index on public.access_log (session_id, created_at desc);

-- ============================================================================
-- Permission helpers (security definer: they read tables the caller may not see)
-- ============================================================================

create function private.my_profile_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.profiles where user_id = (select auth.uid())
$$;

create function private.is_site_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.site_admins sa
    join public.profiles p on p.id = sa.profile_id
    where p.user_id = (select auth.uid())
  )
$$;

create function private.is_group_member(g uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.group_members
    where group_id = g and profile_id = private.my_profile_id()
  )
$$;

create function private.is_group_admin(g uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_site_admin() or exists (
    select 1 from public.group_members
    where group_id = g and profile_id = private.my_profile_id() and role = 'admin'
  )
$$;

-- Profiles I share at least one group with (or my own).
create function private.can_see_profile(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_site_admin()
    or p = private.my_profile_id()
    or exists (
      select 1 from public.group_members mine
      join public.group_members theirs on theirs.group_id = mine.group_id
      where mine.profile_id = private.my_profile_id() and theirs.profile_id = p
    )
$$;

-- Emails and phones: the person, site admins and admins of the person's groups.
create function private.can_see_contacts(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_site_admin()
    or p = private.my_profile_id()
    or exists (
      select 1 from public.group_members adm
      join public.group_members theirs on theirs.group_id = adm.group_id
      where adm.profile_id = private.my_profile_id() and adm.role = 'admin'
        and theirs.profile_id = p
    )
$$;

-- Hosts: site admins, the session's creator/co-hosts, admins of a linked group.
create function private.is_session_host(s uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_site_admin()
    or exists (
      select 1 from public.session_hosts
      where session_id = s and profile_id = private.my_profile_id()
    )
    or exists (
      select 1 from public.session_groups sg
      join public.group_members gm on gm.group_id = sg.group_id
      where sg.session_id = s and gm.profile_id = private.my_profile_id() and gm.role = 'admin'
    )
$$;

create function private.is_attendee(s uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.attendees
    where session_id = s and profile_id = private.my_profile_id()
  )
$$;

-- What I can see of a session: the highest level among the categories I belong to.
create function private.session_visibility(s uuid) returns public.visibility_level
language sql stable security definer set search_path = '' as $$
  select case
    when private.is_session_host(s) then 'full'::public.visibility_level
    else greatest(
      ses.public_visibility,
      case when exists (
        select 1 from public.session_groups sg
        join public.group_members gm on gm.group_id = sg.group_id
        where sg.session_id = s and gm.profile_id = private.my_profile_id()
      ) then ses.group_visibility end,
      case when private.is_attendee(s) then ses.attendee_visibility end
    )
  end
  from public.sessions ses
  where ses.id = s
$$;

-- Can I open this ticket's PDF/PNG?
create function private.can_access_ticket(t uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select
      private.is_session_host(tk.session_id)
      or (
        private.is_attendee(tk.session_id)
        and case l.ticket_access
          when 'all' then true
          when 'own' then exists (
            select 1 from public.attendees a
            where a.id = tk.attendee_id and a.profile_id = private.my_profile_id()
          )
          when 'own_plus' then exists (
            select 1 from public.attendees a
            where a.id = tk.attendee_id and a.profile_id = private.my_profile_id()
          ) or exists (
            select 1 from public.ticket_grants g
            join public.attendees a on a.id = g.attendee_id
            where g.ticket_id = tk.id and a.profile_id = private.my_profile_id()
          )
        end
      )
    from public.tickets tk
    join public.session_lists l on l.id = tk.list_id
    where tk.id = t
  ), false)
$$;

-- Text → uuid without raising on malformed input (used on storage paths).
create function private.try_uuid(v text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return v::uuid;
exception when others then
  return null;
end
$$;

grant execute on all functions in schema private to anon, authenticated;

-- ============================================================================
-- Linking logins to profiles
-- ============================================================================

-- When someone logs in with a confirmed email (code or Google) that belongs to a profile,
-- connect the login to that profile and mark the email as verified.
create function private.link_user_by_email(uid uuid, addr text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if uid is null or addr is null then return; end if;
  update public.profile_emails set verified = true where lower(email) = lower(addr);
  if exists (select 1 from public.profiles where user_id = uid) then return; end if;
  update public.profiles p set user_id = uid
  where p.user_id is null
    and p.id = (select pe.profile_id from public.profile_emails pe where lower(pe.email) = lower(addr));
end
$$;

create function private.on_auth_user_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is not null then
    perform private.link_user_by_email(new.id, new.email);
  end if;
  return new;
end
$$;

create trigger link_profile_on_login
  after insert or update of email, email_confirmed_at on auth.users
  for each row execute function private.on_auth_user_changed();

-- An email added to a profile after that person already has a login links them too.
create function private.on_profile_email_added() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
begin
  select u.id into uid from auth.users u
  where lower(u.email) = lower(new.email) and u.email_confirmed_at is not null;
  if uid is not null then
    perform private.link_user_by_email(uid, new.email);
  end if;
  return new;
end
$$;

create trigger link_profile_on_email_added
  after insert on public.profile_emails
  for each row execute function private.on_profile_email_added();

revoke execute on function private.link_user_by_email(uuid, text) from public, anon, authenticated;
revoke execute on function private.on_auth_user_changed() from public, anon, authenticated;
revoke execute on function private.on_profile_email_added() from public, anon, authenticated;

-- ============================================================================
-- Row Level Security
-- ============================================================================

alter table public.profiles          enable row level security;
alter table public.profile_emails    enable row level security;
alter table public.profile_phones    enable row level security;
alter table public.profile_nicknames enable row level security;
alter table public.site_admins       enable row level security;
alter table public.groups            enable row level security;
alter table public.group_members     enable row level security;
alter table public.sessions          enable row level security;
alter table public.session_groups    enable row level security;
alter table public.session_hosts     enable row level security;
alter table public.session_lists     enable row level security;
alter table public.attendees         enable row level security;
alter table public.source_files      enable row level security;
alter table public.tickets           enable row level security;
alter table public.ticket_prices     enable row level security;
alter table public.ticket_grants     enable row level security;
alter table public.access_log        enable row level security;

-- Site admins can do everything.
do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'profile_emails', 'profile_phones', 'profile_nicknames', 'site_admins',
    'groups', 'group_members', 'sessions', 'session_groups', 'session_hosts',
    'session_lists', 'attendees', 'source_files', 'tickets', 'ticket_prices',
    'ticket_grants', 'access_log'
  ] loop
    execute format(
      'create policy "site admins: all" on public.%I for all to authenticated
         using ((select private.is_site_admin())) with check ((select private.is_site_admin()))', t);
  end loop;
end $$;

-- People ---------------------------------------------------------------------

create policy "profiles: read shared groups" on public.profiles
  for select to authenticated using (private.can_see_profile(id));

create policy "emails: read" on public.profile_emails
  for select to authenticated using (private.can_see_contacts(profile_id));

create policy "phones: read" on public.profile_phones
  for select to authenticated using (private.can_see_contacts(profile_id));
-- Adding is instant; removing needs approval (handled by a request flow, not here).
create policy "phones: add own" on public.profile_phones
  for insert to authenticated with check (profile_id = (select private.my_profile_id()));

create policy "nicknames: read" on public.profile_nicknames
  for select to authenticated using (
    private.can_see_profile(profile_id)
    and (group_id is null or private.is_group_member(group_id))
  );
create policy "nicknames: add own global" on public.profile_nicknames
  for insert to authenticated with check (
    profile_id = (select private.my_profile_id()) and group_id is null
  );
create policy "nicknames: group admins manage group nicknames" on public.profile_nicknames
  for all to authenticated
  using (group_id is not null and private.is_group_admin(group_id))
  with check (group_id is not null and private.is_group_admin(group_id));

create policy "site admins: read own row" on public.site_admins
  for select to authenticated using (profile_id = (select private.my_profile_id()));

-- Groups ---------------------------------------------------------------------

create policy "groups: members read" on public.groups
  for select to authenticated using (private.is_group_member(id));
create policy "groups: admins update" on public.groups
  for update to authenticated using (private.is_group_admin(id)) with check (private.is_group_admin(id));

create policy "group members: members read" on public.group_members
  for select to authenticated using (private.is_group_member(group_id));
create policy "group members: admins manage" on public.group_members
  for all to authenticated
  using (private.is_group_admin(group_id)) with check (private.is_group_admin(group_id));

-- Sessions -------------------------------------------------------------------

create policy "sessions: read by visibility" on public.sessions
  for select to anon, authenticated using (private.session_visibility(id) >= 'session');
create policy "sessions: hosts update" on public.sessions
  for update to authenticated using (private.is_session_host(id)) with check (private.is_session_host(id));
create policy "sessions: hosts delete" on public.sessions
  for delete to authenticated using (private.is_session_host(id));

create policy "session groups: read" on public.session_groups
  for select to anon, authenticated using (private.session_visibility(session_id) >= 'session');
create policy "session hosts: read" on public.session_hosts
  for select to anon, authenticated using (private.session_visibility(session_id) >= 'session');
create policy "session hosts: hosts manage" on public.session_hosts
  for all to authenticated
  using (private.is_session_host(session_id)) with check (private.is_session_host(session_id));

create policy "lists: read" on public.session_lists
  for select to anon, authenticated using (private.session_visibility(session_id) >= 'full');
create policy "lists: hosts manage" on public.session_lists
  for all to authenticated
  using (private.is_session_host(session_id)) with check (private.is_session_host(session_id));
create policy "lists: owners update own sub-list" on public.session_lists
  for update to authenticated
  using (not is_main and owner_profile_id = (select private.my_profile_id()))
  with check (not is_main and owner_profile_id = (select private.my_profile_id()));

create policy "attendees: read" on public.attendees
  for select to anon, authenticated using (private.session_visibility(session_id) >= 'full');
create policy "attendees: hosts manage" on public.attendees
  for all to authenticated
  using (private.is_session_host(session_id)) with check (private.is_session_host(session_id));

-- Files and tickets -----------------------------------------------------------

create policy "source files: hosts" on public.source_files
  for all to authenticated
  using (private.is_session_host(session_id)) with check (private.is_session_host(session_id));

create policy "tickets: read seats" on public.tickets
  for select to anon, authenticated using (private.session_visibility(session_id) >= 'seats');
create policy "tickets: hosts manage" on public.tickets
  for all to authenticated
  using (private.is_session_host(session_id)) with check (private.is_session_host(session_id));

create policy "prices: hosts" on public.ticket_prices
  for all to authenticated
  using (private.is_session_host((select session_id from public.tickets where id = ticket_id)))
  with check (private.is_session_host((select session_id from public.tickets where id = ticket_id)));

create policy "grants: read own" on public.ticket_grants
  for select to authenticated using (
    exists (select 1 from public.attendees a
            where a.id = attendee_id and a.profile_id = (select private.my_profile_id()))
  );
create policy "grants: hosts manage" on public.ticket_grants
  for all to authenticated
  using (private.is_session_host((select session_id from public.tickets where id = ticket_id)))
  with check (private.is_session_host((select session_id from public.tickets where id = ticket_id)));

create policy "access log: hosts read" on public.access_log
  for select to authenticated using (private.is_session_host(session_id));
create policy "access log: write own" on public.access_log
  for insert to authenticated with check (
    profile_id = (select private.my_profile_id())
    and (ticket_id is null or private.can_access_ticket(ticket_id))
  );

-- ============================================================================
-- Data API grants (tables are not exposed automatically in this project)
-- ============================================================================

grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on public.sessions, public.session_groups, public.session_hosts,
  public.session_lists, public.attendees, public.tickets to anon;
grant usage on all sequences in schema public to authenticated;

-- ============================================================================
-- Storage
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('originals', 'originals', false, 10485760, array['application/pdf']),
  ('tickets',   'tickets',   false, 5242880,  array['application/pdf', 'image/png']);

-- originals/<session_id>/<source_file_id>.pdf — hosts only.
create policy "originals: hosts" on storage.objects
  for all to authenticated
  using (bucket_id = 'originals'
         and private.is_session_host(private.try_uuid((storage.foldername(name))[1])))
  with check (bucket_id = 'originals'
              and private.is_session_host(private.try_uuid((storage.foldername(name))[1])));

-- tickets/<session_id>/<ticket_id>.(pdf|png) — read by whoever can access the ticket.
create policy "tickets: read if allowed" on storage.objects
  for select to authenticated
  using (bucket_id = 'tickets'
         and private.can_access_ticket(private.try_uuid(split_part(storage.filename(name), '.', 1))));
create policy "tickets: hosts write" on storage.objects
  for all to authenticated
  using (bucket_id = 'tickets'
         and private.is_session_host(private.try_uuid((storage.foldername(name))[1])))
  with check (bucket_id = 'tickets'
              and private.is_session_host(private.try_uuid((storage.foldername(name))[1])));
