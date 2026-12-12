import Link from "next/link";
import { redirect } from "next/navigation";
import { NoProfile } from "@/components/no-profile";
import { Page, cls } from "@/components/ui";
import { getLocale, getMessages } from "@/i18n/server";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { hiddenFrom } from "@/lib/timeline";
import { SessionTime } from "@/components/session-time";

/** Sessions that have left the home page (08:00 the morning after), newest first. */
export default async function HistoryPage() {
  const [m, locale, user] = await Promise.all([getMessages(), getLocale(), getCurrentUser()]);
  if (!user) redirect("/login?next=/history");
  if (!user.profile) {
    return (
      <main className="mx-auto w-full max-w-xl space-y-3 px-4 py-10">
        <NoProfile user={user} />
      </main>
    );
  }

  const supabase = await createClient();
  const now = nowMs();
  const [{ data: sessions }, { data: mineIds }] = await Promise.all([
    supabase
      .from("sessions")
      .select("id, film_title, cinema, room, starts_at, ends_at, poster_url")
      .lt("starts_at", new Date(now).toISOString())
      .order("starts_at", { ascending: false })
      .limit(100),
    supabase.rpc("my_sessions"),
  ]);
  const past = (sessions ?? []).filter((s) => now >= hiddenFrom(Date.parse(s.starts_at), s.ends_at ? Date.parse(s.ends_at) : null));
  const { data: seats } = past.length
    ? await supabase.rpc("my_seats", { p_session_ids: past.map((s) => s.id) })
    : { data: [] };
  const mine = new Set(mineIds ?? []);
  const seatsOf = (id: string) => (seats ?? []).filter((t) => t.session_id === id).map((t) => `${t.seat_row}${t.seat_number}`);

  return (
    <Page title={m.history.title} back={<Link href="/" className="text-sm text-muted hover:underline">← {m.nav.home}</Link>}>
      {past.length === 0 && <p className={cls.muted}>{m.history.empty}</p>}
      <ul className="divide-y divide-border rounded-md border border-border">
        {past.map((s) => (
          <li key={s.id}>
            <Link href={`/sessions/${s.id}?from=history`} className="flex gap-3 px-3 py-2 hover:bg-card">
              {s.poster_url && (
                // eslint-disable-next-line @next/next/no-img-element -- TMDB image, already sized
                <img src={s.poster_url} alt="" className="w-10 shrink-0 self-start rounded" loading="lazy" />
              )}
              <span className="min-w-0 flex-1">
                <span className={mine.has(s.id) ? "font-semibold" : ""}>{s.film_title}</span>
                {seatsOf(s.id).length > 0 && <span className="ml-2 text-sm text-muted">{seatsOf(s.id).join(", ")}</span>}
                <SessionTime startsAt={s.starts_at} endsAt={s.ends_at} locale={locale} className="text-sm text-muted" />
                <span className="block text-sm text-muted">{s.cinema}{s.room ? ` · ${s.room}` : ""}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Page>
  );
}

function nowMs() {
  return Date.now();
}
