import { type Locale, messages } from "@/i18n/messages";
import type { CalendarEvent } from "./calendar";
import { selectionLabel } from "./tickets/group";

type Seat = { seat_row: string; seat_number: number };

/**
 * A session as a calendar event. The location is just the cinema (what you'd pick in Google
 * Maps: it finds the place from the name); the room and the group's seats go in the notes,
 * as ranges ("H10-16, J15-16"). Who sits where is left out: that's only for sharing tickets.
 */
export function sessionEvent(
  s: { id: string; film_title: string; cinema: string; room: string | null; starts_at: string; ends_at: string | null },
  seats: Seat[],
  url: string,
  locale: Locale = "pt",
): CalendarEvent {
  const t = messages[locale].calendar;
  const label = (list: Seat[]) => selectionLabel(list.map((x) => ({ row: x.seat_row, seat: x.seat_number })));
  const lines = [
    s.room,
    seats.length ? `${seats.length > 1 ? t.seats : t.seat}: ${label(seats)}` : null,
  ].filter(Boolean);
  return {
    uid: `${s.id}@bilheteira`,
    title: s.film_title,
    start: new Date(s.starts_at),
    end: s.ends_at ? new Date(s.ends_at) : null,
    location: s.cinema,
    description: lines.join("\n"),
    url,
  };
}
