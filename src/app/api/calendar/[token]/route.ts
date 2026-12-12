import { buildIcs } from "@/lib/calendar";
import { sessionEvent } from "@/lib/session-event";
import { isLocale } from "@/i18n/messages";
import { createAdminClient } from "@/lib/supabase/admin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Someone's "Cinema" calendar: every session they're on the list of, past ones included.
 * Calendar apps fetch it without a login, so the secret token in the link is the key.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/calendar/[token]">) {
  const token = (await ctx.params).token.replace(/\.ics$/, "");
  if (!UUID.test(token)) return new Response("Not found", { status: 404 });
  const admin = createAdminClient();
  const { data: owner } = await admin.from("calendar_tokens").select("profile_id").eq("token", token).maybeSingle();
  if (!owner) return new Response("Not found", { status: 404 });

  // Calendar apps fetch without cookies: the notes follow the owner's language.
  const { data: person } = await admin.from("profiles").select("locale").eq("id", owner.profile_id).maybeSingle();
  const locale = isLocale(person?.locale) ? person.locale : "pt";
  // Every session I'm on the list of, past ones included, so being added later still shows up.
  const { data: mine } = await admin
    .from("attendees")
    .select("session:sessions(id, film_title, cinema, room, starts_at, ends_at, tickets(seat_row, seat_number))")
    .eq("profile_id", owner.profile_id);
  const sessions = [...new Map((mine ?? []).flatMap((a) => (a.session ? [[a.session.id, a.session] as const] : []))).values()];

  const origin = new URL(request.url).origin;
  const events = sessions.map(({ tickets, ...s }) => sessionEvent(s, tickets, `${origin}/sessions/${s.id}`, locale));
  return new Response(buildIcs(events, { name: "Cinema" }), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=900" },
  });
}
