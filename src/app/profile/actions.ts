"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { createAdminClient, createDetachedClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type ActionResult = { ok: true } | { ok: false; error: "auth" | "invalid" | "taken" | "code" | "rate" | "generic" };

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

async function requireProfile() {
  const user = await getCurrentUser();
  return user?.profile ? user.profile : null;
}

/** Escape LIKE wildcards so `ilike` does an exact, case-insensitive match. */
const likeExact = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function addPhone(phone: string): Promise<ActionResult> {
  const profile = await requireProfile();
  if (!profile) return { ok: false, error: "auth" };
  const value = phone.trim();
  if (!/^\+?[\d\s()-]{6,20}$/.test(value)) return { ok: false, error: "invalid" };
  const supabase = await createClient();
  const { error } = await supabase.from("profile_phones").insert({ profile_id: profile.id, phone: value });
  if (error) return { ok: false, error: error.code === "23505" ? "taken" : "generic" };
  revalidatePath("/profile");
  return { ok: true };
}

export async function addNickname(nickname: string): Promise<ActionResult> {
  const profile = await requireProfile();
  if (!profile) return { ok: false, error: "auth" };
  const value = nickname.trim().replace(/\s+/g, " ");
  if (!value || value.length > 40) return { ok: false, error: "invalid" };
  const supabase = await createClient();
  const { error } = await supabase.from("profile_nicknames").insert({ profile_id: profile.id, nickname: value });
  if (error) return { ok: false, error: error.code === "23505" ? "taken" : "generic" };
  revalidatePath("/profile");
  return { ok: true };
}

/** Step 1 of adding an email: send a code to it (proves the person owns it). */
export async function sendEmailCode(email: string): Promise<ActionResult> {
  const profile = await requireProfile();
  if (!profile) return { ok: false, error: "auth" };
  const value = email.trim().toLowerCase();
  if (!EMAIL_RE.test(value)) return { ok: false, error: "invalid" };

  const admin = createAdminClient();
  const { data: existing } = await admin.from("profile_emails").select("id").ilike("email", likeExact(value)).limit(1);
  if (existing?.length) return { ok: false, error: "taken" };

  const { error } = await createDetachedClient().auth.signInWithOtp({
    email: value,
    options: { shouldCreateUser: true },
  });
  if (error) return { ok: false, error: error.status === 429 || error.code?.includes("rate_limit") ? "rate" : "generic" };
  return { ok: true };
}

/** Step 2: check the code, then attach the email to this person. From then on, logging in
 *  with that email opens this same profile. */
export async function confirmEmailCode(email: string, code: string): Promise<ActionResult> {
  const profile = await requireProfile();
  if (!profile) return { ok: false, error: "auth" };
  const value = email.trim().toLowerCase();

  const detached = createDetachedClient();
  const { data, error } = await detached.auth.verifyOtp({ email: value, token: code.trim(), type: "email" });
  if (error || !data.user) return { ok: false, error: "code" };
  // Not needed any more: this temporary login only proved ownership.
  await detached.auth.signOut({ scope: "local" });

  const { error: insertError } = await createAdminClient()
    .from("profile_emails")
    .insert({ profile_id: profile.id, email: value, verified: true });
  if (insertError) return { ok: false, error: insertError.code === "23505" ? "taken" : "generic" };

  revalidatePath("/profile");
  return { ok: true };
}
