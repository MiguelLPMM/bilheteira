import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { hiddenFrom } from "@/lib/timeline";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export interface SessionRowBase {
  id: string;
  film_title: string;
  cinema: string;
  room: string | null;
  starts_at: string;
  ends_at: string | null;
  poster_url: string | null;
}

/** A session as the session lists show it. */
export interface SessionRow extends SessionRowBase {
  /** I'm on its list (otherwise I'm here as one of its hosts). */
  mine: boolean;
  /** My seats ("H14"). */
  seats: string[];
  /** Tickets I can see in it (what its settings let me see). */
  tickets: number;
  /** Names of the groups it's shared with that I can see. */
  groups: string[];
  /** It has left the home page (08:00 the morning after). */
  past: boolean;
}

/**
 * My sessions for the lists: those I'm on the list of, plus those I look after (host, or admin
 * of a group they're shared with: whoever fills a list needs to find the session), with my
 * seats and the tickets I can see.
 */
export async function loadSessionRows(supabase: Supabase, all: SessionRowBase[], now: number): Promise<SessionRow[]> {
  const [{ data: mineIds }, { data: hostedIds }] = await Promise.all([supabase.rpc("my_sessions"), supabase.rpc("my_hosted_sessions")]);
  const mine = new Set(mineIds ?? []);
  const hosted = new Set(hostedIds ?? []);
  const sessions = all.filter((s) => mine.has(s.id) || hosted.has(s.id));
  const ids = sessions.map((s) => s.id);
  if (!ids.length) return [];
  const [{ data: seats }, { data: visible }, { data: links }] = await Promise.all([
    supabase.rpc("my_seats", { p_session_ids: ids }),
    supabase.from("tickets").select("session_id").in("session_id", ids),
    supabase.from("session_groups").select("session_id, group:groups(name)").in("session_id", ids),
  ]);
  return sessions.map((s) => ({
    ...s,
    mine: mine.has(s.id),
    seats: (seats ?? []).filter((t) => t.session_id === s.id).map((t) => `${t.seat_row}${t.seat_number}`),
    tickets: (visible ?? []).filter((t) => t.session_id === s.id).length,
    groups: (links ?? [])
      .filter((l) => l.session_id === s.id)
      .flatMap((l) => (l.group ? [l.group.name] : []))
      .sort((a, b) => a.localeCompare(b)),
    past: now >= hiddenFrom(Date.parse(s.starts_at), s.ends_at ? Date.parse(s.ends_at) : null),
  }));
}
