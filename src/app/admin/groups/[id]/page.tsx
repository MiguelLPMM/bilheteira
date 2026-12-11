import Link from "next/link";
import { notFound } from "next/navigation";
import { Page, Section, cls } from "@/components/ui";
import { fmt, type Messages } from "@/i18n/messages";
import { getMessages } from "@/i18n/server";
import { requireAdmin } from "@/lib/admin";
import { createClient } from "@/lib/supabase/server";
import { addContact, addNickname, removeMember, removeNickname, unshareContact } from "../../actions";
import { AddPersonForm, CsvImport, GroupSettingsForm, InlineAdd, RemoveButton, RoleSelect } from "../../admin-forms";

export default async function GroupAdminPage({ params }: PageProps<"/admin/groups/[id]">) {
  const { id } = await params;
  const ctx = await requireAdmin(`/admin/groups/${id}`);
  if (!ctx.isSiteAdmin && !ctx.groups.some((g) => g.id === id)) notFound();
  const m = await getMessages();
  const supabase = await createClient();

  const { data: group } = await supabase.from("groups").select("*").eq("id", id).maybeSingle();
  if (!group) notFound();

  const { data: memberRows } = await supabase
    .from("group_members")
    .select("role, profile:profiles(id, first_name, last_name)")
    .eq("group_id", id);
  const members = (memberRows ?? [])
    .filter((r) => r.profile)
    .map((r) => ({ role: r.role, ...r.profile! }))
    .sort((a, b) => `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`, "pt"));
  const ids = members.map((p) => p.id);

  const [emails, phones, nicknames, logins] = await Promise.all([
    // Everything I can see about these people (also through other groups or sessions);
    // contacts not shared with this group are marked, since others here don't see them.
    supabase.from("profile_emails").select("id, profile_id, email, pending, shared_with").in("profile_id", ids).order("created_at"),
    supabase.from("profile_phones").select("id, profile_id, phone, shared_with").in("profile_id", ids).order("created_at"),
    supabase
      .from("profile_nicknames")
      .select("id, profile_id, nickname, group_id")
      .in("profile_id", ids)
      .or(`group_id.is.null,group_id.eq.${id}`)
      .order("created_at"),
    Promise.all(ids.map((pid) => supabase.rpc("profile_has_login", { p_profile_id: pid }))),
  ]);
  const hasLogin = new Map(ids.map((pid, i) => [pid, !!logins[i].data]));
  const of = <T extends { profile_id: string }>(rows: T[] | null, pid: string) => (rows ?? []).filter((r) => r.profile_id === pid);

  return (
    <Page
      title={group.name}
      back={<Link href="/admin" className="text-sm text-muted hover:underline">← {m.admin.title}</Link>}
    >
      <Section title={m.admin.settings}>
        <GroupSettingsForm
          groupId={id}
          initial={{
            name: group.name,
            session_creation: group.session_creation,
            ticket_adding: group.ticket_adding,
            free_seat_joining: group.free_seat_joining,
            swap_policy: group.swap_policy,
            contacts_visible_to_members: group.contacts_visible_to_members,
          }}
        />
      </Section>

      <Section title={`${m.admin.members} (${members.length})`}>
        {members.length === 0 && <p className={cls.muted}>{m.admin.groupNoMembers}</p>}
        <ul className="space-y-2">
          {members.map((p) => {
            const name = `${p.first_name} ${p.last_name}`;
            const login = hasLogin.get(p.id);
            return (
              <li key={p.id} className={cls.card}>
                <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{name}</span>
                    {p.id === ctx.user.profile.id && <span className={cls.badge}>{m.admin.you}</span>}
                    {!login && <span className={cls.badge}>{m.admin.neverLoggedIn}</span>}
                    <span className="ml-auto flex items-center gap-1">
                      <RoleSelect groupId={id} profileId={p.id} role={p.role} />
                      <RemoveButton
                        action={removeMember.bind(null, id, p.id)}
                        confirmText={fmt(m.admin.confirmRemove, { name })}
                      />
                    </span>
                </div>
                <details className="mt-1">
                  <summary className="cursor-pointer text-sm text-muted">{m.admin.contacts}</summary>

                  <p className="mt-2 text-xs text-muted">{m.admin.contactsScopeHelp}</p>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1">
                      <h3 className="text-sm font-medium">{m.admin.emails}</h3>
                      <ul className="text-sm">
                        {of(emails.data, p.id).map((e) => (
                          <li key={e.id} className="flex items-center gap-2">
                            <span className="break-all">{e.email}</span>
                            {e.pending && <span className={cls.badge}>{m.admin.pending}</span>}
                            {e.shared_with.includes(id) ? (
                              <RemoveButton
                                action={unshareContact.bind(null, id, p.id, "email", e.id)}
                                confirmText={fmt(m.admin.confirmUnshare, { name: e.email })}
                                label={m.admin.unshare}
                              />
                            ) : (
                              <NotSharedHere m={m} />
                            )}
                          </li>
                        ))}
                      </ul>
                      <InlineAdd
                        action={addContact.bind(null, id, p.id, "email")}
                        placeholder={m.admin.addEmail}
                        type="email"
                        note={m.admin.emailPendingHelp}
                      />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-sm font-medium">{m.admin.phones}</h3>
                      <ul className="text-sm">
                        {of(phones.data, p.id).map((ph) => (
                          <li key={ph.id} className="flex items-center gap-2">
                            {ph.phone}
                            {ph.shared_with.includes(id) ? (
                              <RemoveButton
                                action={unshareContact.bind(null, id, p.id, "phone", ph.id)}
                                confirmText={fmt(m.admin.confirmUnshare, { name: ph.phone })}
                                label={m.admin.unshare}
                              />
                            ) : (
                              <NotSharedHere m={m} />
                            )}
                          </li>
                        ))}
                      </ul>
                      <InlineAdd action={addContact.bind(null, id, p.id, "phone")} placeholder={m.admin.addPhone} type="tel" />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <h3 className="text-sm font-medium">{m.admin.nicknames}</h3>
                      <ul className="flex flex-wrap gap-1 text-sm">
                        {of(nicknames.data, p.id).map((n) => (
                          <li key={n.id} className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5">
                            {n.nickname}
                            {n.group_id ? (
                              <RemoveButton action={removeNickname.bind(null, id, p.id, n.id)} />
                            ) : (
                              <span className="text-xs text-muted">({m.admin.globalNickname})</span>
                            )}
                          </li>
                        ))}
                      </ul>
                      <InlineAdd action={addNickname.bind(null, id, p.id)} placeholder={m.admin.addGroupNickname} />
                    </div>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
        <AddPersonForm groups={ctx.groups} defaultGroups={[id]} allowNone={false} />
      </Section>

      <Section title={m.admin.importCsv}>
        <CsvImport groups={ctx.groups} defaultGroups={[id]} allowNone={false} />
      </Section>
    </Page>
  );
}

function NotSharedHere({ m }: { m: Messages }) {
  return (
    <span className={cls.badge} title={m.admin.notSharedHereHelp}>
      {m.admin.notSharedHere}
    </span>
  );
}
