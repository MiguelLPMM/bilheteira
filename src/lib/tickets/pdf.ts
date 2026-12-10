import {
  PDFDocument,
  type PDFEmbeddedPage,
  clip,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
} from "pdf-lib";
import { NOS_LAYOUT, TICKET_HEIGHT } from "./layout";
import type { Ticket } from "./types";

type Band = readonly [number, number];

/** Bands (top-down) that make up one cut ticket: header, the seat block, footer. */
export function ticketBands(top: number): Band[] {
  return [NOS_LAYOUT.header, [top, top + NOS_LAYOUT.seatBlockHeight], NOS_LAYOUT.footer];
}

/**
 * Build one PDF with one cut ticket per page, in the given order.
 * `sources` maps Ticket.sourceId → original PDF bytes.
 *
 * Each source page is embedded once and drawn three times under a clip rectangle, so images
 * (logo, barcodes, QR) are stored once and the output stays vector.
 */
export async function buildTicketsPdf(
  tickets: Ticket[],
  sources: Map<string, Uint8Array>,
): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  const loaded = new Map<string, PDFDocument>();
  const embedded = new Map<string, { page: PDFEmbeddedPage; height: number }>();

  for (const t of tickets) {
    const key = `${t.sourceId}#${t.page}`;
    let emb = embedded.get(key);
    if (!emb) {
      let src = loaded.get(t.sourceId);
      if (!src) {
        const bytes = sources.get(t.sourceId);
        if (!bytes) throw new Error(`PDF de origem em falta: ${t.sourceId}`);
        src = await PDFDocument.load(bytes);
        loaded.set(t.sourceId, src);
      }
      const srcPage = src.getPage(t.page);
      emb = { page: await out.embedPage(srcPage), height: srcPage.getHeight() };
      embedded.set(key, emb);
    }

    const W = NOS_LAYOUT.width;
    const H = TICKET_HEIGHT;
    const page = out.addPage([W, H]);
    let y0 = 0; // top-down position of the current band on the output page
    for (const [a, b] of ticketBands(t.top)) {
      const h = b - a;
      page.pushOperators(pushGraphicsState(), rectangle(0, H - y0 - h, W, h), clip(), endPath());
      page.drawPage(emb.page, { x: 0, y: H - emb.height - y0 + a });
      page.pushOperators(popGraphicsState());
      y0 += h;
    }
  }
  return out.save();
}

/** Concatenate PDFs (e.g. single-ticket PDFs from storage) into one. */
export async function mergePdfs(pdfs: Uint8Array[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  for (const bytes of pdfs) {
    const src = await PDFDocument.load(bytes);
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach((p) => out.addPage(p));
  }
  return out.save();
}
