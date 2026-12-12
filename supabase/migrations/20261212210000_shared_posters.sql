-- Sessions of the same film share its poster: a new session takes the poster of another
-- session with the same title, and picking a poster fills in the same-title sessions that
-- have none. Hosts can still pick a different one per session (two films with one name).

create function private.session_poster_from_title() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.poster_url is null then
    select s.poster_url into new.poster_url from public.sessions s
    where s.film_title = new.film_title and s.poster_url is not null
    order by s.created_at desc limit 1;
  end if;
  return new;
end
$$;

create trigger sessions_poster_from_title
  before insert on public.sessions
  for each row execute function private.session_poster_from_title();

create function private.share_poster_by_title() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() = 1 then
    update public.sessions set poster_url = new.poster_url
    where film_title = new.film_title and poster_url is null and id <> new.id;
  end if;
  return null;
end
$$;

create trigger sessions_share_poster
  after update of poster_url on public.sessions
  for each row when (new.poster_url is not null and new.poster_url is distinct from old.poster_url)
  execute function private.share_poster_by_title();

-- Existing sessions without a poster take one from a same-title session.
update public.sessions s set poster_url = (
  select o.poster_url from public.sessions o
  where o.film_title = s.film_title and o.poster_url is not null
  order by o.created_at desc limit 1
)
where s.poster_url is null
  and exists (select 1 from public.sessions o where o.film_title = s.film_title and o.poster_url is not null);
