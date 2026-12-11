import { NOS_LAYOUT } from "./layout";
import type {
  ParsedPage,
  ParsedPdf,
  Pdfjs,
  ScreeningInfo,
  TextLine,
  TicketBand,
  TextPage,
  Ticket,
} from "./types";

const SEAT_RE = /Fila:\s*(\w+)\s*Lugar:\s*(\d+)/;
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
const ROOM_RE = /^(.+?)\s*\/\s*(\d{1,2}:\d{2})\s*\/\s*(\d{2})-(\d{2})-(\d{4})/;
const END_RE = /fim de filme:\s*(\d{1,2}:\d{2})/i;
const PRICE_RE = /\s*(\d+)[.,](\d{2})\s*€\s*$/;

// ---------- text extraction ----------

/** Read every page's text as lines in top-down coordinates. Does not modify `data`. */
export async function extractTextPages(pdfjs: Pdfjs, data: Uint8Array): Promise<TextPage[]> {
  // pdfjs takes ownership of (detaches) the buffer it gets, so hand it a copy.
  const task = pdfjs.getDocument({ data: data.slice() });
  const doc = await task.promise;
  try {
    const pages: TextPage[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const { width, height } = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items = content.items
        .filter((it): it is Extract<typeof it, { str: string }> => "str" in it && !!it.str.trim())
        .map((it) => ({
          text: it.str.trim(),
          baseline: height - it.transform[5],
          size: Math.abs(it.transform[3]) || it.height,
          x: it.transform[4],
        }));
      pages.push({ width, height, lines: groupLines(items) });
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

/** Merge text items sharing a baseline into one line, left to right. */
function groupLines(items: TextLine[]): TextLine[] {
  const sorted = [...items].sort((a, b) => a.baseline - b.baseline || a.x - b.x);
  const lines: TextLine[] = [];
  for (const it of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.baseline - it.baseline) < 1) {
      last.text += " " + it.text;
    } else {
      lines.push({ ...it });
    }
  }
  return lines;
}

// ---------- parsing ----------

export class TicketParseError extends Error {}

const FOOTER_START_RE = /^(Hora prevista de fim|Ao bilhete podem)/i;
const FOOTER_END_RE = /^Conserve este bilhete/i;

/** Top of a line's text block, minus the cut margin, snapped to a whole point. */
const cutTop = (l: TextLine) => Math.round(l.baseline - l.size * NOS_LAYOUT.ascentRatio - NOS_LAYOUT.seatMargin);

/** Header fields, from the page that has the "room / time / date" line. */
function parseScreening(lines: TextLine[], roomLine: number): Omit<ScreeningInfo, "endTime"> {
  if (roomLine < 2) throw new TicketParseError("Linha da sala/hora/data não encontrada");
  const [, room, startTime, dd, mm, yyyy] = lines[roomLine].text.match(ROOM_RE)!;

  // Line 0 is the cinema; title (possibly wrapped) runs until the room line.
  const cinema = lines[0].text;
  const full = lines
    .slice(1, roomLine)
    .map((l) => l.text)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  const fm = full.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
  const title = (fm ? fm[1] : full).trim();
  const format = fm ? fm[2].trim() : null;

  return {
    cinema,
    title,
    format,
    room: room.trim(),
    date: `${yyyy}-${mm}-${dd}`,
    startTime: startTime.padStart(5, "0"),
  };
}

interface PageScan {
  roomLine: number;
  seatLines: TextLine[];
  footer: { from: number; to: number } | null;
}

function scanPage(page: TextPage): PageScan | null {
  if (page.width < NOS_LAYOUT.minPageWidth) return null;
  const seatLines = page.lines.filter((l) => SEAT_RE.test(l.text));
  const startIdx = page.lines.findIndex((l) => FOOTER_START_RE.test(l.text));
  let footer: PageScan["footer"] = null;
  if (startIdx >= 0) {
    const rest = page.lines.slice(startIdx);
    const last = rest.find((l) => FOOTER_END_RE.test(l.text)) ?? rest[rest.length - 1];
    footer = {
      from: Math.round(page.lines[startIdx].baseline - NOS_LAYOUT.footerAbove),
      to: Math.round(last.baseline + NOS_LAYOUT.footerBelow),
    };
  }
  if (seatLines.length === 0 && !footer) return null;
  return { roomLine: page.lines.findIndex((l) => ROOM_RE.test(l.text)), seatLines, footer };
}

/**
 * Parse a whole NOS ticket PDF (any number of pages, any number of seats per page).
 * Throws if it holds no tickets.
 */
export async function parseNosPdf(pdfjs: Pdfjs, data: Uint8Array, sourceId: string): Promise<ParsedPdf> {
  const textPages = await extractTextPages(pdfjs, data);
  const scans = textPages.map(scanPage);

  // End time is printed in the footer, usually on the last page only.
  let endTime: string | null = null;
  for (const p of textPages) {
    const l = p.lines.find((x) => END_RE.test(x.text));
    if (l) endTime = l.text.match(END_RE)![1].padStart(5, "0");
  }

  const pages: ParsedPage[] = [];
  let screening: ScreeningInfo | null = null;
  // Type line + its band, carried to later seats that do not repeat it.
  let lastType: { ticketType: string | null; priceCents: number | null; band: TicketBand | null } | null = null;

  textPages.forEach((page, pageIndex) => {
    const scan = scans[pageIndex];
    if (!scan) return;
    const { lines } = page;
    let pageScreening: ScreeningInfo | null = null;
    if (scan.roomLine >= 0) {
      pageScreening = { ...parseScreening(lines, scan.roomLine), endTime };
      screening ??= pageScreening;
    }
    if (scan.seatLines.length === 0) return;
    if (!screening) throw new TicketParseError("Linha da sala/hora/data não encontrada");

    const tickets: Ticket[] = [];
    scan.seatLines.forEach((l, i) => {
      const [, row, seat] = l.text.match(SEAT_RE)!;
      const seatTop = cutTop(l);
      const prevBaseline = i > 0 ? scan.seatLines[i - 1].baseline : scan.roomLine >= 0 ? lines[scan.roomLine].baseline : -1;

      // This seat's own "type  price" line, if NOS printed one right above it.
      const typeLine = lines.filter((x) => x.baseline > prevBaseline && x.baseline < l.baseline && PRICE_RE.test(x.text)).pop();
      if (typeLine) {
        const m = typeLine.text.match(PRICE_RE)!;
        lastType = {
          ticketType: typeLine.text.replace(PRICE_RE, "").trim() || null,
          priceCents: Number(m[1]) * 100 + Number(m[2]),
          band: { page: pageIndex, from: cutTop(typeLine), to: seatTop },
        };
      }
      // The UUID is printed under this seat's barcode, before the next seat block.
      const nextBaseline = scan.seatLines[i + 1]?.baseline ?? Infinity;
      const uuidLine = lines.find((u) => u.baseline > l.baseline && u.baseline < nextBaseline && UUID_RE.test(u.text));
      const type = lastType as typeof lastType;
      tickets.push({
        uuid: uuidLine ? uuidLine.text.match(UUID_RE)![0].toLowerCase() : null,
        row,
        seat: Number(seat),
        ticketType: type?.ticketType ?? null,
        priceCents: type?.priceCents ?? null,
        page: pageIndex,
        top: seatTop,
        bands: [
          ...(type?.band ? [type.band] : []),
          { page: pageIndex, from: seatTop, to: seatTop + NOS_LAYOUT.seatBlockHeight },
        ],
        sourceId,
      });
    });
    pages.push({ page: pageIndex, screening: pageScreening, tickets });
  });

  if (pages.length === 0 || !screening) throw new TicketParseError("Não foram encontrados bilhetes NOS neste PDF");

  // Header: the nearest header page at or before the seat; footer: the nearest footer page at
  // or after it (a multi-page PDF built from several purchases has one of each per purchase).
  // The header ends where the page's first type line (or first seat) starts.
  const headerOf = (pi: number): TicketBand | null => {
    for (let i = pi; i >= 0; i--) {
      const s = scans[i];
      const first = s?.seatLines[0];
      if (!s || s.roomLine < 0 || !first) continue;
      const lines = textPages[i].lines;
      const room = lines[s.roomLine].baseline;
      const t = lines.filter((x) => x.baseline > room && x.baseline < first.baseline && PRICE_RE.test(x.text)).pop();
      return { page: i, from: 0, to: cutTop(t ?? first) };
    }
    return null;
  };
  const footerOf = (pi: number): TicketBand | null => {
    for (let i = pi; i < scans.length; i++) {
      const f = scans[i]?.footer;
      if (f) return { page: i, ...f };
    }
    return null;
  };
  const tickets = pages.flatMap((p) => p.tickets);
  for (const t of tickets) {
    const h = headerOf(t.page);
    const f = footerOf(t.page);
    t.bands = [...(h ? [h] : []), ...t.bands, ...(f ? [f] : [])];
  }

  return { sourceId, pages, screening, tickets };
}
