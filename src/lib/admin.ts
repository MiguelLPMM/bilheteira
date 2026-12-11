import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { type CurrentUser, getCurrentUser } from "./auth";
import { createClient } from "./supabase/server";

export interface AdminContext {
  user: CurrentUser & { profile: NonNullable<CurrentUser["profile"]> };
  isSiteAdmin: boolean;
  /** Groups this person administers (all groups for site admins). */
  groups: { id: string; name: string }[];
}

/** The admin side of the current user, or null if they administer nothing. */
export const getAdminContext = cache(async (): Promise<AdminContext | null> => {
  const user = await getCurrentUser();
  if (!user?.profile) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_admin_groups");
  const groups = (data ?? []).map((g) => ({ id: g.id, name: g.name }));
  if (!user.isSiteAdmin && groups.length === 0) return null;
  return { user: user as AdminContext["user"], isSiteAdmin: user.isSiteAdmin, groups };
});

/** For admin pages: log in first, and 404 for people who administer nothing. */
export async function requireAdmin(next = "/admin"): Promise<AdminContext> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  const ctx = await getAdminContext();
  if (!ctx) notFound();
  return ctx;
}

export async function requireSiteAdmin(next = "/admin"): Promise<AdminContext> {
  const ctx = await requireAdmin(next);
  if (!ctx.isSiteAdmin) notFound();
  return ctx;
}
