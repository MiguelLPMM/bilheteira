/**
 * Where a session is in time, for cards and the session page:
 *   more than 15 min before start → countdown
 *   last 15 min                   → countdown, in red
 *   start → +15 min               → "Ads" (red)
 *   +15 → +20 min                 → "Starting" (red)
 *   +20 min → expected end        → "Started"
 *   after the end                 → "Ended"
 */

const MIN = 60_000;
/** Used when NOS gave no expected end. */
export const DEFAULT_LENGTH = 3 * 60 * MIN;

export type Phase =
  | { kind: "countdown"; ms: number; soon: boolean }
  | { kind: "ads" }
  | { kind: "starting" }
  | { kind: "started" }
  | { kind: "ended" };

export function sessionPhase(startsAt: number, endsAt: number | null, now: number): Phase {
  const end = endsAt ?? startsAt + DEFAULT_LENGTH;
  if (now < startsAt) return { kind: "countdown", ms: startsAt - now, soon: startsAt - now <= 15 * MIN };
  if (now >= end) return { kind: "ended" };
  if (now < startsAt + 15 * MIN) return { kind: "ads" };
  if (now < startsAt + 20 * MIN) return { kind: "starting" };
  return { kind: "started" };
}

/** Red states: the last 15 minutes and the first 20. */
export function isUrgent(p: Phase): boolean {
  return (p.kind === "countdown" && p.soon) || p.kind === "ads" || p.kind === "starting";
}

/** "3d 4h", "2h 05min", "12:04" (minutes:seconds under an hour). Rounded down. */
export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}min`;
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

/** "Já entrei" (ticket passed at the door) is offered from 15 minutes before the start until
 *  the end. */
export function checkInOpen(startsAt: number, endsAt: number | null, now: number): boolean {
  return now >= startsAt - 15 * MIN && now < (endsAt ?? startsAt + DEFAULT_LENGTH);
}

/** Opening the app jumps to my ticket from 15 minutes before the start until the end. */
export const autoOpenWindow = checkInOpen;

/** Lisbon wall-clock minus UTC at an instant, in ms (0 in winter, 1 h in summer). */
function lisbonOffset(ms: number): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Lisbon", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(ms).map((x) => [x.type, x.value]),
  );
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}

/** A Lisbon wall-clock time (y, month 0-based, d, h) as an instant. */
function lisbonTime(y: number, mo: number, d: number, h: number): number {
  const guess = Date.UTC(y, mo, d, h);
  return guess - lisbonOffset(guess - lisbonOffset(guess));
}

/** When a session leaves the home page: 08:00 (Lisbon) on the morning after it ends. */
export function hiddenFrom(startsAt: number, endsAt: number | null): number {
  const end = endsAt ?? startsAt + DEFAULT_LENGTH;
  const local = new Date(end + lisbonOffset(end));
  const at = lisbonTime(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 8);
  return at > end ? at : lisbonTime(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1, 8);
}

/** Ticket files are deleted 7 days after the start, unless the session keeps them. */
export const FILES_KEPT_FOR = 7 * 24 * 60 * MIN;
