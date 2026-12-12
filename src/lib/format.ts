/** Display formats shared by server and client. Times are always shown in Lisbon time. */

import { TIME_ZONE } from "./tickets/time";

type Locale = "pt" | "en";
const intl = (locale: Locale) => (locale === "pt" ? "pt-PT" : "en-GB");

// Fixed names: Intl's short forms differ between Node and browsers.
const NAMES = {
  pt: {
    days: ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"],
    months: ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"],
  },
  en: {
    days: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    months: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  },
};

/** Lisbon wall-clock pieces of an instant. */
function parts(d: Date, locale: Locale) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => f.find((x) => x.type === t)!.value;
  const [y, m, day, hh, mm] = ["year", "month", "day", "hour", "minute"].map(get);
  const weekday = new Date(Date.UTC(+y, +m - 1, +day)).getUTCDay();
  const n = NAMES[locale];
  return {
    /** "sex, 17" */
    weekdayDay: `${n.days[weekday]}, ${+day}`,
    month: n.months[+m - 1],
    day: `${n.days[weekday]}, ${+day} ${n.months[+m - 1]}`,
    time: `${hh}:${mm}`,
    date: `${y}-${m}-${day}`,
    /** 00:00–05:59 belongs to the previous evening. */
    night: +hh < 6,
  };
}

/**
 * "qua, 16 dez, 20:10 – 23:10". When the start or the end falls between 00:00 and 06:00, the
 * night is named by both days, so nobody turns up a day late (NOS's site lists a 00:10 session
 * under the previous day, the ticket under the next): "sex, 17 → sáb, 18 jul, 00:10 – 03:18",
 * "sex, 18 → sáb, 19 dez, 23:50 – 02:40", "dom, 31 mai → seg, 1 jun, 00:30 – 02:45".
 */
export function formatSessionTime(startsAt: Date, endsAt: Date | null, locale: Locale): string {
  const p = sessionTimeParts(startsAt, endsAt, locale);
  const times = p.endTime ? `${p.startTime} – ${p.endTime}` : p.startTime;
  return p.toDay ? `${p.fromDay} → ${p.toDay}, ${times}` : `${p.fromDay}, ${times}`;
}

/**
 * The pieces of formatSessionTime, for layouts that put the day(s) and the times on separate
 * lines: { fromDay: "sáb, 12", toDay: "dom, 13 dez", startTime: "23:40", endTime: "02:51" }.
 * toDay is null for a session within one day (fromDay is then the full "qua, 16 dez").
 */
export function sessionTimeParts(startsAt: Date, endsAt: Date | null, locale: Locale) {
  const s = parts(startsAt, locale);
  const e = endsAt ? parts(endsAt, locale) : null;
  const base = { startTime: s.time, endTime: e?.time ?? null };
  if (!s.night && !(e && (e.night || e.date !== s.date))) return { ...base, fromDay: s.day, toDay: null };
  const eve = s.night ? parts(new Date(startsAt.getTime() - 12 * 3600_000), locale) : s;
  const morning = parts(new Date(Date.parse(`${eve.date}T12:00:00Z`) + 24 * 3600_000), locale);
  return { ...base, fromDay: eve.month === morning.month ? eve.weekdayDay : eve.day, toDay: morning.day };
}

/** "sex, 17 dez" (Lisbon date). */
export function formatDay(d: Date, locale: Locale): string {
  return parts(d, locale).day;
}

/** 1090 → "10,90 €" */
export function formatPrice(cents: number, locale: Locale): string {
  return new Intl.NumberFormat(intl(locale), { style: "currency", currency: "EUR" }).format(cents / 100);
}

/** "21:30" (Lisbon time). */
export function formatTime(d: Date): string {
  return parts(d, "pt").time;
}
