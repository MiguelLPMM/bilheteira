-- Choosing which notifications to get: each person can turn off topics (empty = all on). The
-- outbox still gets every row (for an in-app list later); only sending skips muted topics.
alter table public.profiles add column push_muted text[] not null default '{}'
  check (push_muted <@ array['seats', 'listed', 'new_session', 'swaps', 'group_invite', 'reminder']::text[]);

-- "No reminder" is now the reminder topic turned off.
update public.profiles set push_muted = array['reminder'], reminder_minutes = 60 where reminder_minutes = 0;

create function public.set_push_muted(p_muted text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
begin
  if me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.profiles set push_muted = (select coalesce(array_agg(distinct t), '{}') from unnest(p_muted) t) where id = me;
end
$$;
revoke all on function public.set_push_muted(text[]) from public, anon;
grant execute on function public.set_push_muted(text[]) to authenticated;
