import { redirect } from "next/navigation";
import { getMessages } from "@/i18n/server";
import { fmt } from "@/i18n/messages";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { CreateGroupForm, ReviewEmail, SharingPicker } from "../admin/admin-forms";
import { AddEmail, AddSimple, PasswordForm } from "./profile-forms";

export default async function ProfilePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/profile");
  const m = await getMessages();

  if (!user.profile) {
    return (
      <main className="mx-auto w-full max-w-xl px-4 py-10">
        <div className="space-y-2 rounded-lg border border-border bg-card p-5">
          <h1 className="text-lg font-semibold">{m.home.noProfileTitle}</h1>
          <p className="text-sm text-muted">{fmt(m.home.noProfileText, { email: user.email ?? "" })}</p>
        </div>
        <Section title={m.profile.password} help={fmt(m.profile.passwordHelp, { email: user.email ?? "" })}>
          <PasswordForm />
        </Section>
      </main>
    );
  }

  const supabase = await createClient();
  const id = user.profile.id;
  const [emails, phones, nicknames, groups] = await Promise.all([
    supabase.from("profile_emails").select("id, email, verified, pending, shared_with, adder:profiles!profile_emails_added_by_fkey(first_name, last_name)").eq("profile_id", id).order("created_at"),
    supabase.from("profile_phones").select("id, phone, shared_with").eq("profile_id", id).order("created_at"),
    supabase
      .from("profile_nicknames")
      .select("id, nickname, group:groups(name)")
      .eq("profile_id", id)
      .order("created_at"),
    supabase.from("group_members").select("role, group:groups(id, name)").eq("profile_id", id),
  ]);

  const myGroups = (groups.data ?? []).flatMap((g) => (g.group ? [{ id: g.group.id, name: g.group.name }] : []));

  return (
    <main className="mx-auto w-full max-w-xl space-y-8 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold">{m.profile.title}</h1>
        {user.isSiteAdmin && (
          <span className="mt-1 inline-block rounded bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
            {m.profile.admin}
          </span>
        )}
      </div>

      <Section title={m.profile.name} help={m.profile.nameLocked}>
        <p className="text-lg">{user.profile.firstName} {user.profile.lastName}</p>
      </Section>

      {(emails.data ?? []).some((e) => e.pending) && (
        <Section title={m.profile.pendingTitle}>
          <ul className="space-y-2">
            {(emails.data ?? []).filter((e) => e.pending).map((e) => (
              <li key={e.id} className="space-y-2 rounded-md border border-amber-400 bg-amber-50 p-3 text-sm dark:bg-amber-950">
                <p>
                  {fmt(m.profile.pendingText, {
                    name: e.adder ? `${e.adder.first_name} ${e.adder.last_name}` : "?",
                    email: e.email,
                  })}
                </p>
                <ReviewEmail emailId={e.id} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      <p className="text-sm text-muted">{m.profile.contactsSharingHelp}</p>

      <Section title={m.profile.emails} help={m.profile.emailsHelp}>
        <List
          empty={m.profile.none}
          items={(emails.data ?? []).filter((e) => !e.pending).map((e) => ({
            key: e.id,
            label: e.email,
            note: e.verified ? m.profile.verified : m.profile.notVerified,
            extra: <SharingPicker profileId={id} kind="email" id={e.id} groups={myGroups} shared={e.shared_with} />,
          }))}
        />
        <AddEmail />
      </Section>

      <Section title={m.profile.phones} help={m.profile.phonesHelp}>
        <List
          empty={m.profile.none}
          items={(phones.data ?? []).map((p) => ({
            key: p.id,
            label: p.phone,
            extra: <SharingPicker profileId={id} kind="phone" id={p.id} groups={myGroups} shared={p.shared_with} />,
          }))}
        />
        <AddSimple kind="phone" />
      </Section>

      <Section title={m.profile.nicknames} help={m.profile.nicknamesHelp}>
        <List
          empty={m.profile.none}
          items={(nicknames.data ?? []).map((n) => ({
            key: n.id,
            label: n.nickname,
            note: n.group ? fmt(m.profile.groupOnly, { group: n.group.name }) : undefined,
          }))}
        />
        <AddSimple kind="nickname" />
      </Section>

      <p className="text-xs text-muted">{m.profile.removalSoon}</p>

      <Section title={m.profile.groups} help={m.profile.groupsHelp}>
        <List
          empty={m.profile.none}
          items={(groups.data ?? []).flatMap((g) =>
            g.group ? [{ key: g.group.id, label: g.group.name, href: g.role === "admin" ? `/admin/groups/${g.group.id}` : undefined, note: g.role === "admin" ? m.profile.adminBadge : undefined }] : [],
          )}
        />
        <CreateGroupForm />
      </Section>

      <Section title={m.profile.password} help={fmt(m.profile.passwordHelp, { email: user.email ?? "" })}>
        <PasswordForm />
      </Section>
    </main>
  );
}

function Section({ title, help, children }: { title: string; help?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">{title}</h2>
      {help && <p className="text-sm text-muted">{help}</p>}
      {children}
    </section>
  );
}

function List({
  items,
  empty,
}: {
  items: { key: string; label: string; note?: string; href?: string; extra?: React.ReactNode }[];
  empty: string;
}) {
  if (!items.length) return <p className="text-sm text-muted italic">{empty}</p>;
  return (
    <ul className="divide-y divide-border rounded-md border border-border">
      {items.map((i) => (
        <li key={i.key} className="space-y-1 px-3 py-2">
          <div className="flex items-center justify-between gap-3">
            {i.href ? (
              <Link href={i.href} className="break-all hover:underline">{i.label}</Link>
            ) : (
              <span className="break-all">{i.label}</span>
            )}
            {i.note && <span className="shrink-0 text-xs text-muted">{i.note}</span>}
          </div>
          {i.extra}
        </li>
      ))}
    </ul>
  );
}
