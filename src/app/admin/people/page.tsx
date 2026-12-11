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
      "id, first_name, last_name, is_guest, profile_emails!profile_emails_profile_id_fkey(email), profile_nicknames(nickname), group_members(group:groups(name))",
    )
    .order("first_name")
    .order("last_name");

  const people = (data ?? []).filter((p) => {
    if (!query) return true;
    const hay = [
      `${p.first_name} ${p.last_name}`,
      ...p.profile_emails.map((e) => e.email),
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
          <ul className="divide-y divide-border rounded-lg border border-border">
            {people.map((p) => {
              const groups = p.group_members.map((g) => g.group?.name).filter(Boolean);
              return (
                <li key={p.id}>
                  <Link href={`/admin/people/${p.id}`} className="flex flex-wrap items-baseline gap-x-3 px-4 py-2 hover:bg-card">
                    <span className="font-medium">{personName(p.first_name, p.last_name, p.profile_nicknames.map((n) => n.nickname))}</span>
                    {p.is_guest && <span className={cls.badge}>{m.session.guestBadge}</span>}
                    <span className="text-xs text-muted">{groups.length ? groups.join(", ") : m.admin.noGroup}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <AddPersonForm groups={ctx.groups} defaultGroups={[]} allowNone />
      </Section>

      <Section title={m.admin.importCsv}>
        <CsvImport groups={ctx.groups} defaultGroups={[]} allowNone />
      </Section>
    </Page>
  );
}
