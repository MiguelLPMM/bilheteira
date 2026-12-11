import Link from "next/link";
import { redirect } from "next/navigation";
import { Countdown } from "@/components/countdown";
import { Page, Section, cls } from "@/components/ui";
import { fmt } from "@/i18n/messages";
import { getLocale, getMessages } from "@/i18n/server";
import { getCurrentUser } from "@/lib/auth";
import { displayNames } from "@/lib/display-names";
import { formatSessionTime } from "@/lib/format";
import { seatGrid } from "@/lib/seat-grid";
import { createClient } from "@/lib/supabase/server";
import { NOS_FILMS_URL } from "../nos-url";

export default async function SessionPage({ params }: PageProps<"/sessions/[id]">) {
  const { id } = await params;
  const [m, locale, user] = await Promise.all([getMessages(), getLocale(), getCurrentUser()]);
  const supabase = await createClient();
  const { data: s } = await supabase
    .from("sessions")
    .select("id, film_title, film_format, cinema, room, starts_at, ends_at, nos_url")
    .eq("id", id)
    .maybeSingle();

  if (!s) {
    // Not visible to me (or doesn't exist): log in first, then say so without telling which.
    if (!user) redirect(`/login?next=/sessions/${id}`);
    return (
      <Page title={m.session.notOnSessionTitle} back={<Link href="/" className="text-sm text-muted hover:underline">← {m.nav.home}</Link>}>
        <p className={cls.muted}>{m.session.notOnSessionText}</p>
      </Page>
    );
  }

  const [host, groupRows, ticketRows, attendeeRows, mine] = await Promise.all([
    user ? supabase.rpc("is_host", { p_session_id: id }) : { data: false },
    supabase.from("session_groups").select("group_id").eq("session_id", id),
    // Each of these is empty when the session's visibility hides it from me.
    supabase.from("tickets").select("id, seat_row, seat_number, ticket_type, attendee_id").eq("session_id", id),
    supabase.from("attendees").select("id, raw_name, position, profile_id").eq("session_id", id).order("position"),
    user?.profile ? supabase.rpc("my_seats", { p_session_ids: [id] }) : { data: [] },
  ]);
  const tickets = ticketRows.data ?? [];
  const attendees = attendeeRows.data ?? [];
  const mySeats = mine.data ?? [];
  const names = await displayNames(supabase, attendees, (groupRows.data ?? []).map((g) => g.group_id));
  const myTicketIds = new Set(mySeats.map((t) => t.ticket_id));
  const myAttendee = attendees.find((a) => a.profile_id && a.profile_id === user?.profile?.id);
  const grid = seatGrid(tickets);
  const seatOf = new Map(tickets.flatMap((t) => (t.attendee_id ? [[t.attendee_id, `${t.seat_row}${t.seat_number}`] as const] : [])));

  // My ticket images (signed for a few minutes; storage rules check access again).
  const images = await Promise.all(
    mySeats.map(async (t) =>
      t.png_path ? (await supabase.storage.from("tickets").createSignedUrl(t.png_path, 600)).data?.signedUrl ?? null : null,
    ),
  );

  return (
    <Page title={s.film_title} back={<Link href="/" className="text-sm text-muted hover:underline">← {m.nav.home}</Link>}>
      <div className={`${cls.card} space-y-1`}>
        {s.film_format && <p className={cls.muted}>{s.film_format}</p>}
        <p>{s.cinema}{s.room ? ` · ${s.room}` : ""}</p>
        <p className="font-medium">{formatSessionTime(new Date(s.starts_at), s.ends_at ? new Date(s.ends_at) : null, locale)}</p>
        <Countdown startsAt={s.starts_at} endsAt={s.ends_at} className="block text-lg" />
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <a href={s.nos_url ?? NOS_FILMS_URL} target="_blank" rel="noreferrer" className="text-sm underline">
            {m.session.buyMore} ↗
          </a>
          {host.data && (
            <Link href={`/sessions/${id}/manage`} className={`${cls.ghost} border border-border`}>{m.session.manage}</Link>
          )}
        </div>
      </div>

      {user?.profile && (
        <Section title={mySeats.length > 1 ? m.session.yourSeats : m.session.yourSeat}>
          {mySeats.length === 0 ? (
            <p className={cls.muted}>{myAttendee ? m.session.noSeatYet : m.session.notOnList}</p>
          ) : (
            <ul className="space-y-2">
              {mySeats.map((t, i) => (
                <li key={t.ticket_id} className={`${cls.card} space-y-2`}>
                  <p>
                    <span className="text-2xl font-bold">{t.seat_row}{t.seat_number}</span>
                    {t.ticket_type && <span className="ml-2 text-sm text-muted">{t.ticket_type}</span>}
                  </p>
                  {images[i] ? (
                    <details>
                      <summary className="cursor-pointer text-sm underline">{m.session.showTicket}</summary>
                      {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URL */}
                      <img src={images[i]!} alt={`${m.session.yourTicket} ${t.seat_row}${t.seat_number}`} className="mt-2 w-full max-w-sm rounded border border-border bg-white" />
                    </details>
                  ) : (
                    <p className={cls.muted}>{m.session.ticketNotReady}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {tickets.length > 0 && (
        <Section title={`${m.session.seatsTitle} (${tickets.length})`}>
          <div className="overflow-x-auto pb-1">
            <div
              className="inline-grid gap-1"
              style={{ gridTemplateColumns: ["1.5rem", ...grid.columns.map((c) => (c.kind === "gap" ? "0.75rem" : "5rem"))].join(" ") }}
            >
              {grid.rows.map(({ row, cells }) => [
                <span key={row} className="self-center pr-1 text-right text-xs text-muted">{row}</span>,
                ...cells.map((t, i) => {
                  const col = grid.columns[i];
                  if (!t) {
                    return col.kind === "gap"
                      ? <span key={`${row}-g${i}`} className="self-center text-center text-muted" aria-hidden>·</span>
                      : <span key={`${row}-e${i}`} aria-hidden />;
                  }
                  const isMine = myTicketIds.has(t.id);
                  const name = t.attendee_id ? names.get(t.attendee_id) : null;
                  return (
                    <div
                      key={t.id}
                      className={`flex min-w-0 flex-col rounded-md border px-1.5 py-1 text-xs ${
                        isMine ? "border-accent bg-accent text-accent-foreground" : t.attendee_id ? "border-border bg-card" : "border-dashed border-border text-muted"
                      }`}
                    >
                      <span className="font-semibold">{t.seat_row}{t.seat_number}</span>
                      <span className="truncate" title={name ?? undefined}>
                        {name ?? (t.attendee_id ? m.session.taken : m.session.free)}
                        {isMine && name && ` (${m.session.you})`}
                      </span>
                    </div>
                  );
                }),
              ])}
            </div>
          </div>
        </Section>
      )}

      {attendees.length > 0 && (
        <Section title={fmt(m.session.listCount, { n: attendees.length })}>
          <ol className="divide-y divide-border rounded-md border border-border text-sm">
            {attendees.map((a, i) => (
              <li key={a.id} className={`flex items-center justify-between gap-3 px-3 py-1.5 ${a.id === myAttendee?.id ? "font-semibold" : ""}`}>
                <span><span className="mr-2 text-muted">{i + 1}.</span>{names.get(a.id)}</span>
                <span className="text-muted">{seatOf.get(a.id) ?? ""}</span>
              </li>
            ))}
          </ol>
        </Section>
      )}
    </Page>
  );
}
