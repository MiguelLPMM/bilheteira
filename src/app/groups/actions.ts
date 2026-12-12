"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/** Accept (then open the group) or decline one of my group invites. */
export async function respondInvite(inviteId: string, accept: boolean): Promise<{ ok: false } | void> {
  const supabase = await createClient();
  const { data: groupId, error } = await supabase.rpc("respond_group_invite", { p_id: inviteId, p_accept: accept });
  if (error) return { ok: false };
  revalidatePath("/", "layout");
  if (accept && groupId) redirect(`/groups/${groupId}`);
}
