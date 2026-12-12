import type { createClient } from "@/lib/supabase/client";
import { loadPdfjs, pdfToPngBlob } from "@/lib/tickets/browser";
import { sortTickets } from "@/lib/tickets/group";
import { parseNosPdf } from "@/lib/tickets/parse";
import { buildTicketsPdf } from "@/lib/tickets/pdf";
import { screeningTimes } from "@/lib/tickets/time";
import type { ScreeningInfo, Ticket } from "@/lib/tickets/types";

/** A NOS ticket PDF read in the browser (from a file input or from Gmail). */
export interface SourcePdf {
  name: string;
  sha256: string;
  bytes: Uint8Array;
  gmailMessageId?: string;
}

/** Tickets of one screening, one per seat, ready to save. */
export interface ScreeningTickets {
  files: SourcePdf[];
  screening: ScreeningInfo;
  startsAt: Date;
  endsAt: Date | null;
  tickets: Ticket[];
}

export const seatKey = (t: { row: string; seat: number }) => `${t.row}-${t.seat}`;
export const screeningKey = (s: ScreeningInfo) => [s.cinema, s.title, s.date, s.startTime].join("|");

export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Read PDFs and group their tickets by screening (one entry per seat even if the same ticket
 * comes in two PDFs). PDFs that aren't NOS tickets (an invoice, say) come back in `rejected`.
 */
export async function readTicketPdfs(
  inputs: { name: string; bytes: Uint8Array; gmailMessageId?: string }[],
): Promise<{ screenings: ScreeningTickets[]; rejected: string[] }> {
  const pdfjs = await loadPdfjs();
  const byKey = new Map<string, { files: SourcePdf[]; screening: ScreeningInfo; tickets: Ticket[] }>();
  const seen = new Set<string>();
  const rejected: string[] = [];
  for (const input of inputs) {
    const hash = await sha256(input.bytes);
    if (seen.has(hash)) continue; // same file twice
    seen.add(hash);
    try {
      const p = await parseNosPdf(pdfjs, input.bytes.slice(), hash);
      const key = screeningKey(p.screening);
      const entry = byKey.get(key) ?? { files: [], screening: p.screening, tickets: [] };
      entry.files.push({ ...input, sha256: hash });
      entry.tickets.push(...p.tickets);
      byKey.set(key, entry);
    } catch {
      rejected.push(input.name);
    }
  }
  const screenings = [...byKey.values()].map((e) => {
    const bySeat = new Map<string, Ticket>();
    for (const t of e.tickets) if (!bySeat.has(seatKey(t))) bySeat.set(seatKey(t), t);
    return { ...e, ...screeningTimes(e.screening), tickets: sortTickets([...bySeat.values()]) };
  });
  return { screenings, rejected };
}

/**
 * Save tickets: into `sessionId`, or into a new session shared with `create.groupIds`.
 * With `keepFiles` (the default) the originals are stored and each seat is cut into its own
 * PDF + PNG; without it (a new session that is already over) only the rows are written and the
 * session is marked as having no files. Joining an existing session always keeps files.
 * Returns the session id.
 */
export async function saveTickets(
  supabase: ReturnType<typeof createClient>,
  prep: ScreeningTickets,
  opts: {
    sessionId?: string | null;
    create?: { groupIds: string[]; nosUrl?: string | null };
    keepFiles?: boolean;
    onProgress?: (done: number, total: number) => void;
  },
): Promise<string> {
  let sid = opts.sessionId ?? null;
  const keepFiles = (opts.keepFiles ?? true) || !!sid;
  if (!sid) {
    const { data, error } = await supabase.rpc("create_session", {
      p_session: {
        film_title: prep.screening.title,
        film_format: prep.screening.format,
        cinema: prep.screening.cinema,
        room: prep.screening.room,
        starts_at: prep.startsAt.toISOString(),
        ends_at: prep.endsAt?.toISOString() ?? null,
        nos_url: opts.create?.nosUrl || null,
      },
      p_group_ids: opts.create?.groupIds ?? [],
    });
    if (error || !data) throw error ?? new Error("create_session");
    sid = data;
  }

  const { data: added, error: addError } = await supabase.rpc("add_session_tickets", {
    p_session_id: sid,
    p_files: prep.files.map((f) =>
      f.gmailMessageId ? { sha256: f.sha256, origin: "gmail", gmail_message_id: f.gmailMessageId } : { sha256: f.sha256 },
    ),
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

  if (!keepFiles) {
    const { error } = await supabase.rpc("mark_session_files_gone", { p_session_id: sid });
    if (error) throw error;
    opts.onProgress?.(prep.tickets.length, prep.tickets.length);
    return sid;
  }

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
  const total = prep.tickets.length;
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
    opts.onProgress?.(++done, total);
  }
  return sid;
}
