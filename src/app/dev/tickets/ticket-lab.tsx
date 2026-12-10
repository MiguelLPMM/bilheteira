"use client";

import { useEffect, useMemo, useState } from "react";
import {
  type GroupMode,
  type ParsedPdf,
  type Ticket,
  buildTicketsPdf,
  groupTickets,
  parseNosPdf,
  safeFileName,
  screeningTimes,
  selectionLabel,
  sortTickets,
} from "@/lib/tickets";
import { copyPng, downloadBlob, loadPdfjs, pdfToPngBlob, shareFile } from "@/lib/tickets/browser";

const key = (t: Ticket) => `${t.row}${t.seat}`;
const pdfBlob = (b: Uint8Array) => new Blob([b as BlobPart], { type: "application/pdf" });

export default function TicketLab() {
  const [sources, setSources] = useState(new Map<string, Uint8Array>());
  const [parsed, setParsed] = useState<ParsedPdf[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [images, setImages] = useState(new Map<string, string>()); // seat → object URL
  const [selected, setSelected] = useState(new Set<string>());
  const [msg, setMsg] = useState("");

  const tickets = useMemo(() => sortTickets(parsed.flatMap((p) => p.tickets)), [parsed]);
  const screening = parsed[0]?.screening;
  const title = screening ? safeFileName(screening.title) : "Bilhetes";

  async function onFiles(files: FileList | null) {
    if (!files) return;
    const pdfjs = await loadPdfjs();
    const src = new Map(sources);
    const out = [...parsed];
    const errs: string[] = [];
    for (const f of Array.from(files)) {
      const bytes = new Uint8Array(await f.arrayBuffer());
      try {
        const p = await parseNosPdf(pdfjs, bytes, f.name);
        src.set(f.name, bytes);
        out.push(p);
      } catch (e) {
        errs.push(`${f.name}: ${(e as Error).message}`);
      }
    }
    // Same ticket uploaded twice → keep one (NOS ticket UUIDs are unique).
    const seen = new Set<string>();
    for (const p of out) p.tickets = p.tickets.filter((t) => !t.uuid || (!seen.has(t.uuid) && seen.add(t.uuid)));
    setSources(src);
    setParsed(out);
    setErrors(errs);
  }

  // Render a PNG per ticket.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next = new Map<string, string>();
      for (const t of tickets) {
        const png = await pdfToPngBlob(await buildTicketsPdf([t], sources));
        if (cancelled) return;
        next.set(key(t), URL.createObjectURL(png));
        setImages(new Map(next));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tickets, sources]);

  async function pngOf(t: Ticket) {
    return pdfToPngBlob(await buildTicketsPdf([t], sources));
  }

  async function downloadMode(mode: GroupMode) {
    for (const g of groupTickets(tickets, mode, title)) {
      downloadBlob(pdfBlob(await buildTicketsPdf(g.tickets, sources)), `${g.name}.pdf`);
    }
  }

  async function downloadSelection() {
    const sel = tickets.filter((t) => selected.has(key(t)));
    if (!sel.length) return;
    downloadBlob(pdfBlob(await buildTicketsPdf(sel, sources)), `${title} - ${selectionLabel(sel)}.pdf`);
  }

  const times = screening ? screeningTimes(screening) : null;
  const fmt = (d: Date | null) =>
    d?.toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) ?? "—";

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <h1 className="text-2xl font-bold">Ticket lab (dev)</h1>
      <input type="file" accept="application/pdf" multiple onChange={(e) => onFiles(e.target.files)} />
      {errors.map((e) => (
        <p key={e} className="text-red-600">{e}</p>
      ))}

      {screening && (
        <section className="rounded border p-4 text-sm">
          <p className="text-lg font-semibold">{screening.title} {screening.format && <span className="text-gray-500">({screening.format})</span>}</p>
          <p>{screening.cinema} · {screening.room}</p>
          <p>{fmt(times!.startsAt)} → {fmt(times!.endsAt)}</p>
          <p>{tickets.length} bilhetes: {selectionLabel(tickets)}</p>
        </section>
      )}

      {tickets.length > 0 && (
        <section className="flex flex-wrap gap-2">
          {(["all", "row", "split", "single"] as const).map((m) => (
            <button key={m} className="rounded bg-black px-3 py-1 text-white dark:bg-white dark:text-black" onClick={() => downloadMode(m)}>
              PDF: {m}
            </button>
          ))}
          <button className="rounded border px-3 py-1" disabled={!selected.size} onClick={downloadSelection}>
            PDF da seleção ({selected.size})
          </button>
          {msg && <span className="self-center text-sm text-gray-500">{msg}</span>}
        </section>
      )}

      <section className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
        {tickets.map((t) => (
          <figure key={key(t)} className="space-y-1 rounded border p-2">
            <label className="flex items-center gap-2 font-mono">
              <input
                type="checkbox"
                checked={selected.has(key(t))}
                onChange={(e) => {
                  const s = new Set(selected);
                  if (e.target.checked) s.add(key(t));
                  else s.delete(key(t));
                  setSelected(s);
                }}
              />
              {key(t)} <span className="text-xs text-gray-500">p{t.page + 1}</span>
            </label>
            {images.get(key(t)) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={images.get(key(t))} alt={`Bilhete ${key(t)}`} className="w-full border" />
            ) : (
              <div className="aspect-[297/540] animate-pulse bg-gray-200" />
            )}
            <div className="flex flex-wrap gap-1 text-xs">
              <button className="rounded border px-2" onClick={async () => downloadBlob(await pngOf(t), `${title} - ${key(t)}.png`)}>PNG</button>
              <button className="rounded border px-2" onClick={async () => setMsg((await copyPng(pngOf(t))) ? `${key(t)} copiado` : "Cópia não suportada")}>Copiar</button>
              <button className="rounded border px-2" onClick={async () => { if (!(await shareFile(await pngOf(t), `${title} - ${key(t)}.png`))) setMsg("Partilha não suportada"); }}>Partilhar</button>
            </div>
          </figure>
        ))}
      </section>
    </main>
  );
}
