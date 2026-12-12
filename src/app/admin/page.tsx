import Link from "next/link";
import { Page, Section, cls } from "@/components/ui";
import { fmt } from "@/i18n/messages";
import { getMessages } from "@/i18n/server";
import { requireAdmin } from "@/lib/admin";
import { createClient } from "@/lib/supabase/server";
import { CreateGroupForm, ReviewEmail } from "./admin-forms";
import { RemovalRequests } from "./removal-requests";

export default async function AdminPage() {
  const ctx = await requireAdmin("/admin");
  const m = await getMessages();
  const supabase = await createClient();
  const { data: members } = await supabase
    .from("group_members")
    .select("group_id")
    .in("group_id", ctx.groups.map((g) => g.id));
  const { data: pendingEmails } = ctx.isSiteAdmin
    ? await supabase
        .from("profile_emails")
        .select(
          "id, email, profile:profiles!profile_emails_profile_id_fkey(id, first_name, last_name), adder:profiles!profile_emails_added_by_fkey(first_name, last_name)",
        )
        .eq("pending", true)
        .order("created_at")
    : { data: [] };
  const count = (id: string) => (members ?? []).filter((r) => r.group_id === id).length;

  return (
    <Page title={m.admin.title}>
      <RemovalRequests ctx={ctx} />
      <Section title={m.admin.groups}>
        {ctx.groups.length === 0 ? (
          <p className={cls.muted}>{m.admin.noGroups}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {ctx.groups.map((g) => (
              <li key={g.id}>
                <Link href={`/admin/groups/${g.id}`} className="flex items-center justify-between px-4 py-3 hover:bg-card">
                  <span className="font-medium">{g.name}</span>
                  <span className={cls.muted}>{fmt(m.admin.membersCount, { n: count(g.id) })}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <div className="pt-2">
          <p className="mb-1 text-sm font-medium">{m.admin.newGroup}</p>
          <CreateGroupForm />
        </div>
      </Section>

      {pendingEmails && pendingEmails.length > 0 && (
        <Section title={m.admin.pendingEmails} help={m.admin.pendingEmailsHelp}>
          <ul className="space-y-2">
            {pendingEmails.map((e) => (
              <li key={e.id} className={`${cls.card} space-y-2 text-sm`}>
                <p>
                  <span className="break-all font-medium">{e.email}</span> →{" "}
                  {e.profile && (
                    <Link href={`/admin/people/${e.profile.id}`} className="hover:underline">
                      {e.profile.first_name} {e.profile.last_name}
                    </Link>
                  )}{" "}
                  <span className="text-xs text-muted">
                    ({fmt(m.admin.addedBy, { name: e.adder ? `${e.adder.first_name} ${e.adder.last_name}` : "?" })})
                  </span>
                </p>
                <ReviewEmail emailId={e.id} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      {ctx.isSiteAdmin && (
        <Section title={m.admin.people}>
          <Link href="/admin/people" className={`${cls.ghost} border border-border`}>
            {m.admin.people} →
          </Link>
          <Link href="/admin/gmail" className={`${cls.ghost} ml-2 border border-border`}>
            {m.gmail.link} →
          </Link>
        </Section>
      )}
    </Page>
  );
}
