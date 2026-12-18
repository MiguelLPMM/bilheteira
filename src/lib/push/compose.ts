import { fmt, type Locale, type Messages } from "@/i18n/messages";
import { formatSessionTime, formatTime } from "@/lib/format";

export type OutboxRow = {
  kind: string;
  session_id: string | null;
  data: Record<string, string>;
};
export type SessionInfo = { film_title: string; cinema: string; room: string | null; starts_at: string; ends_at: string | null };
export type PushMessage = { title: string; body: string; url: string; tag: string };

/** The text of one notification (Portuguese for now: the language lives in a cookie). */
export function composePush(n: OutboxRow, s: SessionInfo | null, m: Messages, locale: Locale = "pt"): PushMessage | null {
  const url = n.session_id ? `/sessions/${n.session_id}` : "/";
  const tag = `${n.kind}:${n.session_id ?? ""}`;
  if (n.kind === "test") return { title: m.push.testTitle, body: m.push.testBody, url, tag };
  if (n.kind === "group_invite") {
    return { title: fmt(m.push.groupInvite, n.data), body: fmt(m.push.groupInviteBody, n.data), url: "/groups", tag };
  }
  if (!s) return null;
  const v = {
    ...n.data,
    film: s.film_title,
    cinema: s.room ? `${s.cinema} · ${s.room}` : s.cinema,
    when: formatSessionTime(new Date(s.starts_at), s.ends_at ? new Date(s.ends_at) : null, locale),
    time: formatTime(new Date(s.starts_at)),
  };
  const texts: Record<string, [string, string]> = {
    seat_assigned: [m.push.seatAssigned, m.push.seatAssignedBody],
    seat_removed: [m.push.seatRemoved, m.push.seatRemovedBody],
    listed: [m.push.listed, m.push.listedBody],
    new_session: [m.push.newSession, m.push.newSessionBody],
    swap_proposed: [m.push.swapProposed, m.push.swapProposedBody],
    swap_approval: [m.push.swapApproval, m.push.swapApprovalBody],
    swap_rejected: [m.push.swapRejected, m.push.swapRejectedBody],
    reminder: [m.push.reminder, m.push.reminderBody],
  };
  const t = texts[n.kind];
  if (!t) return null;
  // Seats tagged per session, so a newer seat message replaces the older one.
  return { title: fmt(t[0], v), body: fmt(t[1], v), url, tag: n.kind.startsWith("seat_") ? `seat:${n.session_id}` : tag };
}
