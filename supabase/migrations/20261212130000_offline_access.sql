-- Saving a ticket on the device for offline use is logged like any other access.
alter type public.access_action add value if not exists 'offline';
