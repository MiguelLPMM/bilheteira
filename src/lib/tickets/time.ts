import type { ScreeningInfo } from "./types";

export const TIME_ZONE = "Europe/Lisbon";

/** Offset (minutes) of `zone` from UTC at the instant `utcMs`. */
function zoneOffset(utcMs: number, zone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - utcMs) / 60000);
}

/** Convert a wall-clock date ("2026-12-16") + time ("20:10") in Lisbon to a Date. */
export function lisbonToDate(date: string, time: string, zone = TIME_ZONE): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  let utc = wall - zoneOffset(wall, zone) * 60000;
  utc = wall - zoneOffset(utc, zone) * 60000; // second pass settles DST edges
  return new Date(utc);
}

/** "2026-12-31" + 1 → "2027-01-01" */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Start and expected end as instants. An end earlier than the start is on the next day. */
export function screeningTimes(s: Pick<ScreeningInfo, "date" | "startTime" | "endTime">): {
  startsAt: Date;
  endsAt: Date | null;
} {
  const startsAt = lisbonToDate(s.date, s.startTime);
  if (!s.endTime) return { startsAt, endsAt: null };
  let endsAt = lisbonToDate(s.date, s.endTime);
  if (endsAt <= startsAt) endsAt = lisbonToDate(addDays(s.date, 1), s.endTime);
  return { startsAt, endsAt };
}
