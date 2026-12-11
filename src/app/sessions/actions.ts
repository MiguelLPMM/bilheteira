"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { AdminResult } from "@/app/admin/actions";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";
import { isNosUrl } from "./nos-url";

type Visibility = Database["public"]["Enums"]["visibility_level"];
const LEVELS: Visibility[] = ["none", "session", "seats", "full"];

export type SessionResult = AdminResult;

function fail(error: { code?: string } | null): SessionResult {
  if (!error) return { ok: true };
  if (error.code === "42501") return { ok: false, error: "forbidden" };
  if (error.code === "P0422") return { ok: false, error: "lastGroup" };
  if (error.code === "23505") return { ok: false, error: "taken" };
  if (error.code === "23514" || error.code === "22P02") return { ok: false, error: "invalid" };
  return { ok: false, error: "generic" };
}

async function isHost(sessionId: string) {
  const supabase = await createClient();
  const { data } = await supabase.rpc("is_host", { p_session_id: sessionId });
  return !!data;
}

const refresh = (sessionId: string) => {
  revalidatePath(`/sessions/${sessionId}/manage`);
  revalidatePath("/");
};

export interface SessionSettings {
  nos_url: string;
  public_visibility: Visibility;
  group_visibility: Visibility;
  attendee_visibility: Visibility;
  contacts_visible_to_attendees: boolean;
  keep_files: boolean;
}

export async function updateSession(sessionId: string, s: SessionSettings): Promise<SessionResult> {
  if (!(await isHost(sessionId))) return { ok: false, error: "forbidden" };
  const nos = s.nos_url.trim();
  if (nos && !isNosUrl(nos)) return { ok: false, error: "invalid" };
  if (![s.public_visibility, s.group_visibility, s.attendee_visibility].every((v) => LEVELS.includes(v))) {
    return { ok: false, error: "invalid" };
  }
  const supabase = await createClient();
  const { error } = await supabase
    .from("sessions")
    .update({
      nos_url: nos || null,
      public_visibility: s.public_visibility,
      group_visibility: s.group_visibility,
      attendee_visibility: s.attendee_visibility,
      contacts_visible_to_attendees: !!s.contacts_visible_to_attendees,
      keep_files: !!s.keep_files,
    })
    .eq("id", sessionId);
  refresh(sessionId);
  return fail(error);
}

export async function setSessionGroup(sessionId: string, groupId: string, linked: boolean): Promise<SessionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_session_group", {
    p_session_id: sessionId,
    p_group_id: groupId,
    p_linked: linked,
  });
  refresh(sessionId);
  return fail(error);
}

export async function linkSessionGroup(sessionId: string, groupId: string): Promise<SessionResult> {
  return setSessionGroup(sessionId, groupId, true);
}

export async function addHost(sessionId: string, profileId: string): Promise<SessionResult> {
  if (!(await isHost(sessionId))) return { ok: false, error: "forbidden" };
  const supabase = await createClient();
  const { error } = await supabase.from("session_hosts").insert({ session_id: sessionId, profile_id: profileId });
  refresh(sessionId);
  return fail(error);
}

export async function removeHost(sessionId: string, profileId: string): Promise<SessionResult> {
  if (!(await isHost(sessionId))) return { ok: false, error: "forbidden" };
  const supabase = await createClient();
  const { error } = await supabase.from("session_hosts").delete().eq("session_id", sessionId).eq("profile_id", profileId);
  refresh(sessionId);
  return fail(error);
}

/** Delete the session, its rows (cascade) and its files in storage. */
export async function deleteSession(sessionId: string): Promise<SessionResult> {
  if (!(await isHost(sessionId))) return { ok: false, error: "forbidden" };
  const supabase = await createClient();
  for (const bucket of ["originals", "tickets"] as const) {
    const { data } = await supabase.storage.from(bucket).list(sessionId, { limit: 1000 });
    const paths = (data ?? []).map((o) => `${sessionId}/${o.name}`);
    if (paths.length) await supabase.storage.from(bucket).remove(paths);
  }
  const { error } = await supabase.from("sessions").delete().eq("id", sessionId);
  if (error) return fail(error);
  revalidatePath("/");
  redirect("/");
}
