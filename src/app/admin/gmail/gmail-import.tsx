"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Feedback, cls } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/messages";
import { DEFAULT_GMAIL_QUERY, GmailError, messagePdfs, requestGmailToken, searchMessages } from "@/lib/gmail";
import { createClient } from "@/lib/supabase/client";
import { selectionLabel } from "@/lib/tickets/group";
import { readTicketPdfs, saveTickets, type ScreeningTickets } from "../../sessions/save-tickets";
import { SessionTime } from "@/components/session-time";

type Status = "new" | "join" | "done" | "hidden";
interface Row {
  key: string;
  prep: ScreeningTickets;
  status: Status;
  /** Existing session the tickets go into (join) or already are in (done). */
  targetId: string | null;
  selected: boolean;
  result?: { ok: true; id: string } | { ok: false };
}

const GROUPS_KEY = "gmail-import-groups";
const nowMs = () => Date.now();
const isOver = (p: ScreeningTickets) => (p.endsAt ?? p.startsAt).getTime() < nowMs();

/** Runs `run` over items, `size` at a time; the first error stops every worker. */
async function pool<T>(items: T[], size: number, run: (item: T) => Promise<void>) {
  const queue = [...items];
  let failed = false;
  await Promise.all(Array.from({ length: Math.min(size, queue.length) }, async () => {
    while (queue.length && !failed) {
      try {
        await run(queue.shift()!);
      } catch (e) {
        failed = true;
        throw e;
      }
    }
  }));
}

/** Gmail answers 429 (too many requests) or 5xx now and then: wait and try again. */
async function withRetry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const retry = e instanceof GmailError && (e.status === 429 || e.status >= 500);
      if (!retry || i >= tries - 1) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
}

/** Site-admin tool: find NOS ticket emails in Gmail and turn them into sessions. */
export function GmailImport({ clientId, groups }: { clientId: string; groups: { id: string; name: string }[] }) {
  const { m, locale } = useI18n();
  const t = m.gmail;
  const [token, setToken] = useState<string | null>(null);
  const [query, setQuery] = useState(DEFAULT_GMAIL_QUERY);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [summary, setSummary] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [groupIds, setGroupIds] = useState<string[]>([]);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(GROUPS_KEY) ?? "[]") as string[];
      const valid = saved.filter((id) => groups.some((g) => g.id === id));
      if (valid.length) setGroupIds(valid); // eslint-disable-line react-hooks/set-state-in-effect -- reading localStorage after mount
    } catch {}
  }, [groups]);

  const fail = (e: unknown) => {
    console.warn("gmail import", e);
    if (e instanceof GmailError && e.status === 401) {
      setToken(null);
      setError(t.expired);
    } else setError(t.error);
  };

  async function connect() {
    setError("");
    try {
      setToken(await requestGmailToken(clientId));
    } catch (e) {
      console.warn("gmail token", e);
      setError(t.denied);
    }
  }

  async function scan() {
    if (!token) return;
    setError("");
    setSummary("");
    setRows(null);
    const supabase = createClient();
    try {
      setBusy(t.searching);
      const ids = await searchMessages(token, query.trim() || DEFAULT_GMAIL_QUERY);
      const known = new Set<string>();
      for (let i = 0; i < ids.length; i += 200) {
        const { data } = await supabase.rpc("imported_gmail_messages", { p_ids: ids.slice(i, i + 200) });
        (data ?? []).forEach((id) => known.add(id));
      }
      const todo = ids.filter((id) => !known.has(id));

      const inputs: { name: string; bytes: Uint8Array; gmailMessageId: string }[] = [];
      let done = 0;
      let unread = 0;
      setBusy(fmt(t.downloading, { done, total: todo.length }));
      await pool(todo, 3, async (id) => {
        try {
          for (const pdf of await withRetry(() => messagePdfs(token, id))) inputs.push({ ...pdf, gmailMessageId: id });
        } catch (e) {
          if (e instanceof GmailError && e.status === 401) throw e; // token expired: stop
          console.warn("gmail message skipped", id, e);
          unread++; // one bad email doesn't stop the rest; it's tried again next search
        }
        setBusy(fmt(t.downloading, { done: ++done, total: todo.length }));
      });

      setBusy(t.reading);
      const { screenings } = await readTicketPdfs(inputs);
      const out: Row[] = [];
      for (const prep of screenings) {
        const codes = prep.tickets.map((x) => x.uuid).filter((u): u is string => !!u);
        const { data: found } = codes.length ? await supabase.rpc("find_tickets", { p_uuids: codes }) : { data: [] };
        const hidden = (found ?? []).some((f) => !f.session_id);
        const inSession = (found ?? []).find((f) => f.session_id)?.session_id ?? null;
        let status: Status = "new";
        let targetId: string | null = inSession;
        if (hidden) status = "hidden";
        else if (inSession) status = (found ?? []).length === codes.length ? "done" : "join";
        else {
          // Someone else's tickets for the same screening: same outing, same session.
          const { data: same } = await supabase
            .from("sessions")
            .select("id")
            .eq("cinema", prep.screening.cinema)
            .eq("film_title", prep.screening.title)
            .eq("starts_at", prep.startsAt.toISOString())
            .limit(1);
          if (same?.[0]) {
            status = "join";
            targetId = same[0].id;
          }
        }
        out.push({ key: `${prep.screening.cinema}|${prep.startsAt.toISOString()}|${prep.screening.title}`, prep, status, targetId, selected: status === "new" || status === "join" });
      }
      out.sort((a, b) => b.prep.startsAt.getTime() - a.prep.startsAt.getTime());
      setRows(out);
      setSummary(
        (out.some((r) => r.selected)
          ? fmt(t.found, { emails: todo.length, sessions: out.length, skipped: known.size })
          : t.nothing) + (unread ? ` ${fmt(t.unread, { n: unread })}` : ""),
      );
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  }

  async function runImport() {
    if (!rows) return;
    const chosen = rows.filter((r) => r.selected && !r.result?.ok);
    if (chosen.some((r) => r.status === "new") && !groupIds.length) return setError(m.session.pickGroup);
    setError("");
    localStorage.setItem(GROUPS_KEY, JSON.stringify(groupIds));
    const supabase = createClient();
    let done = 0;
    let ok = 0;
    for (const r of chosen) {
      setBusy(fmt(t.importing, { done, total: chosen.length }));
      let result: Row["result"];
      try {
        const id = await saveTickets(supabase, r.prep, {
          sessionId: r.status === "join" ? r.targetId : null,
          create: { groupIds },
          keepFiles: !isOver(r.prep),
        });
        result = { ok: true, id };
        ok++;
      } catch (e) {
        console.warn("import failed", r.key, e);
        result = { ok: false };
      }
      done++;
      setRows((list) => list!.map((x) => (x.key === r.key ? { ...x, result, selected: !result.ok } : x)));
    }
    setBusy("");
    setSummary(fmt(t.done, { ok, failed: chosen.length - ok }));
  }

  const selectable = (r: Row) => (r.status === "new" || r.status === "join") && !r.result?.ok;
  const count = rows?.filter((r) => r.selected && selectable(r)).length ?? 0;
  const statusText: Record<Status, string> = { new: t.statusNew, join: t.statusJoin, done: t.statusDone, hidden: t.statusHidden };

  return (
    <div className="space-y-4">
      {!token ? (
        <button className={cls.button} onClick={() => void connect()}>{t.connect}</button>
      ) : (
        <div className="space-y-2">
          <p className={cls.muted}>{t.connected}</p>
          <label className={cls.label}>
            <span>{t.query}</span>
            <input className={cls.input} value={query} onChange={(e) => setQuery(e.target.value)} disabled={!!busy} />
            <span className="block text-xs text-muted">{t.queryHelp}</span>
          </label>
          <button className={cls.button} disabled={!!busy} onClick={() => void scan()}>{t.search}</button>
        </div>
      )}

      {busy && <p className="text-sm text-muted" aria-live="polite">{busy}</p>}
      {summary && <p className="text-sm">{summary}</p>}
      <Feedback error={error} />

      {rows && rows.length > 0 && (
        <div className="space-y-3">
          <div className="flex gap-3 text-sm">
            <button type="button" className="underline" onClick={() => setRows(rows.map((r) => ({ ...r, selected: selectable(r) })))}>{t.selectAll}</button>
            <button type="button" className="underline" onClick={() => setRows(rows.map((r) => ({ ...r, selected: false })))}>{t.selectNone}</button>
          </div>
          <ul className="divide-y divide-border rounded-md border border-border">
            {rows.map((r) => {
              const p = r.prep;
              const seats = selectionLabel(p.tickets.map((x) => ({ row: x.row, seat: x.seat })));
              const link = r.result?.ok ? r.result.id : r.status !== "new" ? r.targetId : null;
              return (
                <li key={r.key} className="flex items-start gap-3 px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    aria-label={p.screening.title}
                    checked={r.selected && selectable(r)}
                    disabled={!selectable(r) || !!busy}
                    onChange={(e) => setRows(rows.map((x) => (x.key === r.key ? { ...x, selected: e.target.checked } : x)))}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {link ? <Link href={`/sessions/${link}`} className="hover:underline">{p.screening.title}</Link> : p.screening.title}
                    </p>
                    <SessionTime startsAt={p.startsAt} endsAt={p.endsAt} locale={locale} className="text-muted" />
                    <p className="text-muted">
                      {p.screening.cinema}
                      {isOver(p) ? ` · ${t.past}` : ""}
                    </p>
                    <p className="text-muted">
                      {fmt(t.seats, { n: p.tickets.length })}: {seats}
                    </p>
                    <p className={r.result ? (r.result.ok ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400") : "text-xs text-muted"}>
                      {r.result ? (r.result.ok ? t.imported : t.failed) : statusText[r.status]}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>

          {rows.some((r) => r.selected && r.status === "new" && !r.result?.ok) && (
            <fieldset className="space-y-1 text-sm">
              <legend className="font-medium">{t.groups}</legend>
              {groups.map((g) => (
                <label key={g.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={groupIds.includes(g.id)}
                    onChange={(e) => setGroupIds((ids) => (e.target.checked ? [...ids, g.id] : ids.filter((x) => x !== g.id)))}
                  />
                  {g.name}
                </label>
              ))}
            </fieldset>
          )}

          {count > 0 && (
            <button className={cls.button} disabled={!!busy} onClick={() => void runImport()}>
              {fmt(t.importButton, { n: count })}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
