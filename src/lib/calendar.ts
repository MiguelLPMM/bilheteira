import { DEFAULT_LENGTH } from "./timeline";

export type CalendarEvent = {
  uid: string;
  title: string;
  start: Date;
  end: Date | null;
  location: string;
  description: string;
  url: string;
};

/** 20261218T213000Z */
const utc = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** Text escaped for an iCalendar value. */
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Lines longer than 75 octets are folded (continuation lines start with a space). */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let current = "";
  for (const ch of line) {
    if (new TextEncoder().encode(current + ch).length > (out.length ? 74 : 75)) {
      out.push(current);
      current = "";
    }
    current += ch;
  }
  out.push(current);
  return out.join("\r\n ");
}

function vevent(e: CalendarEvent, now: Date): string[] {
  const end = e.end ?? new Date(e.start.getTime() + DEFAULT_LENGTH);
  return [
    "BEGIN:VEVENT",
    `UID:${e.uid}`,
    `DTSTAMP:${utc(now)}`,
    `DTSTART:${utc(e.start)}`,
    `DTEND:${utc(end)}`,
    `SUMMARY:${esc(e.title)}`,
    `LOCATION:${esc(e.location)}`,
    `DESCRIPTION:${esc(e.description)}`,
    `URL:${e.url}`,
    "END:VEVENT",
  ];
}

/**
 * Events as an .ics file (opens in Apple/Google/Outlook calendars). With a `name` it is a
 * calendar to subscribe to: apps show it under that name and refresh it now and then.
 */
export function buildIcs(events: CalendarEvent | CalendarEvent[], opts: { name?: string; now?: Date } = {}): string {
  const now = opts.now ?? new Date();
  const list = Array.isArray(events) ? events : [events];
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Bilheteira//PT",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    ...(opts.name
      ? [`NAME:${esc(opts.name)}`, `X-WR-CALNAME:${esc(opts.name)}`, "X-WR-TIMEZONE:Europe/Lisbon", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"]
      : []),
    ...list.flatMap((e) => vevent(e, now)),
    "END:VCALENDAR",
  ]
    .map(fold)
    .join("\r\n") + "\r\n";
}

/** The same event as a Google Calendar "add event" link. */
export function googleCalendarUrl(e: CalendarEvent): string {
  const end = e.end ?? new Date(e.start.getTime() + DEFAULT_LENGTH);
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: e.title,
    dates: `${utc(e.start)}/${utc(end)}`,
    location: e.location,
    details: `${e.description}\n${e.url}`,
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}
