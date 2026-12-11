"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Feedback, cls } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/messages";
import { formatPrice, formatSessionTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import { buildTicketsPdf } from "@/lib/tickets/pdf";
import { parseNosPdf } from "@/lib/tickets/parse";
import { sortTickets } from "@/lib/tickets/group";
import { screeningTimes } from "@/lib/tickets/time";
import type { ScreeningInfo, Ticket } from "@/lib/tickets/types";
import { loadPdfjs, pdfToPngBlob } from "@/lib/tickets/browser";
import { isNosUrl } from "./nos-url";

interface SourcePdf {
  name: string;
  sha256: string;
  bytes: Uint8Array;
}

interface Target {
  id: string;
  cinema: string;
  film_title: string;
  starts_at: string;
}

type Prepared = {
  files: SourcePdf[];
  screening: ScreeningInfo;
  startsAt: Date;
  endsAt: Date | null;
  tickets: Ticket[];
  alreadyHere: number;
  elsewhere: { id: string; label: string }[];
  hidden: boolean;
  sameScreening: { id: string; label: string }[];
};

const seatKey = (t: { row: string; seat: number }) => `${t.row}-${t.seat}`;

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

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
      const pdfjs = await loadPdfjs();
      const files: SourcePdf[] = [];
      const parsed: { screening: ScreeningInfo; tickets: Ticket[] }[] = [];
      const errs: string[] = [];
      for (const f of list) {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const hash = await sha256(bytes);
        if (files.some((x) => x.sha256 === hash)) continue; // same file twice
        try {
          const p = await parseNosPdf(pdfjs, bytes.slice(), hash);
          files.push({ name: f.name, sha256: hash, bytes });
          parsed.push(p);
        } catch {
          errs.push(fmt(m.session.notNos, { file: f.name }));
        }
      }
      setErrors(errs);
      if (!parsed.length) return;

      const key = (s: ScreeningInfo) => [s.cinema, s.title, s.date, s.startTime].join("|");
      if (new Set(parsed.map((p) => key(p.screening))).size > 1) {
        setErrors([...errs, m.session.differentScreenings]);
        return;
      }
      const screening = parsed[0].screening;
      const { startsAt, endsAt } = screeningTimes(screening);
      if (
        target &&
        (target.cinema !== screening.cinema ||
          target.film_title !== screening.title ||
          new Date(target.starts_at).getTime() !== startsAt.getTime())
      ) {
        setErrors([...errs, m.session.wrongSession]);
        return;
      }

      // One entry per seat (the same ticket can come in two PDFs).
      const bySeat = new Map<string, Ticket>();
      for (const t of parsed.flatMap((p) => p.tickets)) if (!bySeat.has(seatKey(t))) bySeat.set(seatKey(t), t);
      const tickets = sortTickets([...bySeat.values()]);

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
      let sid = target?.id ?? joinExisting;
      if (!sid) {
        const { data, error } = await supabase.rpc("create_session", {
          p_session: {
            film_title: prep.screening.title,
            film_format: prep.screening.format,
            cinema: prep.screening.cinema,
            room: prep.screening.room,
            starts_at: prep.startsAt.toISOString(),
            ends_at: prep.endsAt?.toISOString() ?? null,
            nos_url: nos || null,
          },
          p_group_ids: groupIds,
        });
        if (error || !data) throw error ?? new Error("create_session");
        sid = data;
      }

      const { data: added, error: addError } = await supabase.rpc("add_session_tickets", {
        p_session_id: sid,
        p_files: prep.files.map((f) => ({ sha256: f.sha256 })),
        p_tickets: prep.tickets.map((t) => ({
          nos_uuid: t.uuid,
          row: t.row,
          seat: t.seat,
          ticket_type: t.ticketType,
          price_cents: t.priceCents,
          page: t.page,
          top: t.top,
          sha256: t.sourceId,
        })),
      });
      if (addError || !added) throw addError ?? new Error("add_session_tickets");
      const result = added as {
        files: { sha256: string; storage_path: string }[];
        tickets: { row: string; seat: number; id: string; pdf_path: string | null; png_path: string | null }[];
      };

      // Originals (kept so tickets can be cut again later).
      for (const f of result.files) {
        const src = prep.files.find((x) => x.sha256 === f.sha256)!;
        const { error } = await supabase.storage
          .from("originals")
          .upload(f.storage_path, new Blob([src.bytes as BlobPart], { type: "application/pdf" }), { upsert: true });
        if (error) throw error;
      }

      // One PDF + PNG per seat.
      const sources = new Map(prep.files.map((f) => [f.sha256, f.bytes]));
      const bySeat = new Map(prep.tickets.map((t) => [seatKey(t), t]));
      let done = 0;
      for (const row of result.tickets) {
        const t = bySeat.get(seatKey(row));
        if (t && (!row.pdf_path || !row.png_path)) {
          const pdf = await buildTicketsPdf([t], sources);
          const png = await pdfToPngBlob(pdf);
          const pdfPath = `${sid}/${row.id}.pdf`;
          const pngPath = `${sid}/${row.id}.png`;
          const up1 = await supabase.storage
            .from("tickets")
            .upload(pdfPath, new Blob([pdf as BlobPart], { type: "application/pdf" }), { upsert: true });
          if (up1.error) throw up1.error;
          const up2 = await supabase.storage.from("tickets").upload(pngPath, png, { upsert: true, contentType: "image/png" });
          if (up2.error) throw up2.error;
          const { error } = await supabase.from("tickets").update({ pdf_path: pdfPath, png_path: pngPath }).eq("id", row.id);
          if (error) throw error;
        }
        setBusy(fmt(m.session.progress, { done: ++done, total }));
      }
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

  const total = prep?.tickets.reduce((sum, t) => sum + (t.priceCents ?? 0), 0) ?? 0;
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
            <p className="text-sm">{formatSessionTime(prep.startsAt, prep.endsAt, locale)}</p>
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
                  <td className="py-1 text-right">{t.priceCents != null ? formatPrice(t.priceCents, locale) : ""}</td>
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
