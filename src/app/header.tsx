import Link from "next/link";
import { getMessages } from "@/i18n/server";
import { getAdminContext } from "@/lib/admin";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { logout } from "./auth/actions";
import { LanguageToggle, ThemeToggle } from "./header-controls";

export async function Header() {
  const [m, user, admin] = await Promise.all([getMessages(), getCurrentUser(), getAdminContext()]);
  const waiting = admin ? await pendingRemovals(admin.isSiteAdmin ? admin.adminOf : admin.groups.map((g) => g.id)) : 0;
  return (
    <header className="sticky top-0 z-10 border-b border-border bg-background/90 backdrop-blur">
      <nav className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-2">
        <Link href="/" className="font-bold tracking-tight">
          🎟️ {m.app.name}
        </Link>
        <div className="ml-auto flex items-center gap-1">
          {admin && (
            <Link href="/admin" className="rounded px-2 py-1 text-sm hover:bg-card">
              {m.admin.nav}
              {waiting > 0 && (
                <span className="ml-1 rounded-full bg-amber-500 px-1.5 text-xs font-medium text-white" title={m.admin.removalRequests}>
                  {waiting}
                </span>
              )}
            </Link>
          )}
          {user && (
            <Link href="/profile" className="rounded px-2 py-1 text-sm hover:bg-card">
              {user.profile?.firstName ?? m.nav.profile}
            </Link>
          )}
          {user ? (
            <form action={logout}>
              <button className="rounded px-2 py-1 text-sm hover:bg-card">{m.nav.logout}</button>
            </form>
          ) : (
            <Link href="/login" className="rounded bg-accent px-3 py-1 text-sm font-medium text-accent-foreground">
              {m.nav.login}
            </Link>
          )}
          <LanguageToggle />
          <ThemeToggle />
        </div>
      </nav>
    </header>
  );
}

/** Removal requests waiting for groups I administer (by role). */
async function pendingRemovals(groupIds: string[]) {
  if (!groupIds.length) return 0;
  const supabase = await createClient();
  const { data } = await supabase
    .from("removal_request_groups")
    .select("request_id")
    .eq("status", "pending")
    .in("group_id", groupIds);
  return new Set((data ?? []).map((r) => r.request_id)).size;
}
