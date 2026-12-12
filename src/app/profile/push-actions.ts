"use server";

import { getCurrentUser } from "@/lib/auth";
import { sendPending } from "@/lib/push/send";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type Result = { ok: true } | { ok: false; error: "auth" | "generic" };

/** This device's push subscription now delivers my notifications. */
export async function savePushSubscription(sub: { endpoint: string; p256dh: string; auth: string }): Promise<Result> {
  const user = await getCurrentUser();
  if (!user?.profile) return { ok: false, error: "auth" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_push_subscription", { p_endpoint: sub.endpoint, p_p256dh: sub.p256dh, p_auth: sub.auth });
  return error ? { ok: false, error: "generic" } : { ok: true };
}

export async function removePushSubscription(endpoint: string): Promise<Result> {
  const user = await getCurrentUser();
  if (!user?.profile) return { ok: false, error: "auth" };
  const supabase = await createClient();
  const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
  return error ? { ok: false, error: "generic" } : { ok: true };
}

/** A test notification to my devices, sent right away. */
export async function sendTestPush(): Promise<Result> {
  const user = await getCurrentUser();
  if (!user?.profile) return { ok: false, error: "auth" };
  const admin = createAdminClient();
  const { error } = await admin.from("notifications").insert({ profile_id: user.profile.id, kind: "test" });
  if (error) return { ok: false, error: "generic" };
  try {
    await sendPending();
    return { ok: true };
  } catch {
    return { ok: false, error: "generic" };
  }
}

/** How long before a session my reminder comes (0 = none). */
export async function setReminderMinutes(minutes: number): Promise<Result> {
  const user = await getCurrentUser();
  if (!user?.profile) return { ok: false, error: "auth" };
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 10080) return { ok: false, error: "generic" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_reminder_minutes", { p_minutes: minutes });
  return error ? { ok: false, error: "generic" } : { ok: true };
}
