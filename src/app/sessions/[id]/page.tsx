import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Countdown } from "@/components/countdown";
import { Page, Section, cls } from "@/components/ui";
import { fmt } from "@/i18n/messages";
import { getLocale, getMessages } from "@/i18n/server";
import { getCurrentUser } from "@/lib/auth";
import { googleCalendarUrl } from "@/lib/calendar";
import { sessionEvent } from "@/lib/session-event";
import { displayNames } from "@/lib/display-names";
import { seatGrid } from "@/lib/seat-grid";
import { autoOpenWindow, checkInOpen } from "@/lib/timeline";
import { createClient } from "@/lib/supabase/server";
import { loadDebts, loadPayDetails } from "@/lib/payments";
import { SessionPayments } from "../../payments/debt-views";
import { NOS_FILMS_URL } from "../nos-url";
import { CheckInButton, SwapRequestItem } from "../session-people";
import { type SeatCell, SeatPicker } from "../ticket-tools";
import { SessionTime } from "@/components/session-time";

export default async function SessionPage({ params, searchParams }: PageProps<"/sessions/[id]">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [m, locale, user] = await Promise.all([getMessages(), getLocale(), getCurrentUser()]);
  const supabase = await createClient();
  const { data: s } = await supabase
    .from("sessions")
    .select("id, film_title, film_format, cinema, room, starts_at, ends_at, nos_url, files_deleted_at, poster_url")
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

  const [host, groupRows, ticketRows, attendeeRows, mine, accessible, swapRows, adminGroups] = await Promise.all([
    user ? supabase.rpc("is_host", { p_session_id: id }) : { data: false },
    supabase.from("session_groups").select("group_id").eq("session_id", id),
    // Each of these is empty when the session's visibility hides it from me.
    supabase.from("tickets").select("id, seat_row, seat_number, attendee_id").eq("session_id", id),
    supabase.from("attendees").select("id, raw_name, position, profile_id, checked_in_at").eq("session_id", id).order("position"),
    user?.profile ? supabase.rpc("my_seats", { p_session_ids: [id] }) : { data: [] },
    user?.profile ? supabase.rpc("accessible_tickets", { p_session_id: id }) : { data: [] },
    // Pending swaps I'm part of or may approve (RLS).
    user?.profile
      ? supabase.from("swap_requests").select("id, from_ticket, to_ticket, from_attendee, to_attendee, policy").eq("session_id", id).eq("status", "pending").order("created_at")
      : { data: [] },
    user?.profile ? supabase.rpc("my_admin_groups") : { data: [] },
  ]);
  const me = user?.profile?.id ?? null;
  const debts = me ? await loadDebts(supabase, [id]) : [];
  const payDetails = await loadPayDetails(supabase, debts.filter((d) => d.debtorProfileId === me && !d.paid).map((d) => d.creditorId));
  const tickets = ticketRows.data ?? [];
  const attendees = attendeeRows.data ?? [];
  const mySeats = mine.data ?? [];
  const names = await displayNames(supabase, attendees);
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

  // Swaps: hosts and admins of the session's groups approve.
  const linkedIds = new Set((groupRows.data ?? []).map((g) => g.group_id));
  const approver = !!host.data || (adminGroups.data ?? []).some((g) => linkedIds.has(g.id));
  const seatLabel = (ticketId: string) => {
    const c = cells.get(ticketId);
    return c ? `${c.row}${c.seat}` : "?";
  };
  const nameOf = (attendeeId: string) => names.get(attendeeId) ?? "?";
  const myAttendeeId = myAttendee?.id;
  const swaps = (swapRows.data ?? []).map((q) => {
    const fromMe = q.from_attendee === myAttendeeId, toMe = q.to_attendee === myAttendeeId;
    const target = nameOf(q.to_attendee);
    const who = q.policy === "admin" ? m.session.anAdmin : q.policy === "both" ? target : fmt(m.session.orAnAdmin, { name: target });
    const text = fromMe
      ? fmt(m.session.swapOutgoing, { mine: seatLabel(q.from_ticket), theirs: seatLabel(q.to_ticket), name: target })
      : toMe
        ? fmt(m.session.swapIncoming, { name: nameOf(q.from_attendee), theirs: seatLabel(q.from_ticket), mine: seatLabel(q.to_ticket) })
        : fmt(m.session.swapOthers, { a: nameOf(q.from_attendee), seatA: seatLabel(q.from_ticket), b: target, seatB: seatLabel(q.to_ticket) });
    const mayApprove = approver && !fromMe && !toMe && q.policy !== "both";
    return {
      id: q.id,
      text,
      // When it's my call, no "waiting for" note.
      waiting: toMe && q.policy !== "admin" ? "" : fmt(m.session.waitingFor, { who }),
      can: {
        cancel: fromMe,
        accept: toMe && q.policy !== "admin",
        refuse: toMe,
        approve: mayApprove,
        reject: mayApprove,
      },
    };
  });
  const startMs = Date.parse(s.starts_at), endMs = s.ends_at ? Date.parse(s.ends_at) : null;
  const h = await headers();
  const pageUrl = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}/sessions/${id}`;
  const googleUrl = googleCalendarUrl(sessionEvent(s, tickets, pageUrl, locale));
  const showCheckIn = !!myAttendee && checkInOpen(startMs, endMs, nowMs());
  // Arrived here from the home page right before the session: show my ticket at once.
  const autoOpen = query.ticket === "1" && autoOpenWindow(startMs, endMs, nowMs());
  const arrivedCount = attendees.filter((a) => a.checked_in_at).length;
  // Back goes where I came from: history, a group page, or home.
  const from = typeof query.from === "string" ? query.from : "";
  const fromGroup = from.match(/^group-([0-9a-f-]{36})$/i)?.[1];
  // Passed on to the manage page, so coming back from it still knows where I came from.
  const fromQuery = from === "history" || from === "sessions" || fromGroup ? `?from=${from}` : "";
  const back =
    from === "history" ? { href: "/history", label: m.history.title }
    : from === "sessions" ? { href: "/sessions", label: m.nav.sessions }
    : fromGroup ? { href: `/groups/${fromGroup}`, label: m.nav.group }
    : { href: "/", label: m.nav.home };

  return (
    <Page title={s.film_title} back={<Link href={back.href} className="text-sm text-muted hover:underline">← {back.label}</Link>}>
      <div className={`${cls.card} space-y-1`}>
        {s.poster_url && (
          // eslint-disable-next-line @next/next/no-img-element -- TMDB image, already sized
          <img src={s.poster_url} alt="" className="float-right ml-3 w-20 rounded-md sm:w-24" />
        )}
        {s.film_format && <p className={cls.muted}>{s.film_format}</p>}
        <p>{s.cinema}{s.room ? ` · ${s.room}` : ""}</p>
        <SessionTime startsAt={s.starts_at} endsAt={s.ends_at} locale={locale} className="font-medium" />
        <Countdown startsAt={s.starts_at} endsAt={s.ends_at} className="block text-lg" />
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <a href={s.nos_url ?? NOS_FILMS_URL} target="_blank" rel="noreferrer" className="text-sm underline">
            {m.session.buyMore} ↗
          </a>
          <a href={`/sessions/${id}/calendar`} className="text-sm underline" download>{m.calendar.add}</a>
          <a href={googleUrl} target="_blank" rel="noreferrer" className="text-sm underline">{m.calendar.google} ↗</a>
          {host.data && (
            <Link href={`/sessions/${id}/manage${fromQuery}`} className={`${cls.ghost} border border-border`}>{m.session.manage}</Link>
          )}
        </div>
        <div className="clear-both" />
        {showCheckIn && (
          <div className="pt-2">
            <CheckInButton sessionId={id} arrived={!!myAttendee?.checked_in_at} />
          </div>
        )}
      </div>

      {swaps.length > 0 && (
        <Section title={m.session.swapTitle}>
          <ul className="divide-y divide-border rounded-md border border-amber-400">
            {swaps.map((q) => (
              <SwapRequestItem key={q.id} sessionId={id} requestId={q.id} text={q.text} waiting={q.waiting} can={q.can} />
            ))}
          </ul>
        </Section>
      )}

      {s.files_deleted_at && <p className={cls.muted}>{m.history.filesDeleted}</p>}
      {cells.size > 0 && (
        <Section title={`${m.session.seatsTitle} (${cells.size})`}>
          <SeatPicker
            sessionId={id}
            film={s.film_title}
            columns={grid.columns}
            rows={grid.rows.map((r) => ({ row: r.row, cells: r.cells.map((c) => (c ? cells.get(c.id)! : null)) }))}
            canSwap={mySeats.length > 0}
            autoOpen={autoOpen}
          />
        </Section>
      )}
      {user?.profile && mySeats.length === 0 && (
        <p className={cls.muted}>{myAttendee ? m.session.noSeatYet : m.session.notOnList}</p>
      )}

      {attendees.length > 0 && (
        <Section
          title={fmt(m.session.listCount, { n: attendees.length })}
          actions={arrivedCount > 0 ? <span className="text-sm text-muted">{fmt(m.session.arrivedCount, { n: arrivedCount, total: attendees.length })}</span> : undefined}
        >
          <ol className="divide-y divide-border rounded-md border border-border text-sm">
            {attendees.map((a, i) => (
              <li key={a.id} className={`flex items-center justify-between gap-3 px-3 py-1.5 ${a.id === myAttendee?.id ? "font-semibold" : ""}`}>
                <span><span className="mr-2 text-muted">{i + 1}.</span>{names.get(a.id)}</span>
                <span className="flex items-center gap-2">
                  <span className="text-muted">{seatOf.get(a.id) ?? ""}</span>
                  {host.data ? (
                    <CheckInButton sessionId={id} attendeeId={a.id} arrived={!!a.checked_in_at} />
                  ) : (
                    a.checked_in_at && <span className="text-green-700 dark:text-green-400" title={m.session.arrived}>✓</span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </Section>
      )}

      <SessionPayments debts={debts} me={me} host={!!host.data} film={s.film_title} details={payDetails} locale={locale} m={m} />
    </Page>
  );
}

/** Request time (this page is dynamic). */
function nowMs() {
  return Date.now();
}
