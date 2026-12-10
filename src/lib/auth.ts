import "server-only";
import { cache } from "react";
import { createClient } from "./supabase/server";

export interface CurrentUser {
  /** Supabase Auth user id (one per email address). */
  authUserId: string;
  /** The email this login belongs to. */
  email: string | null;
  /** The person this login is linked to, or null if the email belongs to no profile. */
  profile: { id: string; firstName: string; lastName: string } | null;
  isSiteAdmin: boolean;
}

/** Who is logged in (null if nobody). Validates the token; cached per request. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;

  const { data: login } = await supabase
    .from("profile_logins")
    .select("profile:profiles(id, first_name, last_name)")
    .eq("user_id", claims.sub)
    .maybeSingle();
  const p = login?.profile ?? null;

  let isSiteAdmin = false;
  if (p) {
    const { data: admin } = await supabase.from("site_admins").select("profile_id").eq("profile_id", p.id).maybeSingle();
    isSiteAdmin = !!admin;
  }

  return {
    authUserId: claims.sub,
    email: (claims.email as string | undefined) ?? null,
    profile: p ? { id: p.id, firstName: p.first_name, lastName: p.last_name } : null,
    isSiteAdmin,
  };
});
