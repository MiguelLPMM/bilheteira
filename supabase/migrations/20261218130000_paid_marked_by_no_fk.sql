-- paid_marked_by is only a note of who ticked. As a second link from attendees to profiles
-- it made "attendees → profiles" embeds ambiguous, so it stays a plain id.
alter table public.attendees drop constraint attendees_paid_marked_by_fkey;
