"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAdminContext } from "@/lib/admin";
import type { PersonRow } from "@/lib/people-csv";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";

export type AdminError = "forbidden" | "invalid" | "taken" | "lastAdmin" | "lastGroup" | "rateLimit" | "tooMany" | "generic";
export type AdminResult = { ok: true } | { ok: false; error: AdminError };
export type ImportResult = {
  /** invited: the person already existed elsewhere and gets an invite to accept. */
  status: "created" | "guest" | "existing" | "invited" | "error";
  profile_id?: string;
  error?: string;
  /** Emails/phones not kept because the person was added as a guest. */
  skipped?: string[];
};

type GroupPermission = Database["public"]["Enums"]["group_permission"];
type SwapPolicy = Database["public"]["Enums"]["swap_policy"];

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE_RE = /^\+?[\d\s()-]{6,20}$/;
const clean = (s: string) => s.trim().replace(/\s+/g, " ");

function fail(error: { code?: string } | null): AdminResult {
  if (!error) return { ok: true };
  if (error.code === "23505") return { ok: false, error: "taken" };
  if (error.code === "42501") return { ok: false, error: "forbidden" };
  if (error.code === "P0429") return { ok: false, error: "rateLimit" };
  if (error.code === "23514" || error.code === "22P02" || error.code === "22023") return { ok: false, error: "invalid" };
  return { ok: false, error: "generic" };
}

async function canAdminGroup(groupId: string) {
  const ctx = await getAdminContext();
  return !!ctx && (ctx.isSiteAdmin || ctx.groups.some((g) => g.id === groupId));
}

async function isSiteAdmin() {
  return !!(await getAdminContext())?.isSiteAdmin;
}

function refresh(groupId?: string, profileId?: string) {
  revalidatePath("/admin");
  revalidatePath("/admin/people");
  if (groupId) revalidatePath(`/admin/groups/${groupId}`);
  if (profileId) revalidatePath(`/admin/people/${profileId}`);
}

// Groups ----------------------------------------------------------------------

/** Anyone with a profile (rate-limited in the database). The creator becomes the first admin. */
export async function createGroup(name: string): Promise<AdminResult> {
  const value = clean(name);
  if (!value || value.length > 60) return { ok: false, error: "invalid" };
  const supabase = await createClient();
  const { data: id, error } = await supabase.rpc("create_group", { p_name: value });
  if (error) return fail(error);
  refresh();
  revalidatePath("/profile");
  redirect(`/admin/groups/${id}`);
}

export interface GroupSettings {
  name: string;
  session_creation: GroupPermission;
  ticket_adding: GroupPermission;
  free_seat_joining: GroupPermission;
  swap_policy: SwapPolicy;
  contacts_visible_to_members: boolean;
  admins_auto_host: boolean;
}

const PERMS: GroupPermission[] = ["nobody", "admins", "members"];
const SWAPS: SwapPolicy[] = ["both_or_admin", "both", "admin"];

export async function updateGroup(groupId: string, s: GroupSettings): Promise<AdminResult> {
  if (!(await canAdminGroup(groupId))) return { ok: false, error: "forbidden" };
  const name = clean(s.name);
  if (
    !name ||
    name.length > 60 ||
    ![s.session_creation, s.ticket_adding, s.free_seat_joining].every((p) => PERMS.includes(p)) ||
    !SWAPS.includes(s.swap_policy)
  ) {
    return { ok: false, error: "invalid" };
  }
  const supabase = await createClient();
  const { error } = await supabase
    .from("groups")
    .update({
      name,
      session_creation: s.session_creation,
      ticket_adding: s.ticket_adding,
      free_seat_joining: s.free_seat_joining,
      swap_policy: s.swap_policy,
      contacts_visible_to_members: !!s.contacts_visible_to_members,
      admins_auto_host: !!s.admins_auto_host,
    })
    .eq("id", groupId);
  refresh(groupId);
  return fail(error);
}

/** Would this change leave the group without admins? */
async function wouldLoseLastAdmin(groupId: string, profileId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("group_members").select("profile_id").eq("group_id", groupId).eq("role", "admin");
  const admins = (data ?? []).map((r) => r.profile_id);
  return admins.length === 1 && admins[0] === profileId;
}

export async function setMemberRole(groupId: string, profileId: string, role: "admin" | "member"): Promise<AdminResult> {
  if (!(await canAdminGroup(groupId))) return { ok: false, error: "forbidden" };
  if (role !== "admin" && role !== "member") return { ok: false, error: "invalid" };
  if (role === "member" && (await wouldLoseLastAdmin(groupId, profileId))) return { ok: false, error: "lastAdmin" };
  const supabase = await createClient();
  const { error } = await supabase.from("group_members").update({ role }).eq("group_id", groupId).eq("profile_id", profileId);
  refresh(groupId, profileId);
  return fail(error);
}

export async function removeMember(groupId: string, profileId: string): Promise<AdminResult> {
  if (!(await canAdminGroup(groupId))) return { ok: false, error: "forbidden" };
  if (await wouldLoseLastAdmin(groupId, profileId)) return { ok: false, error: "lastAdmin" };
  const supabase = await createClient();
  const { error } = await supabase.from("group_members").delete().eq("group_id", groupId).eq("profile_id", profileId);
  refresh(groupId, profileId);
  return fail(error);
}

/** Site admins: put an existing person in a group. */
export async function addToGroup(groupId: string, profileId: string): Promise<AdminResult> {
  if (!(await isSiteAdmin())) return { ok: false, error: "forbidden" };
  const supabase = await createClient();
  const { error } = await supabase.from("group_members").insert({ group_id: groupId, profile_id: profileId, role: "member" });
  refresh(groupId, profileId);
  return fail(error);
}

/** A group admin takes back an invite nobody answered yet. */
export async function cancelInvite(groupId: string, inviteId: string): Promise<AdminResult> {
  if (!(await canAdminGroup(groupId))) return { ok: false, error: "forbidden" };
  const supabase = await createClient();
  const { error } = await supabase.from("group_invites").delete().eq("id", inviteId).eq("group_id", groupId);
  refresh(groupId);
  return fail(error);
}

// People ----------------------------------------------------------------------

/** Add people to one or more groups (none = site admins only). */
export async function importPeople(
  groupIds: string[],
  rows: PersonRow[],
): Promise<{ ok: true; results: ImportResult[] } | { ok: false; error: AdminError }> {
  const groups = [...new Set(groupIds)];
  if (groups.length === 0 ? !(await isSiteAdmin()) : !(await Promise.all(groups.map(canAdminGroup))).every(Boolean)) {
    return { ok: false, error: "forbidden" };
  }
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 1000) return { ok: false, error: "invalid" };
  const payload = rows.map((r) => ({
    first_name: clean(r.first_name ?? ""),
    last_name: clean(r.last_name ?? ""),
    emails: (r.emails ?? []).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL_RE.test(e)),
    phones: (r.phones ?? []).map(clean).filter(Boolean),
    // A guest with only a display name still needs a nickname to be matched in lists.
    nicknames: [...(r.nicknames ?? []).map(clean).filter(Boolean), ...(!r.first_name?.trim() && !r.last_name?.trim() && !(r.nicknames ?? []).length && r.display_name?.trim() ? [clean(r.display_name)] : [])],
  }));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("import_people", { p_group_ids: groups, p_rows: payload });
  if (error) return fail(error) as { ok: false; error: AdminError };
  const results = (data ?? []) as unknown as ImportResult[];
  // Display names are set after the import (the person exists and is in the groups by then).
  await Promise.all(
    rows.map((r, i) => {
      const name = clean(r.display_name ?? "");
      const pid = results[i]?.profile_id;
      return name && pid && results[i].status !== "error" && results[i].status !== "invited"
        ? supabase.rpc("set_display_name", { p_profile_id: pid, p_name: name })
        : null;
    }),
  );
  refresh();
  groups.forEach((g) => refresh(g));
  return { ok: true, results };
}

export async function addContact(
  groupId: string | null,
  profileId: string,
  kind: "email" | "phone",
  value: string,
): Promise<AdminResult> {
  const v = kind === "email" ? value.trim().toLowerCase() : clean(value);
  if (kind === "email" ? !EMAIL_RE.test(v) : !PHONE_RE.test(v)) return { ok: false, error: "invalid" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_add_contact", {
    p_profile_id: profileId,
    p_kind: kind,
    p_value: v,
    p_group_id: groupId ?? undefined,
  });
  refresh(groupId ?? undefined, profileId);
  return fail(error);
}

/** A group admin stops sharing a contact with their group (the contact itself stays). */
export async function unshareContact(
  groupId: string,
  profileId: string,
  kind: "email" | "phone",
  id: string,
): Promise<AdminResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("unshare_contact", { p_kind: kind, p_id: id, p_group_id: groupId });
  refresh(groupId, profileId);
  return fail(error);
}

/** The person (or a site admin) picks which of the person's groups see a contact. Taking a
 *  group away is a request to its admins (unless I administer it): `pending` lists those. */
export async function setContactSharing(
  profileId: string,
  kind: "email" | "phone",
  id: string,
  groupIds: string[],
): Promise<{ ok: true; pending: string[] } | { ok: false; error: AdminError }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_contact_sharing", { p_kind: kind, p_id: id, p_group_ids: groupIds });
  refresh(undefined, profileId);
  revalidatePath("/profile");
  revalidatePath("/admin/groups/[id]", "page");
  if (error) return fail(error) as { ok: false; error: AdminError };
  return { ok: true, pending: data ?? [] };
}

/** A group admin approves or refuses a removal request for the given groups (theirs; site
 *  admins any). */
export async function decideRemoval(requestId: string, approve: boolean, groupIds: string[]): Promise<AdminResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_removal", { p_request_id: requestId, p_approve: approve, p_group_ids: groupIds });
  revalidatePath("/admin", "layout");
  revalidatePath("/profile");
  return fail(error);
}

/** Approve or reject a pending email (the person themselves, or a site admin). */
export async function reviewEmail(emailId: string, approve: boolean): Promise<AdminResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("review_email", { p_email_id: emailId, p_approve: approve });
  refresh();
  revalidatePath("/profile");
  revalidatePath("/admin/people/[id]", "page");
  revalidatePath("/admin/groups/[id]", "page");
  return fail(error);
}

/** Group nickname (groupId set, group admins) or global nickname (site admins). */
export async function addNickname(groupId: string | null, profileId: string, nickname: string): Promise<AdminResult> {
  if (groupId ? !(await canAdminGroup(groupId)) : !(await isSiteAdmin())) return { ok: false, error: "forbidden" };
  const value = clean(nickname);
  if (!value || value.length > 40) return { ok: false, error: "invalid" };
  const supabase = await createClient();
  const { error } = await supabase.from("profile_nicknames").insert({ profile_id: profileId, nickname: value, group_id: groupId });
  refresh(groupId ?? undefined, profileId);
  return fail(error);
}

/** RLS decides: group admins remove their group's nicknames, site admins anything. */
export async function removeNickname(groupId: string | null, profileId: string, id: string): Promise<AdminResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("profile_nicknames").delete().eq("id", id).select("id");
  refresh(groupId ?? undefined, profileId);
  if (!error && !data?.length) return { ok: false, error: "forbidden" };
  return fail(error);
}

/** Site admins: remove an email or phone straight away. */
export async function removeContact(profileId: string, kind: "email" | "phone", id: string): Promise<AdminResult> {
  if (!(await isSiteAdmin())) return { ok: false, error: "forbidden" };
  const supabase = await createClient();
  const { error } = await supabase
    .from(kind === "email" ? "profile_emails" : "profile_phones")
    .delete()
    .eq("id", id)
    .eq("profile_id", profileId);
  refresh(undefined, profileId);
  return fail(error);
}

/** The name other people see (site admins, or admins of one of the person's groups). */
export async function setDisplayName(profileId: string, name: string, groupId?: string): Promise<AdminResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_display_name", { p_profile_id: profileId, p_name: clean(name) });
  refresh(groupId, profileId);
  revalidatePath("/sessions/[id]", "page");
  return fail(error);
}

export async function renamePerson(profileId: string, firstName: string, lastName: string): Promise<AdminResult> {
  if (!(await isSiteAdmin())) return { ok: false, error: "forbidden" };
  const first = clean(firstName);
  const last = clean(lastName);
  if (!first || !last || first.length > 60 || last.length > 60) return { ok: false, error: "invalid" };
  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update({ first_name: first, last_name: last }).eq("id", profileId);
  refresh(undefined, profileId);
  return fail(error);
}

/** Site admins: delete a person, their data and their logins. Not yourself. */
export async function deletePerson(profileId: string): Promise<AdminResult> {
  const ctx = await getAdminContext();
  if (!ctx?.isSiteAdmin) return { ok: false, error: "forbidden" };
  if (profileId === ctx.user.profile.id) return { ok: false, error: "invalid" };
  const admin = createAdminClient();
  const { data: logins } = await admin.from("profile_logins").select("user_id").eq("profile_id", profileId);
  const { error } = await admin.from("profiles").delete().eq("id", profileId);
  if (error) return fail(error);
  for (const l of logins ?? []) await admin.auth.admin.deleteUser(l.user_id);
  refresh();
  redirect("/admin/people");
}
