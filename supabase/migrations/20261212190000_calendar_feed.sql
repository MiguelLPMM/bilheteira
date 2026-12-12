-- A private calendar feed per person ("Cinema"), subscribed once in Google/Apple Calendar.
-- The link carries a secret token (its own table, so nobody else can read it); making a new
-- one breaks the old link.
create table public.calendar_tokens (
  profile_id  uuid primary key references public.profiles (id) on delete cascade,
  token       uuid not null unique default gen_random_uuid(),
  created_at  timestamptz not null default now()
);
alter table public.calendar_tokens enable row level security;
-- No policies: only the functions below (and the server with the secret key) touch it.

-- My token, created on first use.
create function public.my_calendar_token() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
  t uuid;
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.calendar_tokens (profile_id) values (me) on conflict (profile_id) do nothing;
  select token into t from public.calendar_tokens where profile_id = me;
  return t;
end
$$;

create function public.reset_calendar_token() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
  t uuid := gen_random_uuid();
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.calendar_tokens (profile_id, token) values (me, t)
  on conflict (profile_id) do update set token = excluded.token, created_at = now();
  return t;
end
$$;
revoke all on function public.my_calendar_token() from public, anon;
revoke all on function public.reset_calendar_token() from public, anon;
grant execute on function public.my_calendar_token() to authenticated;
grant execute on function public.reset_calendar_token() to authenticated;
