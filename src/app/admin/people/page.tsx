import Link from "next/link";
import { Page, Section, cls } from "@/components/ui";
import { getMessages } from "@/i18n/server";
import { requireSiteAdmin } from "@/lib/admin";
import { normalize } from "@/lib/people-csv";
import { personName } from "@/lib/match-names";
import { createClient } from "@/lib/supabase/server";
import { AddPersonForm, CsvImport } from "../admin-forms";

export default async function PeopleAdminPage({ searchParams }: PageProps<"/admin/people">) {
  const ctx = await requireSiteAdmin("/admin/people");
  const { q } = await searchParams;
  const query = normalize(typeof q === "string" ? q : "");
  const m = await getMessages();
  const supabase = await createClient();

  const { data } = await supabase
    .from("profiles")
    .select(
      "id, first_name, last_name, is_guest, display_name, profile_emails!profile_emails_profile_id_fkey(email), profile_nicknames(nickname, created_at), group_members(group:groups(name))",
    )
    .order("first_name")
    .order("last_name");

  const people = (data ?? []).filter((p) => {
    if (!query) return true;
    const hay = [
      `${p.first_name} ${p.last_name}`,
      ...p.profile_emails.map((e) => e.email),
      p.display_name ?? "",
      ...p.profile_nicknames.map((n) => n.nickname),
    ];
    return hay.some((h) => normalize(h).includes(query));
  });

  return (
    <Page
      title={m.admin.people}
      back={<Link href="/admin" className="text-sm text-muted hover:underline">← {m.admin.title}</Link>}
    >
      <p className={cls.muted}>{m.admin.peopleHelp}</p>

      <form className="flex gap-2" action="/admin/people">
        <input
          name="q"
          defaultValue={typeof q === "string" ? q : ""}
          className={cls.input}
          placeholder={m.admin.search}
          aria-label={m.admin.search}
          type="search"
        />
        <button className={cls.button}>{m.admin.search}</button>
      </form>

      <Section title={`${m.admin.people} (${people.length})`}>
        {people.length === 0 ? (
          <p className={cls.muted}>{m.admin.noPeople}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-card text-xs text-muted">
                <tr>
                  <th className="px-3 py-2">{m.admin.personName}</th>
                  <th className="px-3 py-2">{m.admin.displayName}</th>
                  <th className="px-3 py-2">{m.admin.nicknames}</th>
                  <th className="px-3 py-2">{m.admin.groupsOf}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {people.map((p) => {
                  const groups = p.group_members.map((g) => g.group?.name).filter(Boolean);
                  const nicks = [...p.profile_nicknames].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((n) => n.nickname);
                  return (
                    // The whole row opens the person (the link stretches over it).
                    <tr key={p.id} className="relative align-top hover:bg-card">
                      <td className="px-3 py-2">
                        <Link href={`/admin/people/${p.id}`} className="font-medium after:absolute after:inset-0 after:content-['']">
                          {personName(p.first_name, p.last_name, nicks)}
                        </Link>
                        {p.is_guest && <span className={`${cls.badge} ml-1`}>{m.session.guestBadge}</span>}
                      </td>
                      <td className="px-3 py-2">{p.display_name ?? <span className="text-muted">—</span>}</td>
                      <td className="px-3 py-2 text-muted">{nicks.join(", ")}</td>
                      <td className="px-3 py-2 text-xs text-muted">{groups.length ? groups.join(", ") : m.admin.noGroup}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <AddPersonForm groups={ctx.groups} defaultGroups={[]} allowNone />
      </Section>

      <Section title={m.admin.importCsv}>
        <CsvImport groups={ctx.groups} defaultGroups={[]} allowNone />
      </Section>
    </Page>
  );
}
