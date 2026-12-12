import Link from "next/link";
import { Countdown } from "@/components/countdown";
import { SessionTime } from "@/components/session-time";
import { fmt, type Locale, type Messages } from "@/i18n/messages";
import { sessionTimeParts } from "@/lib/format";
import type { SessionRow } from "@/lib/session-rows";
import { TIME_ZONE } from "@/lib/tickets/time";
import type { BrowserOrder, BrowserView } from "@/lib/browser-prefs";
import { BrowserControls } from "./browser-controls";
import { FitLine } from "./fit-line";

const yearOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric" }).format(new Date(iso));

/**
 * A list of sessions in year sections ("2025"), newest or oldest first, as a list or a grid
 * of posters. Used by the Sessions page and the history. `from` goes on the links so the
 * session page's back link returns here.
 */
export function SessionBrowser({
  rows,
  view,
  order,
  from,
  locale,
  m,
  empty,
}: {
  rows: SessionRow[];
  view: BrowserView;
  order: BrowserOrder;
  from: string;
  locale: Locale;
  m: Messages;
  empty: string;
}) {
  const sorted = [...rows].sort((a, b) => (order === "asc" ? 1 : -1) * a.starts_at.localeCompare(b.starts_at));
  const years: { year: string; rows: SessionRow[] }[] = [];
  for (const r of sorted) {
    const y = yearOf(r.starts_at);
    if (years.at(-1)?.year !== y) years.push({ year: y, rows: [] });
    years.at(-1)!.rows.push(r);
  }
  const tickets = (n: number) => (n === 1 ? m.home.ticketsOne : fmt(m.home.ticketsMany, { n }));
  const href = (id: string) => `/sessions/${id}?from=${from}`;

  return (
    <div className="space-y-6">
      {rows.length === 0 && <p className="text-sm text-muted">{empty}</p>}
      {years.map(({ year, rows }, i) => (
        <section key={year} className="space-y-2">
          {/* The controls sit on the first year's line. */}
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{year}</h2>
            {i === 0 && <BrowserControls view={view} order={order} />}
          </div>
          {view === "grid" ? (
            <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
              {rows.map((s) => {
                const t = sessionTimeParts(new Date(s.starts_at), s.ends_at ? new Date(s.ends_at) : null, locale);
                return (
                  <li key={s.id}>
                    <Link href={href(s.id)} className="block space-y-1">
                      <div className={`flex aspect-[2/3] items-center justify-center overflow-hidden rounded-md bg-card ${s.mine ? "ring-2 ring-accent" : "border border-border"}`}>
                        {s.poster_url ? (
                          // eslint-disable-next-line @next/next/no-img-element -- TMDB image, already sized
                          <img src={s.poster_url} alt="" className="h-full w-full object-cover" loading="lazy" />
                        ) : (
                          <span className="p-2 text-center text-xs text-muted">{s.film_title}</span>
                        )}
                      </div>
                      <p className={`line-clamp-2 text-sm leading-tight ${s.mine ? "font-semibold" : ""}`}>{s.film_title}</p>
                      <p className="text-xs text-muted">{t.fromDay} · {t.startTime}</p>
                      <FitLine main={s.groups.join(", ")} full={s.tickets ? tickets(s.tickets) : ""} short={String(s.tickets)} className="text-xs text-muted" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border">
              {rows.map((s) => (
                <li key={s.id}>
                  <Link href={href(s.id)} className="flex gap-3 px-3 py-2 hover:bg-card">
                    {s.poster_url && (
                      // eslint-disable-next-line @next/next/no-img-element -- TMDB image, already sized
                      <img src={s.poster_url} alt="" className="w-10 shrink-0 self-start rounded" loading="lazy" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className={s.mine ? "font-semibold" : ""}>{s.film_title}</span>
                      {s.seats.length > 0 && <span className="ml-2 text-sm text-muted">{s.seats.join(", ")}</span>}
                      <SessionTime startsAt={s.starts_at} endsAt={s.ends_at} locale={locale} className="text-sm text-muted" />
                      <span className="block text-sm text-muted">
                        {s.cinema}{s.room ? ` · ${s.room}` : ""}
                        {s.tickets > 0 && ` · ${tickets(s.tickets)}`}
                      </span>
                      {!s.past && <Countdown startsAt={s.starts_at} endsAt={s.ends_at} className="text-sm" />}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
