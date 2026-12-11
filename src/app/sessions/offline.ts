"use server";

import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { DEFAULT_LENGTH } from "@/lib/timeline";

/** A ticket of mine kept on the device; `key` changes when the file is replaced. */
export type OfflineTicket = {
  key: string;
  ticketId: string;
  sessionId: string;
  film: string;
  cinema: string;
  room: string | null;
  startsAt: string;
  endsAt: string | null;
  seat: string;
  /** Short-lived link, only for tickets the device doesn't have yet. */
  url?: string;
};

/**
 * My own tickets for sessions that haven't ended, for the offline copy. Only the ones not
 * already on the device (`have` keys) get a link, and only those are written to the access log.
 */
export async function offlineTickets(have: string[]): Promise<OfflineTicket[] | null> {
  const user = await getCurrentUser();
  if (!user?.profile) return null;
  const supabase = await createClient();
  const { data: ids } = await supabase.rpc("my_sessions");
  if (!ids?.length) return [];
  const { data: sessions } = await supabase
    .from("sessions")
    .select("id, film_title, cinema, room, starts_at, ends_at")
    .in("id", ids as string[]);
  const now = Date.now();
  const live = (sessions ?? []).filter((s) => (s.ends_at ? Date.parse(s.ends_at) : Date.parse(s.starts_at) + DEFAULT_LENGTH) > now);

  const list: (OfflineTicket & { path: string })[] = [];
  for (const s of live) {
    const { data: rows } = await supabase.rpc("accessible_tickets", { p_session_id: s.id });
    for (const r of rows ?? []) {
      if (!r.mine || !r.png_path) continue;
      list.push({
        key: `${r.ticket_id}:${r.png_path}`,
        ticketId: r.ticket_id,
        sessionId: s.id,
        film: s.film_title,
        cinema: s.cinema,
        room: s.room,
        startsAt: s.starts_at,
        endsAt: s.ends_at,
        seat: `${r.seat_row}${r.seat_number}`,
        path: r.png_path,
      });
    }
  }

  const known = new Set(have);
  const missing = list.filter((t) => !known.has(t.key));
  if (missing.length) {
    const { data: signed } = await supabase.storage.from("tickets").createSignedUrls(missing.map((t) => t.path), 300);
    const urlOf = new Map((signed ?? []).filter((s) => s.signedUrl).map((s) => [s.path, s.signedUrl as string]));
    for (const t of missing) t.url = urlOf.get(t.path);
    const logged = missing.filter((t) => t.url);
    if (logged.length) {
      await supabase.from("access_log").insert(
        logged.map((t) => ({ session_id: t.sessionId, ticket_id: t.ticketId, profile_id: user.profile!.id, action: "offline" as const })),
      );
    }
  }
  return list.map((t) => ({ key: t.key, ticketId: t.ticketId, sessionId: t.sessionId, film: t.film, cinema: t.cinema, room: t.room, startsAt: t.startsAt, endsAt: t.endsAt, seat: t.seat, url: t.url }));
}
