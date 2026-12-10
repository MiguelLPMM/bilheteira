-- A person can log in with any of their emails. Supabase Auth creates one login (auth user)
-- per email address, so profiles ↔ logins is one-to-many: replace profiles.user_id with
-- profile_logins. (Google sign-in with an address that already has a login joins that login.)
--
-- Every row in profile_emails is trusted: admins add them, or the person proves ownership
-- with a code (done on the server). So a login with any listed email joins that profile.

create table public.profile_logins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index on public.profile_logins (profile_id);

insert into public.profile_logins (user_id, profile_id)
select user_id, id from public.profiles where user_id is not null;

create or replace function private.my_profile_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select profile_id from public.profile_logins where user_id = (select auth.uid())
$$;

create or replace function private.is_site_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.site_admins sa
    join public.profile_logins pl on pl.profile_id = sa.profile_id
    where pl.user_id = (select auth.uid())
  )
$$;

create or replace function private.link_user_by_email(uid uuid, addr text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if uid is null or addr is null then return; end if;
  update public.profile_emails set verified = true where lower(email) = lower(addr);
  insert into public.profile_logins (user_id, profile_id)
  select uid, pe.profile_id from public.profile_emails pe where lower(pe.email) = lower(addr)
  on conflict (user_id) do nothing;
end
$$;
revoke execute on function private.link_user_by_email(uuid, text) from public, anon, authenticated;

alter table public.profiles drop column user_id;

alter table public.profile_logins enable row level security;
create policy "site admins: all" on public.profile_logins for all to authenticated
  using ((select private.is_site_admin())) with check ((select private.is_site_admin()));
create policy "logins: read own" on public.profile_logins
  for select to authenticated using (user_id = (select auth.uid()));
grant select on public.profile_logins to authenticated;
grant all on public.profile_logins to service_role;
