import { NOS_LAYOUT } from "./layout";
import type {
  ParsedPage,
  ParsedPdf,
  Pdfjs,
  ScreeningInfo,
  TextLine,
  TextPage,
  Ticket,
} from "./types";

const SEAT_RE = /Fila:\s*(\w+)\s*Lugar:\s*(\d+)/;
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
const ROOM_RE = /^(Sala.*?)\s*\/\s*(\d{1,2}:\d{2})\s*\/\s*(\d{2})-(\d{2})-(\d{4})/;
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

function parseScreening(lines: TextLine[]): ScreeningInfo & { roomLine: number } {
  const roomLine = lines.findIndex((l) => ROOM_RE.test(l.text));
  if (roomLine < 2) throw new TicketParseError("Linha da sala/hora/data não encontrada");
  const [, room, startTime, dd, mm, yyyy] = lines[roomLine].text.match(ROOM_RE)!;

  // Line 0 is the cinema; title (possibly wrapped) runs until the "Sala" line.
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

  const endLine = lines.find((l) => END_RE.test(l.text));
  const endTime = endLine ? endLine.text.match(END_RE)![1].padStart(5, "0") : null;

  return {
    cinema,
    title,
    format,
    room: room.trim(),
    date: `${yyyy}-${mm}-${dd}`,
    startTime: startTime.padStart(5, "0"),
    endTime,
    roomLine,
  };
}

/** Parse one page of a NOS ticket PDF. Returns null for pages that are not original tickets. */
export function parseTextPage(page: TextPage, pageIndex: number, sourceId: string): ParsedPage | null {
  if (page.height < NOS_LAYOUT.minPageHeight) return null;
  const seatLines = page.lines.filter((l) => SEAT_RE.test(l.text));
  if (seatLines.length === 0) return null;

  const { roomLine, ...screening } = parseScreening(page.lines);

  // Ticket type + price: the line between the "Sala" line and the first seat.
  let ticketType: string | null = null;
  let priceCents: number | null = null;
  const typeLine = page.lines
    .slice(roomLine + 1)
    .find((l) => l.baseline < seatLines[0].baseline && PRICE_RE.test(l.text));
  if (typeLine) {
    const m = typeLine.text.match(PRICE_RE)!;
    priceCents = Number(m[1]) * 100 + Number(m[2]);
    ticketType = typeLine.text.replace(PRICE_RE, "").trim() || null;
  }

  const tickets: Ticket[] = seatLines.map((l, i) => {
    const [, row, seat] = l.text.match(SEAT_RE)!;
    // The UUID is printed under this seat's barcode, before the next seat block.
    const nextBaseline = seatLines[i + 1]?.baseline ?? Infinity;
    const uuidLine = page.lines.find(
      (u) => u.baseline > l.baseline && u.baseline < nextBaseline && UUID_RE.test(u.text),
    );
    const blockTop = l.baseline - l.size * NOS_LAYOUT.ascentRatio;
    return {
      uuid: uuidLine ? uuidLine.text.match(UUID_RE)![0].toLowerCase() : null,
      row,
      seat: Number(seat),
      ticketType,
      priceCents,
      page: pageIndex,
      top: blockTop - NOS_LAYOUT.seatMargin,
      sourceId,
    };
  });

  return { page: pageIndex, screening, tickets };
}

/** Parse a whole NOS ticket PDF (any number of pages). Throws if it holds no tickets. */
export async function parseNosPdf(pdfjs: Pdfjs, data: Uint8Array, sourceId: string): Promise<ParsedPdf> {
  const textPages = await extractTextPages(pdfjs, data);
  const pages = textPages
    .map((p, i) => parseTextPage(p, i, sourceId))
    .filter((p): p is ParsedPage => p !== null);
  if (pages.length === 0) throw new TicketParseError("Não foram encontrados bilhetes NOS neste PDF");
  return {
    sourceId,
    pages,
    screening: pages[0].screening,
    tickets: pages.flatMap((p) => p.tickets),
  };
}
