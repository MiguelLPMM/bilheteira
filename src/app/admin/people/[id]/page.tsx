import Link from "next/link";
import { notFound } from "next/navigation";
import { Page, Section, cls } from "@/components/ui";
import { fmt } from "@/i18n/messages";
import { getMessages } from "@/i18n/server";
import { requireSiteAdmin } from "@/lib/admin";
import { personName } from "@/lib/match-names";
import { createClient } from "@/lib/supabase/server";
import { addContact, addNickname, deletePerson, removeContact, removeMember, removeNickname } from "../../actions";
import { GuestActions } from "../../../sessions/session-list";
import { AddToGroupForm, DisplayNameForm, InlineAdd, RemoveButton, RenameForm, ReviewEmail, SharingPicker } from "../../admin-forms";

export default async function PersonAdminPage({ params }: PageProps<"/admin/people/[id]">) {
  const { id } = await params;
  const ctx = await requireSiteAdmin(`/admin/people/${id}`);
  const m = await getMessages();
  const supabase = await createClient();

  const { data: p } = await supabase
    .from("profiles")
    .select(
      "id, first_name, last_name, is_guest, display_name, profile_emails!profile_emails_profile_id_fkey(id, email, verified, pending, shared_with), profile_phones(id, phone, shared_with), profile_nicknames(id, nickname, created_at, group:groups(id, name)), group_members(role, group:groups(id, name))",
    )
    .eq("id", id)
    .order("created_at", { referencedTable: "profile_nicknames" })
    .maybeSingle();
  if (!p) notFound();

  const [{ data: hasLogin }, { data: allGroups }, { data: everyone }] = await Promise.all([
    supabase.rpc("profile_has_login", { p_profile_id: id }),
    supabase.from("groups").select("id, name").order("name"),
    p.is_guest
      ? supabase.from("profiles").select("id, first_name, last_name, is_guest, profile_nicknames(nickname)").neq("id", id).order("first_name").limit(2000)
      : Promise.resolve({ data: [] }),
  ]);
  const name = personName(p.first_name, p.last_name, p.profile_nicknames.map((n) => n.nickname));
  const memberOf = new Set(p.group_members.map((g) => g.group?.id));
  const personGroups = p.group_members.flatMap((g) => (g.group ? [{ id: g.group.id, name: g.group.name }] : []));
  const isMe = id === ctx.user.profile.id;

  return (
    <Page
      title={name}
      back={<Link href="/admin/people" className="text-sm text-muted hover:underline">← {m.admin.people}</Link>}
    >
      {p.is_guest ? (
        <div className="space-y-2">
          <span className={cls.badge}>{m.session.guestBadge}</span>
          <div>
            <GuestActions
              guestId={id}
              name={name.trim()}
              mergeOptions={(everyone ?? []).map((o) => ({
                id: o.id,
                name: personName(o.first_name, o.last_name, o.profile_nicknames.map((n) => n.nickname)) + (o.is_guest ? ` (${m.session.guestBadge})` : ""),
              }))}
            />
          </div>
        </div>
      ) : (
        !hasLogin && <span className={cls.badge}>{m.admin.neverLoggedIn}</span>
      )}

      <Section title={m.admin.editPerson}>
        <RenameForm profileId={id} firstName={p.first_name} lastName={p.last_name} />
      </Section>

      <Section title={m.admin.displayName}>
        <DisplayNameForm profileId={id} value={p.display_name} />
        <p className="text-xs text-muted">{m.admin.displayNameHelp}</p>
      </Section>

      <Section title={m.admin.emails}>
        <ul className="space-y-1 text-sm">
          {p.profile_emails.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-2">
              <span className="break-all">{e.email}</span>
              {e.pending ? (
                <>
                  <span className={cls.badge}>{m.admin.pending}</span>
                  <ReviewEmail emailId={e.id} />
                </>
              ) : (
                <span className={cls.badge}>{e.verified ? m.profile.verified : m.profile.notVerified}</span>
              )}
              <RemoveButton action={removeContact.bind(null, id, "email", e.id)} confirmText={fmt(m.admin.confirmRemove, { name: e.email })} />
              <SharingPicker profileId={id} kind="email" id={e.id} groups={personGroups} shared={e.shared_with} />
            </li>
          ))}
        </ul>
        <InlineAdd action={addContact.bind(null, null, id, "email")} placeholder={m.admin.addEmail} type="email" />
      </Section>

      <Section title={m.admin.phones}>
        <ul className="space-y-1 text-sm">
          {p.profile_phones.map((ph) => (
            <li key={ph.id} className="flex flex-wrap items-center gap-2">
              {ph.phone}
              <RemoveButton action={removeContact.bind(null, id, "phone", ph.id)} />
              <SharingPicker profileId={id} kind="phone" id={ph.id} groups={personGroups} shared={ph.shared_with} />
            </li>
          ))}
        </ul>
        <InlineAdd action={addContact.bind(null, null, id, "phone")} placeholder={m.admin.addPhone} type="tel" />
      </Section>

      <Section title={m.admin.nicknames}>
        <ul className="flex flex-wrap gap-1 text-sm">
          {p.profile_nicknames.map((n) => (
            <li key={n.id} className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5">
              {n.nickname}
              <span className="text-xs text-muted">
                ({n.group ? fmt(m.profile.groupOnly, { group: n.group.name }) : m.admin.globalNickname})
              </span>
              <RemoveButton action={removeNickname.bind(null, n.group?.id ?? null, id, n.id)} />
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">{m.admin.nicknamesHelp}</p>
        <InlineAdd action={addNickname.bind(null, null, id)} placeholder={m.admin.addNickname} />
      </Section>

      <Section title={m.admin.groupsOf}>
        <ul className="space-y-1 text-sm">
          {p.group_members.map((g) =>
            g.group ? (
              <li key={g.group.id} className="flex items-center gap-2">
                <Link href={`/admin/groups/${g.group.id}`} className="hover:underline">{g.group.name}</Link>
                {g.role === "admin" && <span className={cls.badge}>{m.admin.roleAdmin}</span>}
                <RemoveButton
                  action={removeMember.bind(null, g.group.id, id)}
                  confirmText={fmt(m.admin.confirmRemove, { name: `${name} (${g.group.name})` })}
                />
              </li>
            ) : null,
          )}
          {p.group_members.length === 0 && <li className={cls.muted}>{m.admin.noGroup}</li>}
        </ul>
        <AddToGroupForm profileId={id} groups={(allGroups ?? []).filter((g) => !memberOf.has(g.id))} />
      </Section>

      {!isMe && (
        <Section title={m.admin.deletePerson}>
          <RemoveButton
            action={deletePerson.bind(null, id)}
            label={m.admin.deletePerson}
            confirmText={fmt(m.admin.confirmDeletePerson, { name })}
          />
        </Section>
      )}
    </Page>
  );
}
