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
import { type SeatCell, SeatPicker } from "../ticket-tools";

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

  const [host, groupRows, ticketRows, attendeeRows, mine, accessible] = await Promise.all([
    user ? supabase.rpc("is_host", { p_session_id: id }) : { data: false },
    supabase.from("session_groups").select("group_id").eq("session_id", id),
    // Each of these is empty when the session's visibility hides it from me.
    supabase.from("tickets").select("id, seat_row, seat_number, attendee_id").eq("session_id", id),
    supabase.from("attendees").select("id, raw_name, position, profile_id").eq("session_id", id).order("position"),
    user?.profile ? supabase.rpc("my_seats", { p_session_ids: [id] }) : { data: [] },
    user?.profile ? supabase.rpc("accessible_tickets", { p_session_id: id }) : { data: [] },
  ]);
  const tickets = ticketRows.data ?? [];
  const attendees = attendeeRows.data ?? [];
  const mySeats = mine.data ?? [];
  const names = await displayNames(supabase, attendees, (groupRows.data ?? []).map((g) => g.group_id));
  const myAttendee = attendees.find((a) => a.profile_id && a.profile_id === user?.profile?.id);
  const seatOf = new Map(tickets.flatMap((t) => (t.attendee_id ? [[t.attendee_id, `${t.seat_row}${t.seat_number}`] as const] : [])));

  // One grid: every seat I may see, plus any I may open or sit in (even if seats are hidden).
  const open = new Map((accessible.data ?? []).map((t) => [t.ticket_id, t]));
  const myIds = new Set(mySeats.map((t) => t.ticket_id));
  const cells = new Map<string, SeatCell>();
  const add = (t: { id: string; seat_row: string; seat_number: number; attendee_id: string | null }) => {
    if (cells.has(t.id)) return;
    const o = open.get(t.id);
    cells.set(t.id, {
      id: t.id,
      row: t.seat_row,
      seat: t.seat_number,
      name: t.attendee_id ? names.get(t.attendee_id) ?? null : null,
      taken: !!t.attendee_id,
      mine: myIds.has(t.id),
      openable: !!o,
      hasPng: !!o?.png_path,
      hasPdf: !!o?.pdf_path,
    });
  };
  tickets.forEach(add);
  (accessible.data ?? []).forEach((t) => add({ id: t.ticket_id, seat_row: t.seat_row, seat_number: t.seat_number, attendee_id: t.attendee_id }));
  mySeats.forEach((t) => add({ id: t.ticket_id, seat_row: t.seat_row, seat_number: t.seat_number, attendee_id: myAttendee?.id ?? "me" }));
  const grid = seatGrid([...cells.values()].map((c) => ({ ...c, seat_row: c.row, seat_number: c.seat })));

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

      {cells.size > 0 && (
        <Section title={`${m.session.seatsTitle} (${cells.size})`}>
          <SeatPicker
            sessionId={id}
            film={s.film_title}
            columns={grid.columns}
            rows={grid.rows.map((r) => ({ row: r.row, cells: r.cells.map((c) => (c ? cells.get(c.id)! : null)) }))}
          />
        </Section>
      )}
      {user?.profile && mySeats.length === 0 && (
        <p className={cls.muted}>{myAttendee ? m.session.noSeatYet : m.session.notOnList}</p>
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
