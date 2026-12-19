import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Page, Section, cls } from "@/components/ui";
import { fmt } from "@/i18n/messages";
import { getLocale, getMessages } from "@/i18n/server";
import { getCurrentUser } from "@/lib/auth";
import { formatPrice } from "@/lib/format";
import { effectivePrices } from "@/lib/prices";
import { createClient } from "@/lib/supabase/server";
import { type Candidate, normalizeName, personName } from "@/lib/match-names";
import { compareRows } from "@/lib/tickets/group";
import { RemoveButton, SelectAdd } from "../../../admin/admin-forms";
import { addHost, deleteSession, linkSessionGroup, removeHost, setSessionGroup } from "../../actions";
import { NOS_FILMS_URL } from "../../nos-url";
import { SessionSettingsForm } from "../../session-forms";
import { GuestActions, ListEditor, SeatSwap } from "../../session-list";
import { PosterPicker } from "../../poster-picker";
import { TicketUpload } from "../../ticket-upload";
import { BuyerSelect } from "../../../payments/pay-tools";
import { AccessLog } from "./access-log";
import { SessionTime } from "@/components/session-time";

export default async function ManageSessionPage({ params, searchParams }: PageProps<"/sessions/[id]/manage">) {
  const { id } = await params;
  // Where the session page was opened from (history or a group), kept for its back link.
  const from = (await searchParams).from;
  const fromQuery = typeof from === "string" && /^(history|sessions|group-[0-9a-f-]{36})$/i.test(from) ? `?from=${from}` : "";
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

  const [linked, allowed, hosts, tickets, attendeeRows, adminOf] = await Promise.all([
    supabase.from("session_groups").select("group:groups(id, name)").eq("session_id", id),
    supabase.rpc("my_session_groups"),
    supabase.from("session_hosts").select("profile:profiles(id, first_name, last_name)").eq("session_id", id),
    supabase
      .from("tickets")
      .select("id, seat_row, seat_number, ticket_type, pdf_path, png_path, attendee_id, buyer_id, ticket_prices(price_cents), source_file:source_files(uploaded_by)")
      .eq("session_id", id),
    supabase
      .from("attendees")
      .select("id, raw_name, profile_id, position, profile:profiles!attendees_profile_id_fkey(id, first_name, last_name, is_guest, display_name)")
      .eq("session_id", id)
      .order("position"),
    supabase.rpc("my_admin_groups"),
  ]);
  const groups = (linked.data ?? []).flatMap((r) => (r.group ? [r.group] : []));
  const hostList = (hosts.data ?? []).flatMap((r) => (r.profile ? [r.profile] : []));
  const seats = [...(tickets.data ?? [])].sort(
    (a, b) => compareRows(a.seat_row, b.seat_row) || a.seat_number - b.seat_number,
  );
  const missingFiles = seats.some((t) => !t.pdf_path || !t.png_path);
  // 1=2 card tickets: NOS prints the full price on each; a pair costs one.
  const prices = effectivePrices(
    seats.map((t) => ({ id: t.id, ticketType: t.ticket_type, priceCents: t.ticket_prices?.price_cents ?? null, buyer: t.buyer_id ?? t.source_file?.uploaded_by ?? null })),
  );
  const total = seats.reduce((sum, t) => sum + (prices.get(t.id) ?? 0), 0);

  // Possible extra hosts: members of the session's groups who aren't hosts yet.
  const { data: members } = groups.length
    ? await supabase
        .from("group_members")
        .select("profile:profiles(id, first_name, last_name, is_guest, display_name)")
        .in("group_id", groups.map((g) => g.id))
    : { data: [] };
  const hostIds = new Set(hostList.map((h) => h.id));
  // Who may have bought seats: hosts and people on the list.
  const buyerOptions = [
    ...new Map(
      [
        ...hostList.map((h) => ({ id: h.id, label: `${h.first_name} ${h.last_name}`.trim() })),
        ...(attendeeRows.data ?? []).flatMap((a) =>
          a.profile && !a.profile.is_guest ? [{ id: a.profile.id, label: a.profile.display_name || `${a.profile.first_name} ${a.profile.last_name}`.trim() }] : [],
        ),
      ].map((p) => [p.id, p]),
    ).values(),
  ].sort((a, b) => a.label.localeCompare(b.label));

  // The list: who can be matched (members of the session's groups + people already on it).
  const attendees = attendeeRows.data ?? [];
  const pool = new Map<string, { first_name: string; last_name: string; is_guest: boolean; display_name: string | null }>();
  for (const r of members ?? []) if (r.profile) pool.set(r.profile.id, r.profile);
  for (const a of attendees) if (a.profile) pool.set(a.profile.id, a.profile);
  const { data: nicknameRows } = pool.size
    ? await supabase
        .from("profile_nicknames")
        .select("profile_id, nickname, group_id")
        .in("profile_id", [...pool.keys()])
        .order("created_at")
    : { data: [] };
  const linkedIds = new Set(groups.map((g) => g.id));
  const listCandidates: Candidate[] = [...pool].map(([pid, p]) => ({
    id: pid,
    firstName: p.first_name,
    lastName: p.last_name,
    isGuest: p.is_guest,
    // The display name counts as a nickname; then the session's groups' nicknames, then global.
    nicknames: [...new Set([
      ...(p.display_name ? [p.display_name] : []),
      ...[
        ...(nicknameRows ?? []).filter((n) => n.profile_id === pid && n.group_id && linkedIds.has(n.group_id)),
        ...(nicknameRows ?? []).filter((n) => n.profile_id === pid && !n.group_id),
      ].map((n) => n.nickname),
    ])],
  }));
  const previous = Object.fromEntries(attendees.map((a) => [normalizeName(a.raw_name), a.profile_id ?? "guest"]));
  const attendeeById = new Map(attendees.map((a) => [a.id, a]));
  const candidateById = new Map(listCandidates.map((c) => [c.id, c]));
  const personOf = (attendeeId: string | null) => {
    const a = attendeeId ? attendeeById.get(attendeeId) : null;
    if (!a) return null;
    return {
      ...a,
      isGuest: !a.profile || a.profile.is_guest,
      label: a.profile ? personName(a.profile.first_name, a.profile.last_name, candidateById.get(a.profile.id)?.nicknames) : a.raw_name,
    };
  };
  // Guest actions are for admins of the session's groups (the database checks the details).
  const canManageGuests = user.isSiteAdmin || (adminOf.data ?? []).some((g) => linkedIds.has(g.id));
  const mergeOptions = listCandidates
    .map((c) => ({ id: c.id, name: personName(c.firstName, c.lastName, c.nicknames) + (c.isGuest ? ` (${m.session.guestBadge})` : "") }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt"));
  const candidates = new Map<string, string>();
  for (const r of members ?? []) {
    if (r.profile && !hostIds.has(r.profile.id)) candidates.set(r.profile.id, `${r.profile.first_name} ${r.profile.last_name}`);
  }
  const startsAt = new Date(s.starts_at);
  const endsAt = s.ends_at ? new Date(s.ends_at) : null;

  return (
    <Page title={s.film_title} back={<Link href={`/sessions/${id}${fromQuery}`} className="text-sm text-muted hover:underline">← {m.session.backToSession}</Link>}>
      <Section title={m.session.details}>
        <div className={`${cls.card} space-y-1`}>
          {s.film_format && <p className={cls.muted}>{s.film_format}</p>}
          <p>{s.cinema}{s.room ? ` · ${s.room}` : ""}</p>
          <SessionTime startsAt={startsAt} endsAt={endsAt} locale={locale} className="font-medium" />
          <a href={s.nos_url ?? NOS_FILMS_URL} target="_blank" rel="noreferrer" className="text-sm underline">
            {m.session.buyMore} ↗
          </a>
        </div>
      </Section>

      <Section title={m.poster.title} help={m.poster.help}>
        <PosterPicker sessionId={id} title={s.film_title} current={s.poster_url} />
      </Section>

      <Section title={`${fmt(m.session.seatsCount, { n: seats.length })} · ${formatPrice(total, locale)}`}>
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th className="py-1 pr-2">{m.session.seat}</th>
              <th className="py-1 pr-2">{m.session.person}</th>
              <th className="py-1 pr-2">{m.session.type}</th>
              <th className="py-1 pr-2 text-right">{m.session.price}</th>
              <th className="py-1 text-right">{m.session.files}</th>
            </tr>
          </thead>
          <tbody>
            {seats.map((t) => {
              const who = personOf(t.attendee_id);
              return (
              <tr key={t.id} className="border-t border-border align-top">
                <td className="py-1 pr-2 font-medium">{t.seat_row}{t.seat_number}</td>
                <td className="py-1 pr-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {who ? <span>{who.label}</span> : <span className="text-muted italic">{m.session.free}</span>}
                    {who?.isGuest && <span className={cls.badge}>{m.session.guestBadge}</span>}
                    {seats.length > 1 && (who || attendees.length > 0) && (
                      <SeatSwap
                        sessionId={id}
                        ticketId={t.id}
                        others={seats
                          .filter((o) => o.id !== t.id && (who || o.attendee_id))
                          .map((o) => ({
                            id: o.id,
                            label: `${o.seat_row}${o.seat_number} · ${personOf(o.attendee_id)?.label ?? m.session.free}`,
                          }))}
                      />
                    )}
                  </div>
                  {who?.isGuest && who.profile_id && canManageGuests && (
                    <GuestActions
                      guestId={who.profile_id}
                      name={who.label}
                      mergeOptions={mergeOptions.filter((o) => o.id !== who.profile_id)}
                    />
                  )}
                </td>
                <td className="py-1 pr-2">
                  {t.ticket_type}
                  <BuyerSelect
                    sessionId={id}
                    ticketId={t.id}
                    value={t.buyer_id}
                    uploaderName={(t.source_file?.uploaded_by && buyerOptions.find((p) => p.id === t.source_file?.uploaded_by)?.label) || "?"}
                    people={buyerOptions}
                  />
                </td>
                <td className="py-1 pr-2 text-right">
                  {prices.get(t.id) != null ? formatPrice(prices.get(t.id)!, locale) : ""}
                </td>
                <td className={`py-1 text-right ${t.pdf_path && t.png_path ? "text-muted" : "text-red-600 dark:text-red-400"}`}>
                  {t.pdf_path && t.png_path ? m.session.filesOk : m.session.filesMissing}
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
        {missingFiles && <p className="text-sm text-red-600 dark:text-red-400">{m.session.filesMissingHelp}</p>}
      </Section>

      <Section title={m.session.listTitle} help={m.session.listHelp}>
        <ListEditor
          key={attendees.map((a) => `${a.id}:${a.profile_id}`).join(",")}
          sessionId={id}
          initialText={attendees.map((a) => a.raw_name).join("\n")}
          candidates={listCandidates}
          previous={previous}
          seatCount={seats.length}
        />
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

      <Section title={m.accessLog.title} help={m.accessLog.help}>
        <AccessLog supabase={supabase} sessionId={id} m={m} locale={locale} />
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
