import "server-only";
import type { createClient } from "./supabase/server";

/**
 * What other people see for each person on a session: their main nickname (the session's
 * groups' nicknames first, then global ones, oldest first), or the name as written in the
 * list. Only nicknames the viewer may read are used (RLS).
 */
export async function displayNames(
  supabase: Awaited<ReturnType<typeof createClient>>,
  attendees: { id: string; raw_name: string; profile_id: string | null }[],
  groupIds: string[],
): Promise<Map<string, string>> {
  const profileIds = [...new Set(attendees.flatMap((a) => (a.profile_id ? [a.profile_id] : [])))];
  const { data } = profileIds.length
    ? await supabase
        .from("profile_nicknames")
        .select("profile_id, nickname, group_id")
        .in("profile_id", profileIds)
        .order("created_at")
    : { data: [] };
  const linked = new Set(groupIds);
  const main = new Map<string, string>();
  for (const pass of ["group", "global"] as const) {
    for (const n of data ?? []) {
      const fits = pass === "group" ? !!n.group_id && linked.has(n.group_id) : !n.group_id;
      if (fits && !main.has(n.profile_id)) main.set(n.profile_id, n.nickname);
    }
  }
  return new Map(attendees.map((a) => [a.id, (a.profile_id && main.get(a.profile_id)) || a.raw_name]));
}
