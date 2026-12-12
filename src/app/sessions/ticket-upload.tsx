"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Feedback, cls } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/messages";
import { formatPrice, formatSessionTime } from "@/lib/format";
import { effectivePrices } from "@/lib/prices";
import { createClient } from "@/lib/supabase/client";
import { isNosUrl } from "./nos-url";
import { readTicketPdfs, saveTickets, seatKey, type ScreeningTickets } from "./save-tickets";
import { SessionTime } from "@/components/session-time";

interface Target {
  id: string;
  cinema: string;
  film_title: string;
  starts_at: string;
}

type Prepared = ScreeningTickets & {
  alreadyHere: number;
  elsewhere: { id: string; label: string }[];
  hidden: boolean;
  sameScreening: { id: string; label: string }[];
};

/**
 * Upload NOS ticket PDFs: creates a new session (no `target`) or adds to an existing one.
 * The cutting into one PDF + PNG per seat happens here, in the browser.
 */
export function TicketUpload({ groups, target }: { groups: { id: string; name: string }[]; target?: Target }) {
  const { m, locale } = useI18n();
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [prep, setPrep] = useState<Prepared | null>(null);
  const [joinExisting, setJoinExisting] = useState<string | null>(null);
  const [groupIds, setGroupIds] = useState<string[]>(groups.length === 1 ? [groups[0].id] : []);
  const [nosUrl, setNosUrl] = useState("");
  const [error, setError] = useState("");

  async function onFiles(list: File[]) {
    if (!list.length) return;
    setErrors([]);
    setError("");
    setPrep(null);
    setBusy(m.session.reading);
    try {
      const inputs = await Promise.all(list.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
      const { screenings, rejected } = await readTicketPdfs(inputs);
      const errs = rejected.map((file) => fmt(m.session.notNos, { file }));
      setErrors(errs);
      if (!screenings.length) return;
      if (screenings.length > 1) {
        setErrors([...errs, m.session.differentScreenings]);
        return;
      }
      const { files, screening, startsAt, endsAt, tickets } = screenings[0];
      if (
        target &&
        (target.cinema !== screening.cinema ||
          target.film_title !== screening.title ||
          new Date(target.starts_at).getTime() !== startsAt.getTime())
      ) {
        setErrors([...errs, m.session.wrongSession]);
        return;
      }

      // Already uploaded somewhere?
      const supabase = createClient();
      const codes = tickets.map((t) => t.uuid).filter((u): u is string => !!u);
      const { data: found } = codes.length
        ? await supabase.rpc("find_tickets", { p_uuids: codes })
        : { data: [] as { nos_uuid: string; session_id: string | null }[] };
      let alreadyHere = 0;
      let hidden = false;
      const elsewhereIds = new Set<string>();
      for (const f of found ?? []) {
        if (target && f.session_id === target.id) alreadyHere++;
        else if (f.session_id) elsewhereIds.add(f.session_id);
        else hidden = true;
      }

      // Sessions for the same screening that the user can see.
      const label = (s: { film_title: string; starts_at: string; ends_at: string | null }) =>
        `${s.film_title} · ${formatSessionTime(new Date(s.starts_at), s.ends_at ? new Date(s.ends_at) : null, locale)}`;
      let elsewhere: Prepared["elsewhere"] = [];
      if (elsewhereIds.size) {
        const { data } = await supabase.from("sessions").select("id, film_title, starts_at, ends_at").in("id", [...elsewhereIds]);
        elsewhere = (data ?? []).map((s) => ({ id: s.id, label: label(s) }));
      }
      let sameScreening: Prepared["sameScreening"] = [];
      if (!target && !elsewhere.length && !hidden) {
        const { data } = await supabase
          .from("sessions")
          .select("id, film_title, starts_at, ends_at")
          .eq("cinema", screening.cinema)
          .eq("film_title", screening.title)
          .eq("starts_at", startsAt.toISOString());
        const mine = await Promise.all(
          (data ?? []).map(async (s) => ((await supabase.rpc("is_host", { p_session_id: s.id })).data ? s : null)),
        );
        sameScreening = mine.filter((s) => s !== null).map((s) => ({ id: s.id, label: label(s) }));
      }
      setJoinExisting(sameScreening[0]?.id ?? null);
      setPrep({ files, screening, startsAt, endsAt, tickets, alreadyHere, elsewhere, hidden, sameScreening });
    } finally {
      setBusy("");
    }
  }

  async function submit() {
    if (!prep) return;
    const nos = nosUrl.trim();
    if (nos && !isNosUrl(nos)) return setError(m.session.nosLinkInvalid);
    const creating = !target && !joinExisting;
    if (creating && groupIds.length === 0) return setError(m.session.pickGroup);
    setError("");
    const supabase = createClient();
    const total = prep.tickets.length;
    setBusy(fmt(m.session.progress, { done: 0, total }));
    try {
      const sid = await saveTickets(supabase, prep, {
        sessionId: target?.id ?? joinExisting,
        create: { groupIds, nosUrl: nos },
        onProgress: (done) => setBusy(fmt(m.session.progress, { done, total })),
      });
      router.push(`/sessions/${sid}/manage`);
      router.refresh();
    } catch (e) {
      console.warn("upload failed", e);
      setError(
        (e as { code?: string })?.code === "P0409" ? m.session.alreadyElsewhere : m.session.uploadError,
      );
      setBusy("");
    }
  }

  // Everything here is bought by the same person, so 1=2 tickets pair up among themselves.
  const prices = effectivePrices(
    (prep?.tickets ?? []).map((t) => ({ id: seatKey(t), ticketType: t.ticketType, priceCents: t.priceCents, buyer: "me" })),
  );
  const total = prep?.tickets.reduce((sum, t) => sum + (prices.get(seatKey(t)) ?? 0), 0) ?? 0;
  const blocked = !!prep && (prep.elsewhere.length > 0 || prep.hidden);

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <label className={`${cls.button} ${busy ? "pointer-events-none opacity-50" : ""}`}>
          {m.session.pickPdfs}
          <input
            type="file"
            accept="application/pdf,.pdf"
            multiple
            className="sr-only"
            disabled={!!busy}
            onChange={(e) => {
              // Copy first: the FileList empties when the input is reset.
              void onFiles(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
        </label>
        <p className={cls.muted}>{m.session.pickHelp}</p>
      </div>

      {errors.length > 0 && (
        <ul role="alert" className="space-y-1 text-sm text-red-600 dark:text-red-400">
          {errors.map((e, i) => <li key={i}>{e}</li>)}
        </ul>
      )}

      {prep && (
        <div className={`${cls.card} space-y-3`}>
          <div>
            <p className="text-lg font-semibold">
              {prep.screening.title}
              {prep.screening.format && <span className="ml-2 text-sm font-normal text-muted">{prep.screening.format}</span>}
            </p>
            <p className={cls.muted}>
              {prep.screening.cinema} · {prep.screening.room}
            </p>
            <SessionTime startsAt={prep.startsAt} endsAt={prep.endsAt} locale={locale} className="text-sm" />
          </div>

          <table className="w-full text-left text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1 pr-2">{m.session.seat}</th>
                <th className="py-1 pr-2">{m.session.type}</th>
                <th className="py-1 text-right">{m.session.price}</th>
              </tr>
            </thead>
            <tbody>
              {prep.tickets.map((t) => (
                <tr key={seatKey(t)} className="border-t border-border">
                  <td className="py-1 pr-2 font-medium">{t.row}{t.seat}</td>
                  <td className="py-1 pr-2">{t.ticketType}</td>
                  <td className="py-1 text-right">{prices.get(seatKey(t)) != null ? formatPrice(prices.get(seatKey(t))!, locale) : ""}</td>
                </tr>
              ))}
              <tr className="border-t border-border font-medium">
                <td className="py-1 pr-2">{fmt(m.session.seatsCount, { n: prep.tickets.length })}</td>
                <td className="py-1 pr-2">{m.session.total}</td>
                <td className="py-1 text-right">{formatPrice(total, locale)}</td>
              </tr>
            </tbody>
          </table>

          {prep.alreadyHere > 0 && <p className={cls.muted}>{fmt(m.session.alreadyHere, { n: prep.alreadyHere })}</p>}
          {prep.elsewhere.length > 0 && (
            <div role="alert" className="text-sm text-red-600 dark:text-red-400">
              <p>{m.session.alreadyElsewhere}</p>
              <ul>
                {prep.elsewhere.map((s) => (
                  <li key={s.id}>
                    <Link href={`/sessions/${s.id}/manage`} className="underline">{s.label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {prep.hidden && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{m.session.alreadyHidden}</p>}

          {!blocked && !target && prep.sameScreening.length > 0 && (
            <fieldset className="space-y-1 text-sm">
              <legend className="mb-1">{m.session.sameScreening}</legend>
              {prep.sameScreening.map((s) => (
                <label key={s.id} className="flex items-center gap-2">
                  <input type="radio" name="join" checked={joinExisting === s.id} onChange={() => setJoinExisting(s.id)} />
                  {m.session.addToExisting}: <Link href={`/sessions/${s.id}/manage`} className="underline">{s.label}</Link>
                </label>
              ))}
              <label className="flex items-center gap-2">
                <input type="radio" name="join" checked={joinExisting === null} onChange={() => setJoinExisting(null)} />
                {m.session.createSeparate}
              </label>
            </fieldset>
          )}

          {!blocked && !target && !joinExisting && (
            <>
              <fieldset className="space-y-1 text-sm">
                <legend className="font-medium">{m.session.groups}</legend>
                <p className={cls.muted}>{m.session.groupsHelp}</p>
                {groups.map((g) => (
                  <label key={g.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={groupIds.includes(g.id)}
                      onChange={(e) =>
                        setGroupIds((ids) => (e.target.checked ? [...ids, g.id] : ids.filter((x) => x !== g.id)))
                      }
                    />
                    {g.name}
                  </label>
                ))}
              </fieldset>
              <label className={cls.label}>
                <span>{m.session.nosLink}</span>
                <input
                  className={cls.input}
                  type="url"
                  value={nosUrl}
                  onChange={(e) => setNosUrl(e.target.value)}
                  placeholder="https://bilheteira.cinemas.nos.pt/…"
                />
                <span className="block text-xs text-muted">{m.session.nosLinkHelp}</span>
              </label>
            </>
          )}

          {!blocked && (
            <button className={cls.button} disabled={!!busy} onClick={() => void submit()}>
              {target || joinExisting ? m.session.add : m.session.create}
            </button>
          )}
          <Feedback error={error} />
        </div>
      )}

      {busy && <p className="text-sm text-muted" aria-live="polite">{busy}</p>}
    </div>
  );
}
