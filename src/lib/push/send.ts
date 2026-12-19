import "server-only";
import * as webpush from "web-push";
import { isLocale, type Locale, messages } from "@/i18n/messages";
import { createAdminClient } from "@/lib/supabase/admin";
import { composePush, type OutboxRow, type SessionInfo } from "./compose";
import { topicOf } from "./topics";

let configured = false;
function configure() {
  if (configured) return true;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY, subject = process.env.VAPID_SUBJECT;
  if (!pub || !priv || !subject) return false;
  webpush.setVapidDetails(subject, pub, priv);
  configured = true;
  return true;
}

/**
 * Sends what's waiting in the outbox (last 24 h) to each person's devices. Rows are claimed
 * first (sent_at set), so overlapping runs never send twice. Devices the push service no
 * longer knows are forgotten.
 */
export async function sendPending(): Promise<{ sent: number; skipped: number; failed: number }> {
  if (!configure()) throw new Error("VAPID keys not configured");
  const admin = createAdminClient();
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { data: waiting, error } = await admin
    .from("notifications")
    .select("id")
    .is("sent_at", null)
    .gte("created_at", since)
    .order("created_at")
    .limit(200);
  if (error) throw error;
  if (!waiting?.length) return { sent: 0, skipped: 0, failed: 0 };

  const { data: claimed, error: claimError } = await admin
    .from("notifications")
    .update({ sent_at: new Date().toISOString() })
    .in("id", waiting.map((w) => w.id))
    .is("sent_at", null)
    .select("id, profile_id, kind, session_id, data");
  if (claimError) throw claimError;
  const rows = claimed ?? [];
  if (!rows.length) return { sent: 0, skipped: 0, failed: 0 };

  const profileIds = [...new Set(rows.map((r) => r.profile_id))];
  const sessionIds = [...new Set(rows.flatMap((r) => (r.session_id ? [r.session_id] : [])))];
  const [{ data: subs }, { data: sessions }, { data: people }] = await Promise.all([
    admin.from("push_subscriptions").select("id, profile_id, endpoint, p256dh, auth").in("profile_id", profileIds),
    sessionIds.length
      ? admin.from("sessions").select("id, film_title, cinema, room, starts_at, ends_at").in("id", sessionIds)
      : Promise.resolve({ data: [] as (SessionInfo & { id: string })[] }),
    admin.from("profiles").select("id, locale, push_muted").in("id", profileIds),
  ]);
  const sessionOf = new Map((sessions ?? []).map((s) => [s.id, s]));
  // Each person gets the text in the language they use the app in.
  const localeOf = (profileId: string): Locale => {
    const l = people?.find((p) => p.id === profileId)?.locale;
    return isLocale(l) ? l : "pt";
  };

  let sent = 0, skipped = 0, failed = 0;
  const dead = new Set<string>();
  for (const r of rows) {
    const msg = composePush(r as OutboxRow, r.session_id ? sessionOf.get(r.session_id) ?? null : null, messages[localeOf(r.profile_id)], localeOf(r.profile_id));
    const targets = (subs ?? []).filter((s) => s.profile_id === r.profile_id && !dead.has(s.id));
    // Topics the person turned off are kept in the outbox but not sent.
    const topic = topicOf(r.kind);
    const muted = !!topic && !!people?.find((p) => p.id === r.profile_id)?.push_muted.includes(topic);
    if (!msg || !targets.length || muted) {
      skipped++;
      continue;
    }
    await Promise.all(
      targets.map(async (s) => {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify(msg),
            { TTL: 6 * 3600, urgency: r.kind === "reminder" ? "high" : "normal" },
          );
          sent++;
        } catch (e) {
          failed++;
          const code = (e as { statusCode?: number }).statusCode;
          console.error("push failed", code, (e as { body?: string }).body ?? e);
          if (code === 404 || code === 410) dead.add(s.id);
        }
      }),
    );
  }
  if (dead.size) await admin.from("push_subscriptions").delete().in("id", [...dead]);
  return { sent, skipped, failed };
}
