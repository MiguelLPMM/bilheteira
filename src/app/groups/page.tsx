import Link from "next/link";
import { redirect } from "next/navigation";
import { NoProfile } from "@/components/no-profile";
import { Page, cls } from "@/components/ui";
import { fmt } from "@/i18n/messages";
import { getMessages } from "@/i18n/server";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { InviteButtons } from "./invite-buttons";
import { CreateGroupForm } from "../admin/admin-forms";

/** The groups I'm in; each opens its sessions. */
export default async function GroupsPage() {
  const [m, user] = await Promise.all([getMessages(), getCurrentUser()]);
  if (!user) redirect("/login?next=/groups");
  if (!user.profile) {
    return (
      <main className="mx-auto w-full max-w-xl space-y-3 px-4 py-10">
        <NoProfile user={user} />
      </main>
    );
  }
  const supabase = await createClient();
  const [{ data }, { data: invites }] = await Promise.all([
    supabase.from("group_members").select("role, group:groups(id, name)").eq("profile_id", user.profile.id),
    supabase.rpc("my_group_invites"),
  ]);
  const groups = (data ?? [])
    .flatMap((r) => (r.group ? [{ ...r.group, admin: r.role === "admin" }] : []))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Page title={m.groupsPage.title}>
      {!!invites?.length && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">{m.invites.title}</h2>
          <ul className="divide-y divide-border rounded-lg border border-amber-500/60">
            {invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span>
                  <span className="font-medium">{i.group_name}</span>
                  {i.invited_by_name && <span className="block text-xs text-muted">{fmt(m.invites.from, { by: i.invited_by_name })}</span>}
                </span>
                <InviteButtons inviteId={i.id} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {groups.length === 0 ? (
        <p className={cls.muted}>{m.groupsPage.empty}</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {groups.map((g) => (
            <li key={g.id}>
              <Link href={`/groups/${g.id}`} className="flex items-center justify-between px-4 py-3 hover:bg-card">
                <span className="font-medium">{g.name}</span>
                {g.admin && <span className="text-xs text-muted">{m.profile.adminBadge}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-2">
        <p className={cls.muted}>{m.profile.groupsHelp}</p>
        <CreateGroupForm />
      </div>
    </Page>
  );
}
