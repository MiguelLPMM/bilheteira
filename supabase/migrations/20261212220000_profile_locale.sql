-- Phase 10: each person's language, so texts made without them in the room (push
-- notifications, their calendar feed) come in the language they use the app in.

alter table public.profiles
  add column locale text not null default 'pt' check (locale in ('pt', 'en'));

-- Saved when someone switches the language (the app's cookie stays the source while browsing).
create function public.set_my_locale(p_locale text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_locale not in ('pt', 'en') then raise exception 'bad locale' using errcode = '22023'; end if;
  update public.profiles set locale = p_locale where id = private.my_profile_id();
end
$$;

revoke execute on function public.set_my_locale(text) from public, anon;
grant execute on function public.set_my_locale(text) to authenticated;
