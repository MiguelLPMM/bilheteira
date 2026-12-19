"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { AdminError, AdminResult } from "@/app/admin/actions";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";
import { findPosters, isTmdbPoster, type PosterOption, tmdbConfigured } from "@/lib/tmdb";
import { isNosUrl } from "./nos-url";

type Visibility = Database["public"]["Enums"]["visibility_level"];
const LEVELS: Visibility[] = ["none", "session", "seats", "full"];

export type SessionResult = AdminResult;

function fail(error: { code?: string } | null): SessionResult {
  if (!error) return { ok: true };
  if (error.code === "42501") return { ok: false, error: "forbidden" };
  if (error.code === "P0422") return { ok: false, error: "lastGroup" };
  if (error.code === "23505") return { ok: false, error: "taken" };
  if (error.code === "P0413") return { ok: false, error: "tooMany" };
  if (["23514", "22P02", "22023"].includes(error.code ?? "")) return { ok: false, error: "invalid" };
  return { ok: false, error: "generic" };
}

async function isHost(sessionId: string) {
  const supabase = await createClient();
  const { data } = await supabase.rpc("is_host", { p_session_id: sessionId });
  return !!data;
}

const refresh = (sessionId: string) => {
  revalidatePath(`/sessions/${sessionId}/manage`);
  revalidatePath(`/sessions/${sessionId}`);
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

// List of people and seats ------------------------------------------------------

export interface ListEntry {
  name: string;
  /** null = guest (no profile). */
  profile_id: string | null;
  /** Marked ✅ on the list: already paid. */
  paid?: boolean;
}

/** Save the list; seats already given stay, removed people free theirs, newcomers get the first free. */
export async function saveSessionList(
  sessionId: string,
  entries: ListEntry[],
): Promise<{ ok: true; hostsAdded: number } | { ok: false; error: AdminError }> {
  const clean = entries
    .map((e) => ({ name: e.name.replace(/\s+/g, " ").trim().slice(0, 80), profile_id: e.profile_id || null, paid: e.paid === true }))
    .filter((e) => e.name);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_session_list", { p_session_id: sessionId, p_entries: clean });
  refresh(sessionId);
  if (error) return fail(error) as { ok: false; error: AdminError };
  return { ok: true, hostsAdded: Number((data as { hosts_added?: number } | null)?.hosts_added ?? 0) };
}

/** Swap the people on two seats (one may be free). */
export async function swapSeats(sessionId: string, ticketA: string, ticketB: string): Promise<SessionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("swap_seats", { p_ticket_a: ticketA, p_ticket_b: ticketB });
  refresh(sessionId);
  return fail(error);
}

// Seat swaps and check-in -----------------------------------------------------------

export type SwapResult = { ok: true; status: string } | { ok: false; error: AdminError };

async function swapDone(
  sessionId: string,
  res: { data: unknown; error: { code?: string } | null },
): Promise<SwapResult> {
  refresh(sessionId);
  if (res.error) return fail(res.error) as { ok: false; error: AdminError };
  return { ok: true, status: typeof res.data === "string" ? res.data : "done" };
}

/** Propose swapping my seat with someone's ("applied" at once if I may approve swaps). */
export async function requestSwap(sessionId: string, myTicket: string, theirTicket: string) {
  const supabase = await createClient();
  return swapDone(sessionId, await supabase.rpc("request_swap", { p_my_ticket: myTicket, p_their_ticket: theirTicket }));
}
/** The other person accepts or refuses. */
export async function respondSwap(sessionId: string, requestId: string, accept: boolean) {
  const supabase = await createClient();
  return swapDone(sessionId, await supabase.rpc("respond_swap", { p_id: requestId, p_accept: accept }));
}
/** A host or group admin approves or refuses. */
export async function decideSwap(sessionId: string, requestId: string, approve: boolean) {
  const supabase = await createClient();
  return swapDone(sessionId, await supabase.rpc("decide_swap", { p_id: requestId, p_approve: approve }));
}
export async function cancelSwap(sessionId: string, requestId: string) {
  const supabase = await createClient();
  return swapDone(sessionId, await supabase.rpc("cancel_swap", { p_id: requestId }));
}

/** "Cheguei" for myself, or (hosts) for anyone on the list. */
export async function checkIn(sessionId: string, arrived: boolean, attendeeId?: string): Promise<SessionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("check_in", { p_session_id: sessionId, p_attendee_id: attendeeId, p_arrived: arrived });
  refresh(sessionId);
  return fail(error);
}

// Guest profiles ------------------------------------------------------------------

const refreshPeople = (profileId: string) => {
  revalidatePath("/", "layout");
  revalidatePath(`/admin/people/${profileId}`);
};

/** A guest becomes a real profile; an email (optional) is added in a group I run. */
export async function makeProfileReal(
  profileId: string,
  first: string,
  last: string,
  email: string,
): Promise<SessionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("make_profile_real", {
    p_profile_id: profileId,
    p_first: first.replace(/\s+/g, " ").trim(),
    p_last: last.replace(/\s+/g, " ").trim(),
  });
  if (error) return fail(error);
  const mail = email.trim().toLowerCase();
  if (mail) {
    const [{ data: mine }, { data: theirs }] = await Promise.all([
      supabase.rpc("my_admin_groups"),
      supabase.from("group_members").select("group_id").eq("profile_id", profileId),
    ]);
    const group = (theirs ?? []).find((t) => (mine ?? []).some((g) => g.id === t.group_id))?.group_id;
    const { error: mailError } = await supabase.rpc("admin_add_contact", {
      p_profile_id: profileId,
      p_kind: "email",
      p_value: mail,
      p_group_id: group,
    });
    if (mailError) {
      refreshPeople(profileId);
      return fail(mailError);
    }
  }
  refreshPeople(profileId);
  return { ok: true };
}

export interface MergeConflict {
  session_id: string;
  film_title: string;
  starts_at: string;
  guest_seat: string | null;
}

/** Sessions where merging the guest into this person would put them there twice. */
export async function mergeConflicts(
  guestId: string,
  intoId: string,
): Promise<{ ok: true; conflicts: MergeConflict[] } | { ok: false; error: AdminError }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("merge_conflicts", { p_from: guestId, p_into: intoId });
  if (error) return fail(error) as { ok: false; error: AdminError };
  return { ok: true, conflicts: (data ?? []) as MergeConflict[] };
}

/** Merge a guest into an existing profile (the guest is deleted). */
export async function mergeProfiles(guestId: string, intoId: string): Promise<SessionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("merge_profiles", { p_from: guestId, p_into: intoId });
  refreshPeople(intoId);
  return fail(error);
}

/** Poster options from TMDB for a title (hosts). */
export async function searchPosters(
  sessionId: string,
  query: string,
): Promise<{ ok: true; options: PosterOption[] } | { ok: false; error: "forbidden" | "noToken" | "generic" }> {
  if (!(await isHost(sessionId))) return { ok: false, error: "forbidden" };
  if (!tmdbConfigured()) return { ok: false, error: "noToken" };
  const q = query.trim().slice(0, 100);
  if (!q) return { ok: true, options: [] };
  try {
    return { ok: true, options: await findPosters(q) };
  } catch {
    return { ok: false, error: "generic" };
  }
}

/** Choose the session's poster (a TMDB image) or clear it. */
export async function setPoster(sessionId: string, url: string | null): Promise<SessionResult> {
  if (!(await isHost(sessionId))) return { ok: false, error: "forbidden" };
  if (url !== null && !isTmdbPoster(url)) return { ok: false, error: "invalid" };
  const supabase = await createClient();
  const { error } = await supabase.from("sessions").update({ poster_url: url }).eq("id", sessionId);
  refresh(sessionId);
  return fail(error);
}
