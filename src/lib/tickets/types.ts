/** Minimal slice of the pdfjs-dist module the engine needs. Passed in so the same code runs
 *  in the browser (pdfjs-dist + worker) and in Node tests (pdfjs-dist/legacy). */
export type Pdfjs = typeof import("pdfjs-dist");

/** One line of text on a page, in top-down PDF points (y grows downwards). */
export interface TextLine {
  text: string;
  /** Baseline distance from the top of the page. */
  baseline: number;
  /** Font size of the line's first item. */
  size: number;
  /** x of the line's first item. */
  x: number;
}

export interface TextPage {
  width: number;
  height: number;
  lines: TextLine[];
}

/** Data shared by every ticket on one PDF page (NOS prints it once per page). */
export interface ScreeningInfo {
  /** "Cinemas NOS NorteShopping" */
  cinema: string;
  /** Film title without the format part: "Vingadores - Doomsday" */
  title: string;
  /** Text in the trailing parentheses, if any: "XLVISION ATMOS INFINITY" */
  format: string | null;
  /** "Sala NOS XL vision" */
  room: string;
  /** Local (Europe/Lisbon) date of the screening, ISO "2026-12-16" */
  date: string;
  /** Local start time "20:10" */
  startTime: string;
  /** Local expected end time "23:10" (may be after midnight → next day) */
  endTime: string | null;
}

export interface Ticket {
  /** NOS per-seat UUID printed under the barcode; unique across all tickets. */
  uuid: string | null;
  row: string;
  seat: number;
  /** "Cartão NOS (1=2) NOS Vision" */
  ticketType: string | null;
  /** Price in cents (1090 for 10.90 €). */
  priceCents: number | null;
  /** 0-based page index in the source PDF. */
  page: number;
  /** Top of the seat block to cut, top-down points (text block top − 5). */
  top: number;
  /** Bands (source page + top-down range) stacked to make this cut ticket: header, the
   *  seat's type line, the seat block, footer. */
  bands: TicketBand[];
  /** Identifier of the source PDF chosen by the caller (file name, storage id…). */
  sourceId: string;
}

export interface TicketBand {
  /** 0-based page index in the source PDF. */
  page: number;
  from: number;
  to: number;
}

export interface ParsedPage {
  page: number;
  /** Null on continuation pages, which NOS prints without the header. */
  screening: ScreeningInfo | null;
  tickets: Ticket[];
}

export interface ParsedPdf {
  sourceId: string;
  pages: ParsedPage[];
  /** Screening from the header page; all pages of one NOS purchase share it. */
  screening: ScreeningInfo;
  tickets: Ticket[];
}

export type GroupMode = "all" | "row" | "split" | "single";

export interface TicketGroup {
  /** File name without extension, e.g. "Doomsday - J15-16" */
  name: string;
  tickets: Ticket[];
}
