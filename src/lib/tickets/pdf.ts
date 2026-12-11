import {
  PDFDocument,
  type PDFEmbeddedPage,
  clip,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
} from "pdf-lib";
import { NOS_LAYOUT } from "./layout";
import type { Ticket } from "./types";

/**
 * Build one PDF with one cut ticket per page, in the given order.
 * `sources` maps Ticket.sourceId → original PDF bytes.
 *
 * Each ticket is its bands (header, type line, seat block, footer) stacked top to bottom.
 * Each source page is embedded once and drawn once per band under a clip rectangle, so
 * images (logo, barcodes, QR) are stored once and the output stays vector.
 */
export async function buildTicketsPdf(
  tickets: Ticket[],
  sources: Map<string, Uint8Array>,
): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  const loaded = new Map<string, PDFDocument>();
  const embedded = new Map<string, { page: PDFEmbeddedPage; height: number }>();

  const embed = async (sourceId: string, pageIndex: number) => {
    const key = `${sourceId}#${pageIndex}`;
    let emb = embedded.get(key);
    if (!emb) {
      let src = loaded.get(sourceId);
      if (!src) {
        const bytes = sources.get(sourceId);
        if (!bytes) throw new Error(`PDF de origem em falta: ${sourceId}`);
        src = await PDFDocument.load(bytes);
        loaded.set(sourceId, src);
      }
      const srcPage = src.getPage(pageIndex);
      emb = { page: await out.embedPage(srcPage), height: srcPage.getHeight() };
      embedded.set(key, emb);
    }
    return emb;
  };

  for (const t of tickets) {
    const W = NOS_LAYOUT.width;
    const H = t.bands.reduce((sum, b) => sum + (b.to - b.from), 0);
    const page = out.addPage([W, H]);
    let y0 = 0; // top-down position of the current band on the output page
    for (const band of t.bands) {
      const emb = await embed(t.sourceId, band.page);
      const h = band.to - band.from;
      page.pushOperators(pushGraphicsState(), rectangle(0, H - y0 - h, W, h), clip(), endPath());
      page.drawPage(emb.page, { x: 0, y: H - emb.height - y0 + band.from });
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
