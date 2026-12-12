import { cls } from "@/components/ui";
import { fmt, type Locale, type Messages } from "@/i18n/messages";
import { formatSessionTime } from "@/lib/format";
import type { createClient } from "@/lib/supabase/server";

const SHOWN = 30;

/** Who opened, downloaded, copied, shared or saved which ticket, newest first (hosts, RLS). */
export async function AccessLog({
  supabase,
  sessionId,
  m,
  locale,
}: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  sessionId: string;
  m: Messages;
  locale: Locale;
}) {
  const { data } = await supabase
    .from("access_log")
    .select("id, action, created_at, profile_id, ticket:tickets(seat_row, seat_number)")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: false })
    .limit(300);
  const rows = data ?? [];
  if (!rows.length) return <p className={cls.muted}>{m.accessLog.empty}</p>;

  const ids = [...new Set(rows.flatMap((r) => (r.profile_id ? [r.profile_id] : [])))];
  const { data: names } = ids.length ? await supabase.rpc("display_names", { p_profile_ids: ids }) : { data: [] };
  const nameOf = new Map((names ?? []).map((n) => [n.profile_id, n.name]));

  const item = (r: (typeof rows)[number]) => (
    <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-1.5">
      <span>
        <span className="font-medium">{(r.profile_id && nameOf.get(r.profile_id)) || "?"}</span>{" "}
        {m.accessLog[r.action as keyof Messages["accessLog"]] ?? r.action}{" "}
        <span className="font-medium">{r.ticket ? `${r.ticket.seat_row}${r.ticket.seat_number}` : "—"}</span>
      </span>
      <span className="text-xs text-muted">{formatSessionTime(new Date(r.created_at), null, locale)}</span>
    </li>
  );

  return (
    <div className="space-y-2 text-sm">
      <ul className="divide-y divide-border rounded-md border border-border">{rows.slice(0, SHOWN).map(item)}</ul>
      {rows.length > SHOWN && (
        <details>
          <summary className="text-muted">{fmt(m.accessLog.more, { n: rows.length - SHOWN })}</summary>
          <ul className="mt-2 divide-y divide-border rounded-md border border-border">{rows.slice(SHOWN).map(item)}</ul>
        </details>
      )}
    </div>
  );
}
