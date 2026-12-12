-- Hosts can update sessions straight through the API, skipping the app's TMDB check, and a
-- poster spreads to other groups' sessions of the same title. Only TMDB images are allowed.
alter table public.sessions add constraint sessions_poster_url_tmdb
  check (poster_url is null or poster_url ~ '^https://image\.tmdb\.org/t/p/w[0-9]+/[A-Za-z0-9_-]+\.(jpg|png|webp)$');
