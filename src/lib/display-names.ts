import "server-only";
import type { createClient } from "./supabase/server";

/**
 * What other people see for each person on a session: one name per person, the same on every
 * session (their first nickname, else first + last name; see `display_names`), or the name as
 * written in the list for guests.
 */
export async function displayNames(
  supabase: Awaited<ReturnType<typeof createClient>>,
  attendees: { id: string; raw_name: string; profile_id: string | null }[],
): Promise<Map<string, string>> {
  const profileIds = [...new Set(attendees.flatMap((a) => (a.profile_id ? [a.profile_id] : [])))];
  const { data } = profileIds.length ? await supabase.rpc("display_names", { p_profile_ids: profileIds }) : { data: [] };
  const name = new Map((data ?? []).map((r) => [r.profile_id, r.name]));
  return new Map(attendees.map((a) => [a.id, (a.profile_id && name.get(a.profile_id)) || a.raw_name]));
}
