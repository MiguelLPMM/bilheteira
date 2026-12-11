-- Remember logins that stopped opening a profile because their email was removed from it,
-- so the "no profile" screen can say so ("this email was removed from your profile") instead
-- of "this email belongs to nobody". Cleared if the login is linked to a profile again.

create table public.removed_logins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  removed_at  timestamptz not null default now()
);
alter table public.removed_logins enable row level security;
create policy "removed logins: read own" on public.removed_logins
  for select to authenticated using (user_id = (select auth.uid()));
grant select on public.removed_logins to authenticated;
grant all on public.removed_logins to service_role;

create or replace function private.unlink_removed_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  with gone as (
    delete from public.profile_logins pl
    using auth.users u
    where pl.user_id = u.id and pl.profile_id = old.profile_id and lower(u.email) = lower(old.email)
    returning pl.user_id
  )
  insert into public.removed_logins (user_id)
  select user_id from gone
  on conflict (user_id) do update set removed_at = now();
  return old;
end
$$;

create function private.clear_removed_login() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.removed_logins where user_id = new.user_id;
  return new;
end
$$;
create trigger clear_removed_login after insert on public.profile_logins
  for each row execute function private.clear_removed_login();
