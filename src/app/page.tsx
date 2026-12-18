import Link from "next/link";
import { Countdown } from "@/components/countdown";
import { cls } from "@/components/ui";
import { getLocale, getMessages } from "@/i18n/server";
import { fmt } from "@/i18n/messages";
import { getCurrentUser } from "@/lib/auth";
import { NoProfile } from "@/components/no-profile";
import { InstallHint, NotifyHint } from "@/components/pwa";
import { RefreshOnReturn } from "@/components/refresh-on-return";
import { autoOpenWindow, hiddenFrom } from "@/lib/timeline";
import { createClient } from "@/lib/supabase/server";
import { SessionTime } from "@/components/session-time";
import { HomePager } from "./home-pager";

export default async function Home() {
  const [m, user] = await Promise.all([getMessages(), getCurrentUser()]);

  if (!user) {
    return (
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-4 py-16 text-center">
        <p className="text-5xl">🎟️</p>
        <h1 className="text-3xl font-bold">{m.home.guestTitle}</h1>
        <p className="text-muted">{m.home.guestText}</p>
        <Link href="/login" className="rounded-md bg-accent px-5 py-2 font-medium text-accent-foreground">
          {m.nav.login}
        </Link>
      </main>
    );
  }

  if (!user.profile) {
    return (
      <main className="mx-auto w-full max-w-xl space-y-3 px-4 py-10">
        <NoProfile user={user} />
      </main>
    );
  }

  const supabase = await createClient();
  // Sessions stay until 08:00 the morning after they end; 30 h back covers any of those.
  const since = hoursAgo(30);
  const [locale, { data: sessions }, { data: canCreate }, { data: mineIds }] = await Promise.all([
    getLocale(),
    supabase
      .from("sessions")
      .select("id, film_title, film_format, cinema, room, starts_at, ends_at, poster_url")
      .gte("starts_at", since)
      .order("starts_at")
      .limit(50),
    supabase.rpc("my_session_groups"),
    supabase.rpc("my_sessions"),
  ]);
  const now = nowMs();
  const list = (sessions ?? []).filter((s) => now < hiddenFrom(Date.parse(s.starts_at), s.ends_at ? Date.parse(s.ends_at) : null));
  const ids = list.map((s) => s.id);
  const [hosting, { data: seats }, { data: links }, { data: visible }] = await Promise.all([
    Promise.all(list.map(async (s) => (await supabase.rpc("is_host", { p_session_id: s.id })).data === true)),
    supabase.rpc("my_seats", { p_session_ids: ids }),
    // Which groups each session comes from (only groups I can see).
    ids.length ? supabase.from("session_groups").select("session_id, group:groups(name)").in("session_id", ids) : { data: [] },
    // Tickets I can see in each session (what the session's settings let me see).
    ids.length ? supabase.from("tickets").select("session_id").in("session_id", ids) : { data: [] },
  ]);
  const ticketCount = (id: string) => (visible ?? []).filter((t) => t.session_id === id).length;
  const groupsOf = (id: string) =>
    (links ?? []).filter((l) => l.session_id === id).flatMap((l) => (l.group ? [l.group.name] : [])).sort((a, b) => a.localeCompare(b));
  const onList = new Set(mineIds ?? []);
  const seatsOf = (id: string) => (seats ?? []).filter((t) => t.session_id === id).map((t) => `${t.seat_row}${t.seat_number}`);
  const cards = list.map((s, i) => ({ ...s, host: hosting[i], seats: seatsOf(s.id), groups: groupsOf(s.id) }));
  // My next session, my later ones (I'm on their lists), then the rest I can see.
  const mine = cards.filter((c) => onList.has(c.id));
  const next = mine[0] ?? null;
  const upcoming = mine.slice(1);
  const others = cards.filter((c) => !onList.has(c.id));
  // About to start (or running) and I have a seat: a second page with just my ticket.
  const jump = mine.find((c) => c.seats.length && autoOpenWindow(Date.parse(c.starts_at), c.ends_at ? Date.parse(c.ends_at) : null, now));
  const jumpSeats = jump ? (seats ?? []).filter((t) => t.session_id === jump.id && t.png_path) : [];
  const ticket = jump && jumpSeats.length
    ? { sessionId: jump.id, film: jump.film_title, seats: jumpSeats.map((t) => ({ id: t.ticket_id, label: `${t.seat_row}${t.seat_number}` })) }
    : null;

  const card = (c: (typeof cards)[number]) => (
    <li key={c.id} className="relative rounded-lg border border-border bg-card p-4 transition hover:border-accent has-[>a:active]:scale-[0.98] has-[>a:active]:border-accent">
      {/* The whole card opens the session; "Gerir" sits above the link. */}
      <Link href={`/sessions/${c.id}`} className="absolute inset-0 rounded-lg" aria-label={c.film_title} />
      <div className="flex items-start justify-between gap-3">
        {c.poster_url && (
          // eslint-disable-next-line @next/next/no-img-element -- TMDB image, already sized
          <img src={c.poster_url} alt="" className="w-14 shrink-0 rounded" loading="lazy" />
        )}
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="font-semibold">{c.film_title}</p>
          {c.film_format && <p className="text-xs text-muted">{c.film_format}</p>}
          <p className={cls.muted}>{c.cinema}{c.room ? ` · ${c.room}` : ""}</p>
          <SessionTime startsAt={c.starts_at} endsAt={c.ends_at} locale={locale} className="text-sm" />
          {ticketCount(c.id) > 0 && (
            <p className="text-xs text-muted">{ticketCount(c.id) === 1 ? m.home.ticketsOne : fmt(m.home.ticketsMany, { n: ticketCount(c.id) })}</p>
          )}
        </div>
        {(c.groups.length > 0 || c.seats.length > 0) && (
          <div className="shrink-0 space-y-2 text-right">
            {c.groups.length > 0 && (
              <div>
                <p className="text-xs text-muted">{c.groups.length > 1 ? m.home.groups : m.home.group}</p>
                <p className="font-semibold">{c.groups.join(", ")}</p>
              </div>
            )}
            {c.seats.length > 0 && (
              <div>
                <p className="text-xs text-muted">{c.seats.length > 1 ? m.session.yourSeats : m.session.yourSeat}</p>
                <p className="text-xl font-bold">{c.seats.join(" · ")}</p>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="mt-2 flex items-center justify-between gap-3">
        <Countdown startsAt={c.starts_at} endsAt={c.ends_at} className="text-sm" />
        {c.host && (
          <Link href={`/sessions/${c.id}/manage`} className={`${cls.ghost} relative z-10 border border-border bg-background`}>
            {m.session.manage}
          </Link>
        )}
      </div>
    </li>
  );

  return (
    <HomePager ticket={ticket}>
      <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold">{fmt(m.home.welcome, { name: user.profile.firstName })}</h1>
          {((canCreate ?? []).length > 0 || user.isSiteAdmin) && (
            <Link href="/sessions/new" className={cls.button}>{m.session.newButton}</Link>
          )}
        </div>
        <RefreshOnReturn />
        <InstallHint />
        <NotifyHint />
        {cards.length === 0 && <p className="text-muted">{m.home.sessionsSoon}</p>}
        {next && (
          <section className="space-y-2">
            <h2 className="font-semibold">{m.home.nextSession}</h2>
            <ul className="space-y-3">{card(next)}</ul>
          </section>
        )}
        {upcoming.length > 0 && (
          <section className="space-y-2">
            <h2 className="font-semibold">{m.home.upcoming}</h2>
            <ul className="space-y-3">{upcoming.map(card)}</ul>
          </section>
        )}
        {others.length > 0 && (
          <section className="space-y-2">
            <h2 className="font-semibold">{m.home.others}</h2>
            <ul className="space-y-3">{others.map(card)}</ul>
          </section>
        )}
        <p className="text-sm">
          <Link href="/history" className="text-muted hover:underline">{m.history.link} →</Link>
        </p>
      </main>
    </HomePager>
  );
}

function nowMs() {
  return Date.now();
}

/** ISO time some hours ago (request time; pages here are dynamic). */
function hoursAgo(hours: number) {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}
