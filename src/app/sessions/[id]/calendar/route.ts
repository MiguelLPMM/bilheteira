import { getLocale } from "@/i18n/server";
import { getCurrentUser } from "@/lib/auth";
import { buildIcs } from "@/lib/calendar";
import { sessionEvent } from "@/lib/session-event";
import { safeFileName } from "@/lib/tickets/group";
import { createClient } from "@/lib/supabase/server";

/** The session as an .ics file, with the seats I may see in the notes (only if I may see it). */
export async function GET(request: Request, ctx: RouteContext<"/sessions/[id]/calendar">) {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  if (!user?.profile) return new Response("Unauthorized", { status: 401 });
  const supabase = await createClient();
  const [{ data: s }, { data: seats }, { data: mine }] = await Promise.all([
    supabase.from("sessions").select("id, film_title, cinema, room, starts_at, ends_at").eq("id", id).maybeSingle(),
    supabase.from("tickets").select("seat_row, seat_number").eq("session_id", id),
    supabase.rpc("my_seats", { p_session_ids: [id] }),
  ]);
  if (!s) return new Response("Not found", { status: 404 });
  // My own seats count even where the group's settings hide the others.
  const all = [...(seats ?? [])];
  for (const t of mine ?? []) {
    if (!all.some((x) => x.seat_row === t.seat_row && x.seat_number === t.seat_number)) all.push(t);
  }
  const ics = buildIcs(sessionEvent(s, all, new URL(`/sessions/${id}`, request.url).href, await getLocale()));
  const name = `${safeFileName(s.film_title)}.ics`;
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      // ASCII name for old clients, the real one (accents) for the rest.
      "Content-Disposition": `attachment; filename="${ascii(name)}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
    },
  });
}

const ascii = (s: string) => s.normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/"/g, "") || "sessao.ics";
