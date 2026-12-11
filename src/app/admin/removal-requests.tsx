import Link from "next/link";
import { Section, cls } from "@/components/ui";
import { fmt } from "@/i18n/messages";
import { getLocale, getMessages } from "@/i18n/server";
import type { AdminContext } from "@/lib/admin";
import { formatDay } from "@/lib/format";
import { personName } from "@/lib/match-names";
import { createClient } from "@/lib/supabase/server";
import { DecideRemoval } from "./admin-forms";

interface Removal {
  id: string;
  kind: string;
  value: string;
  removeItem: boolean;
  createdAt: string;
  person: { id: string; name: string } | null;
  /** Pending groups this list decides for. */
  groups: { id: string; name: string }[];
}

/** Open removal requests waiting for the given groups (RLS: only groups I administer). */
async function load(groupIds: string[] | null): Promise<Removal[]> {
  const supabase = await createClient();
  let query = supabase
    .from("removal_request_groups")
    .select(
      "group_id, group:groups(name), request:removal_requests!inner(id, kind, value, remove_item, created_at, status, profile:profiles(id, first_name, last_name))",
    )
    .eq("status", "pending")
    .eq("request.status", "open");
  if (groupIds) query = query.in("group_id", groupIds);
  const { data } = await query;
  const byId = new Map<string, Removal>();
  for (const row of data ?? []) {
    const r = row.request;
    if (!r) continue;
    const entry =
      byId.get(r.id) ??
      {
        id: r.id,
        kind: r.kind,
        value: r.value,
        removeItem: r.remove_item,
        createdAt: r.created_at,
        person: r.profile ? { id: r.profile.id, name: personName(r.profile.first_name, r.profile.last_name) } : null,
        groups: [],
      };
    entry.groups.push({ id: row.group_id, name: row.group?.name ?? "?" });
    byId.set(r.id, entry);
  }
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * Removal requests for the admin. On a group page: that group's only. On /admin: the groups
 * I administer, and for site admins the rest as a separate "last resort" list.
 */
export async function RemovalRequests({ ctx, groupId }: { ctx: AdminContext; groupId?: string }) {
  const [m, locale] = await Promise.all([getMessages(), getLocale()]);
  const mineIds = groupId ? [groupId] : ctx.isSiteAdmin ? ctx.adminOf : ctx.groups.map((g) => g.id);
  const mine = mineIds.length ? await load(mineIds) : [];
  const others = !groupId && ctx.isSiteAdmin
    ? (await load(null))
        .map((r) => ({ ...r, groups: r.groups.filter((g) => !ctx.adminOf.includes(g.id)) }))
        .filter((r) => r.groups.length)
    : [];
  if (!mine.length && !others.length) return null;

  const item = (r: Removal) => {
    const what = fmt(r.kind === "email" ? m.admin.kindEmail : r.kind === "phone" ? m.admin.kindPhone : m.admin.kindNickname, { value: r.value });
    const groups = r.groups.map((g) => g.name).join(", ");
    return (
      <li key={r.id} className={`${cls.card} space-y-2 text-sm`}>
        <p>
          {r.person && ctx.isSiteAdmin ? (
            <Link href={`/admin/people/${r.person.id}`} className="font-medium hover:underline">{r.person.name}</Link>
          ) : (
            <span className="font-medium">{r.person?.name ?? "?"}</span>
          )}{" "}
          {fmt(r.removeItem ? m.admin.wantsRemove : m.admin.wantsUnshare, { what })}{" "}
          <span className="break-all">({fmt(m.admin.inGroups, { groups })})</span>
        </p>
        <p className="text-xs text-muted">{fmt(m.admin.requestedOn, { date: formatDay(new Date(r.createdAt), locale) })}</p>
        <DecideRemoval requestId={r.id} groupIds={r.groups.map((g) => g.id)} />
      </li>
    );
  };

  return (
    <>
      {mine.length > 0 && (
        <Section title={`${m.admin.removalRequests} (${mine.length})`} help={m.admin.removalRequestsHelp}>
          <ul className="space-y-2">{mine.map(item)}</ul>
        </Section>
      )}
      {others.length > 0 && (
        <Section title={`${m.admin.removalLastResort} (${others.length})`} help={m.admin.removalLastResortHelp}>
          <ul className="space-y-2">{others.map(item)}</ul>
        </Section>
      )}
    </>
  );
}
