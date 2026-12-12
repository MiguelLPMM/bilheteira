"use client";

import { useEffect, useRef, useState } from "react";
import { cls } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { fmt, type Messages } from "@/i18n/messages";
import type { GridColumn } from "@/lib/seat-grid";
import { copyPng, downloadBlob, shareFiles } from "@/lib/tickets/browser";
import { groupSeats, safeFileName, selectionLabel } from "@/lib/tickets/group";
import type { GroupMode } from "@/lib/tickets/types";
import { SwapPropose } from "./session-people";
import { type TicketAction, ticketFiles } from "./ticket-files";

export interface SeatCell {
  id: string;
  row: string;
  seat: number;
  /** Who sits there, if I may see it. */
  name: string | null;
  taken: boolean;
  mine: boolean;
  /** I may open this ticket's files. */
  openable: boolean;
  hasPng: boolean;
  hasPdf: boolean;
}

const small = "rounded-md border border-border px-2 py-1 text-xs hover:bg-card disabled:opacity-50";

class FileError extends Error {}

/** Fresh signed links for ticket files (the action is logged on the server). */
async function links(sessionId: string, ids: string[], kind: "png" | "pdf", action: TicketAction) {
  const r = await ticketFiles(sessionId, ids, kind, action);
  if (!r.ok) throw new FileError(r.error);
  const byId = new Map(r.files.map((f) => [f.id, f.url]));
  return ids.map((id) => byId.get(id)!);
}

async function fetchFiles(sessionId: string, ids: string[], kind: "png" | "pdf", action: TicketAction): Promise<Blob[]> {
  const urls = await links(sessionId, ids, kind, action);
  return Promise.all(
    urls.map(async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new FileError("generic");
      return res.blob();
    }),
  );
}

function errorText(e: unknown, m: Messages) {
  return e instanceof FileError && e.message === "missing" ? m.tickets.missing : m.tickets.error;
}

/**
 * The seat grid with ticket actions underneath. Tapping a seat I can open selects it (my own
 * seats are selected at first); "Escolher vários" switches to tapping several on and off.
 * When I have a seat, tapping someone else's also offers to swap with them.
 */
export function SeatPicker({
  sessionId,
  film,
  columns,
  rows,
  canSwap,
  autoOpen = false,
}: {
  sessionId: string;
  film: string;
  columns: GridColumn[];
  rows: { row: string; cells: (SeatCell | null)[] }[];
  /** I'm on the list with a seat (I may propose swaps). */
  canSwap: boolean;
  /** Open my tickets in the viewer right away (opening the app just before the session). */
  autoOpen?: boolean;
}) {
  const { m } = useI18n();
  const all = rows.flatMap((r) => r.cells.filter((c): c is SeatCell => !!c));
  const openable = all.filter((c) => c.openable);
  const myOpenable = openable.filter((c) => c.mine);
  const [multi, setMulti] = useState(myOpenable.length > 1);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(myOpenable.map((c) => c.id)));
  const mine = all.filter((c) => c.mine);
  const swappable = (c: SeatCell) => canSwap && c.taken && !c.mine;
  const tappable = (c: SeatCell) => c.openable || swappable(c);
  const selected = all.filter((c) => picked.has(c.id));

  const tap = (c: SeatCell) => {
    if (!tappable(c)) return;
    if (!multi) return setPicked(new Set([c.id]));
    if (!c.openable) return;
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(c.id)) next.delete(c.id);
      else next.add(c.id);
      return next;
    });
  };
  const switchMode = () => {
    // Back to one: keep the first selected seat.
    if (multi) setPicked(new Set(selected.slice(0, 1).map((c) => c.id)));
    else setPicked(new Set(selected.filter((c) => c.openable).map((c) => c.id)));
    setMulti(!multi);
  };

  const title =
    selected.length && selected.every((c) => c.mine)
      ? selected.length > 1 ? m.session.yourSeats : m.session.yourSeat
      : selected.length > 1 ? fmt(m.session.selectedSeats, { n: selected.length }) : m.session.selectedSeat;

  return (
    <div className="space-y-3">
      {openable.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button type="button" aria-pressed={multi} onClick={switchMode}
            className={`rounded-full border px-3 py-1 ${multi ? "border-accent bg-accent text-accent-foreground" : "border-border hover:bg-card"}`}>
            {multi ? "✓ " : ""}{m.session.pickSeveral}
          </button>
          {multi && (
            <>
              <button type="button" className={small} onClick={() => setPicked(new Set(openable.map((c) => c.id)))}>{m.tickets.selectAll}</button>
              <button type="button" className={small} onClick={() => setPicked(new Set())}>{m.tickets.selectNone}</button>
            </>
          )}
        </div>
      )}

      <div className="overflow-x-auto pb-1">
        <div className="inline-grid gap-1" style={{ gridTemplateColumns: ["1.5rem", ...columns.map((c) => (c.kind === "gap" ? "0.75rem" : "5rem"))].join(" ") }}>
          {rows.map(({ row, cells }) => [
            <span key={row} className="self-center pr-1 text-right text-xs text-muted">{row}</span>,
            ...cells.map((c, i) => {
              if (!c) {
                return columns[i].kind === "gap"
                  ? <span key={`${row}-g${i}`} className="self-center text-center text-muted" aria-hidden>·</span>
                  : <span key={`${row}-e${i}`} aria-hidden />;
              }
              const on = picked.has(c.id);
              const look = on
                ? "border-accent bg-accent text-accent-foreground"
                : c.mine ? "border-accent bg-card"
                : c.taken ? "border-border bg-card" : "border-dashed border-border text-muted";
              const inner = (
                <>
                  <span className="font-semibold">{c.row}{c.seat}{multi && on ? " ✓" : ""}</span>
                  <span className="truncate" title={c.name ?? undefined}>
                    {c.name ?? (c.taken ? m.session.taken : m.session.free)}
                    {c.mine && c.name && ` (${m.session.you})`}
                  </span>
                </>
              );
              const box = `flex min-w-0 flex-col rounded-md border px-1.5 py-1 text-left text-xs ${look}`;
              return tappable(c) ? (
                <button key={c.id} type="button" aria-pressed={on} onClick={() => tap(c)} className={`${box} hover:brightness-110`}>
                  {inner}
                </button>
              ) : (
                <div key={c.id} className={box}>{inner}</div>
              );
            }),
          ])}
        </div>
      </div>

      {(openable.length > 0 || canSwap) && (
        <div className={`${cls.card} space-y-2`}>
          {selected.length === 0 ? (
            <p className={cls.muted}>{m.session.tapHint}</p>
          ) : (
            <>
              <p>
                <span className="text-sm text-muted">{title}</span>{" "}
                <span className="text-2xl font-bold">{selectionLabel(selected)}</span>
              </p>
              {selected.every((c) => c.openable) && (
                <TicketActions
                  key={`actions-${selected.map((c) => c.id).join()}`}
                  sessionId={sessionId}
                  film={film}
                  tickets={selected}
                  autoView={autoOpen && selected.every((c) => c.mine && c.hasPng)}
                />
              )}
              {selected.length === 1 && swappable(selected[0]) && (
                <SwapPropose
                  key={`swap-${selected[0].id}`}
                  sessionId={sessionId}
                  theirTicket={selected[0].id}
                  mySeats={mine.map((c) => ({ id: c.id, label: `${c.row}${c.seat}` }))}
                />
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Actions for the selected tickets: one ticket, or several (merged PDF, presets). */
function TicketActions({ sessionId, film, tickets, autoView = false }: { sessionId: string; film: string; tickets: SeatCell[]; autoView?: boolean }) {
  const { m } = useI18n();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error?: string; info?: string }>({});
  const [viewer, setViewer] = useState<{ url: string; label: string }[] | null>(null);
  // Kept so a share the browser blocked (slow fetch) can be retried with a fresh tap.
  const [pendingShare, setPendingShare] = useState<{ blob: Blob; name: string }[] | null>(null);
  const ids = tickets.map((t) => t.id);
  const one = tickets.length === 1;
  const label = selectionLabel(tickets);
  const fileName = (l: string, ext: string) => `${safeFileName(`${film} - ${l}`)}.${ext}`;
  const noPng = tickets.some((t) => !t.hasPng), noPdf = tickets.some((t) => !t.hasPdf);

  const run = async (fn: () => Promise<string | void>, onError = (e: unknown) => errorText(e, m)) => {
    setBusy(true);
    setMessage({});
    try {
      const info = await fn();
      if (info) setMessage({ info });
    } catch (e) {
      setMessage({ error: onError(e) });
    } finally {
      setBusy(false);
    }
  };

  const share = async (files: { blob: Blob; name: string }[]) => {
    const status = await shareFiles(files, film);
    setPendingShare(status === "blocked" ? files : null);
    if (status === "unsupported") return m.tickets.shareUnsupported;
  };

  /** Merge each group's single-ticket PDFs into one file and download it. */
  const downloadPdfs = async (groups: { label: string; tickets: SeatCell[] }[]) => {
    const { mergePdfs } = await import("@/lib/tickets/pdf");
    const flat = groups.flatMap((g) => g.tickets);
    const blobs = await fetchFiles(sessionId, flat.map((t) => t.id), "pdf", "download_pdf");
    const blobOf = new Map(flat.map((t, i) => [t.id, blobs[i]]));
    for (const g of groups) {
      const parts = await Promise.all(g.tickets.map(async (t) => new Uint8Array(await blobOf.get(t.id)!.arrayBuffer())));
      const bytes = parts.length === 1 ? parts[0] : await mergePdfs(parts);
      downloadBlob(new Blob([bytes as BlobPart], { type: "application/pdf" }), fileName(g.label || selectionLabel(g.tickets), "pdf"));
    }
  };

  const view = () =>
    run(async () => {
      const urls = await links(sessionId, ids, "png", "view");
      setViewer(tickets.map((t, i) => ({ url: urls[i], label: `${t.row}${t.seat}` })));
    });
  const autoViewed = useRef(false);
  useEffect(() => {
    if (!autoView || autoViewed.current) return;
    autoViewed.current = true;
    // Drop ?ticket=1 so a reload doesn't open it again.
    window.history.replaceState(null, "", window.location.pathname);
    view();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, [autoView]);

  const presets: [GroupMode, string][] = [
    ["row", m.tickets.presetRow],
    ["split", m.tickets.presetRun],
    ["single", m.tickets.presetSingle],
  ];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        <button type="button" className={small} disabled={busy || noPng}
          onClick={view}>
          {m.tickets.view}
        </button>
        <button type="button" className={small} disabled={busy || noPdf}
          onClick={() => run(() => downloadPdfs([{ label, tickets }]))}>
          {m.tickets.pdf}
        </button>
        <button type="button" className={small} disabled={busy || noPng}
          onClick={() => run(async () => {
            const blobs = await fetchFiles(sessionId, ids, "png", "download_png");
            tickets.forEach((t, i) => downloadBlob(blobs[i], fileName(`${t.row}${t.seat}`, "png")));
          })}>
          {one ? m.tickets.png : m.tickets.pngs}
        </button>
        {one && (
          <button type="button" className={small} disabled={busy || noPng}
            onClick={() => {
              // The clipboard write must start inside the tap (Safari): hand it the promise.
              const png = fetchFiles(sessionId, ids, "png", "copy").then((b) => b[0]);
              run(async () => {
                const ok = await copyPng(png);
                await png; // surface fetch errors
                if (!ok) throw new Error("copy");
                return m.tickets.copied;
              }, (e) => (e instanceof FileError ? errorText(e, m) : m.tickets.copyFailed));
            }}>
            {m.tickets.copy}
          </button>
        )}
        <button type="button" className={small} disabled={busy || noPng}
          onClick={() => pendingShare
            ? run(() => share(pendingShare))
            : run(async () => {
                const blobs = await fetchFiles(sessionId, ids, "png", "share");
                return share(tickets.map((t, i) => ({ blob: blobs[i], name: fileName(`${t.row}${t.seat}`, "png") })));
              })}>
          {pendingShare ? m.tickets.shareNow : m.tickets.share}
        </button>
      </div>
      {!one && (
        <div className="flex flex-wrap items-center gap-1 text-xs">
          <span className="text-muted">{m.tickets.presets}</span>
          {presets.map(([mode, text]) => (
            <button key={mode} type="button" className={small} disabled={busy || noPdf}
              onClick={() => run(() => downloadPdfs(groupSeats(tickets, mode)))}>
              {text}
            </button>
          ))}
        </div>
      )}
      {(noPng || noPdf) && <p className="text-xs text-muted">{m.session.ticketNotReady}</p>}
      {busy && <p className="text-xs text-muted">{m.tickets.working}</p>}
      {message.error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{message.error}</p>}
      {message.info && <p className="text-xs text-green-700 dark:text-green-400">{message.info}</p>}
      {viewer && <TicketViewer images={viewer} title={film} onClose={() => setViewer(null)} />}
    </div>
  );
}

/** Keeps the screen on while mounted (taken again when the page comes back into view). */
export function useWakeLock() {
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let done = false;
    const take = () => {
      if (done || document.visibilityState !== "visible") return;
      navigator.wakeLock.request("screen").then(
        (l) => {
          if (done) l.release().catch(() => {});
          else lock = l;
        },
        () => {},
      );
    };
    take();
    document.addEventListener("visibilitychange", take);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", take);
      lock?.release().catch(() => {});
    };
  }, []);
}

/** Full-screen tickets on white (bright, so the codes scan at the door); several stack. */
export function TicketViewer({ images, title, onClose }: { images: { url: string; label: string }[]; title: string; onClose: () => void }) {
  const { m } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useWakeLock();
  return (
    <dialog
      ref={(el) => {
        ref.current = el;
        if (el && !el.open) el.showModal();
      }}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      aria-label={title}
      className="m-auto max-h-dvh w-full max-w-md overflow-y-auto bg-white p-3 text-black backdrop:bg-black/80"
    >
      <div className="sticky top-0 mb-2 flex items-center justify-between gap-2 bg-white py-1">
        <span className="text-sm font-medium">{title} · {images.map((i) => i.label).join(", ")}</span>
        <button type="button" autoFocus className="rounded-md border border-neutral-300 px-3 py-1 text-sm" onClick={() => ref.current?.close()}>
          {m.tickets.close}
        </button>
      </div>
      <div className="space-y-4">
        {images.map((i) => (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL
          <img key={i.url} src={i.url} alt={i.label} className={`mx-auto w-auto ${images.length === 1 ? "max-h-[85dvh]" : ""}`} />
        ))}
      </div>
    </dialog>
  );
}
