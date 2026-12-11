import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Page, Section, cls } from "@/components/ui";
import { fmt } from "@/i18n/messages";
import { getLocale, getMessages } from "@/i18n/server";
import { getCurrentUser } from "@/lib/auth";
import { formatPrice, formatSessionTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { compareRows } from "@/lib/tickets/group";
import { RemoveButton, SelectAdd } from "../../../admin/admin-forms";
import { addHost, deleteSession, linkSessionGroup, removeHost, setSessionGroup } from "../../actions";
import { NOS_FILMS_URL } from "../../nos-url";
import { SessionSettingsForm } from "../../session-forms";
import { TicketUpload } from "../../ticket-upload";

export default async function ManageSessionPage({ params }: PageProps<"/sessions/[id]/manage">) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=/sessions/${id}/manage`);
  const supabase = await createClient();
  const { data: host } = await supabase.rpc("is_host", { p_session_id: id });
  if (!host) notFound();

  const [m, locale, { data: s }] = await Promise.all([
    getMessages(),
    getLocale(),
    supabase.from("sessions").select("*").eq("id", id).maybeSingle(),
  ]);
  if (!s) notFound();

  const [linked, allowed, hosts, tickets] = await Promise.all([
    supabase.from("session_groups").select("group:groups(id, name)").eq("session_id", id),
    supabase.rpc("my_session_groups"),
    supabase.from("session_hosts").select("profile:profiles(id, first_name, last_name)").eq("session_id", id),
    supabase
      .from("tickets")
      .select("id, seat_row, seat_number, ticket_type, pdf_path, png_path, ticket_prices(price_cents)")
      .eq("session_id", id),
  ]);
  const groups = (linked.data ?? []).flatMap((r) => (r.group ? [r.group] : []));
  const hostList = (hosts.data ?? []).flatMap((r) => (r.profile ? [r.profile] : []));
  const seats = [...(tickets.data ?? [])].sort(
    (a, b) => compareRows(a.seat_row, b.seat_row) || a.seat_number - b.seat_number,
  );
  const missingFiles = seats.some((t) => !t.pdf_path || !t.png_path);
  const total = seats.reduce((sum, t) => sum + (t.ticket_prices?.price_cents ?? 0), 0);

  // Possible extra hosts: members of the session's groups who aren't hosts yet.
  const { data: members } = groups.length
    ? await supabase
        .from("group_members")
        .select("profile:profiles(id, first_name, last_name)")
        .in("group_id", groups.map((g) => g.id))
    : { data: [] };
  const hostIds = new Set(hostList.map((h) => h.id));
  const candidates = new Map<string, string>();
  for (const r of members ?? []) {
    if (r.profile && !hostIds.has(r.profile.id)) candidates.set(r.profile.id, `${r.profile.first_name} ${r.profile.last_name}`);
  }
  const startsAt = new Date(s.starts_at);
  const endsAt = s.ends_at ? new Date(s.ends_at) : null;

  return (
    <Page title={s.film_title} back={<Link href="/" className="text-sm text-muted hover:underline">← {m.nav.home}</Link>}>
      <Section title={m.session.details}>
        <div className={`${cls.card} space-y-1`}>
          {s.film_format && <p className={cls.muted}>{s.film_format}</p>}
          <p>{s.cinema}{s.room ? ` · ${s.room}` : ""}</p>
          <p className="font-medium">{formatSessionTime(startsAt, endsAt, locale)}</p>
          <a href={s.nos_url ?? NOS_FILMS_URL} target="_blank" rel="noreferrer" className="text-sm underline">
            {m.session.buyMore} ↗
          </a>
        </div>
      </Section>

      <Section title={`${fmt(m.session.seatsCount, { n: seats.length })} · ${formatPrice(total, locale)}`}>
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th className="py-1 pr-2">{m.session.seat}</th>
              <th className="py-1 pr-2">{m.session.type}</th>
              <th className="py-1 pr-2 text-right">{m.session.price}</th>
              <th className="py-1 text-right">{m.session.files}</th>
            </tr>
          </thead>
          <tbody>
            {seats.map((t) => (
              <tr key={t.id} className="border-t border-border">
                <td className="py-1 pr-2 font-medium">{t.seat_row}{t.seat_number}</td>
                <td className="py-1 pr-2">{t.ticket_type}</td>
                <td className="py-1 pr-2 text-right">
                  {t.ticket_prices ? formatPrice(t.ticket_prices.price_cents, locale) : ""}
                </td>
                <td className={`py-1 text-right ${t.pdf_path && t.png_path ? "text-muted" : "text-red-600 dark:text-red-400"}`}>
                  {t.pdf_path && t.png_path ? m.session.filesOk : m.session.filesMissing}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {missingFiles && <p className="text-sm text-red-600 dark:text-red-400">{m.session.filesMissingHelp}</p>}
      </Section>

      <Section title={m.session.addMore}>
        <TicketUpload
          groups={[]}
          target={{ id: s.id, cinema: s.cinema, film_title: s.film_title, starts_at: s.starts_at }}
        />
      </Section>

      <Section title={m.admin.settings}>
        <SessionSettingsForm
          sessionId={id}
          initial={{
            nos_url: s.nos_url ?? "",
            public_visibility: s.public_visibility,
            group_visibility: s.group_visibility,
            attendee_visibility: s.attendee_visibility,
            contacts_visible_to_attendees: s.contacts_visible_to_attendees,
            keep_files: s.keep_files,
          }}
        />
      </Section>

      <Section title={m.session.groups} help={m.session.groupsHelp}>
        <ul className="space-y-1 text-sm">
          {groups.map((g) => (
            <li key={g.id} className="flex items-center gap-2">
              {g.name}
              <RemoveButton action={setSessionGroup.bind(null, id, g.id, false)} />
            </li>
          ))}
        </ul>
        <SelectAdd
          options={(allowed.data ?? []).filter((g) => !groups.some((x) => x.id === g.id)).map((g) => ({ id: g.id, name: g.name }))}
          action={linkSessionGroup.bind(null, id)}
          label={m.session.addGroup}
        />
      </Section>

      <Section title={m.session.coHosts} help={m.session.coHostsHelp}>
        <ul className="space-y-1 text-sm">
          {hostList.map((h) => (
            <li key={h.id} className="flex items-center gap-2">
              {h.first_name} {h.last_name}
              {h.id !== user.profile?.id && <RemoveButton action={removeHost.bind(null, id, h.id)} />}
            </li>
          ))}
        </ul>
        <SelectAdd
          options={[...candidates].map(([pid, name]) => ({ id: pid, name })).sort((a, b) => a.name.localeCompare(b.name, "pt"))}
          action={addHost.bind(null, id)}
          label={m.session.addCoHost}
        />
      </Section>

      <Section title={m.session.deleteSession}>
        <RemoveButton
          action={deleteSession.bind(null, id)}
          label={m.session.deleteSession}
          confirmText={m.session.confirmDelete}
        />
      </Section>
    </Page>
  );
}
