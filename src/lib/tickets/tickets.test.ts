/**
 * Engine tests against real NOS tickets. The PDFs are real, valid tickets, so they are NOT
 * committed (fixtures/ is gitignored). Layout of TICKETS_FIXTURE_DIR
 * (default fixtures/doomsday):
 *   *.pdf                                     original NOS purchase PDFs
 *   expected/{all,row,split,single}/*.pdf     reference cut tickets to compare against
 * and fixtures/odisseia: 1lugar.pdf (one seat) and 6lugares.pdf (three pages; header on the
 * first, footer on the last, a type line before every seat).
 */
import fs from "node:fs";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import * as pdfjsLegacy from "pdfjs-dist/legacy/build/pdf.mjs";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  type Pdfjs,
  type Ticket,
  buildTicketsPdf,
  groupSeats,
  groupTickets,
  mergePdfs,
  parseNosPdf,
  renderPdfPage,
  screeningTimes,
  selectionLabel,
  sortTickets,
} from ".";

const pdfjs = pdfjsLegacy as unknown as Pdfjs;
const DIR = path.resolve(process.env.TICKETS_FIXTURE_DIR ?? "fixtures/doomsday");
const hasFixtures = fs.existsSync(DIR);
const originals = hasFixtures
  ? fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith(".pdf")).sort()
  : [];
const read = (p: string) => new Uint8Array(fs.readFileSync(p));

async function loadAll() {
  const sources = new Map<string, Uint8Array>();
  const tickets: Ticket[] = [];
  for (const f of originals) {
    const bytes = read(path.join(DIR, f));
    sources.set(f, bytes);
    tickets.push(...(await parseNosPdf(pdfjs, bytes, f)).tickets);
  }
  return { sources, tickets };
}

async function png(bytes: Uint8Array, pageIndex = 0) {
  const c = await renderPdfPage(pdfjs, bytes, (w, h) => createCanvas(w, h), { pageIndex, scale: 2 });
  return c.getContext("2d").getImageData(0, 0, c.width, c.height);
}

describe("time", () => {
  it("converts Lisbon wall time in winter and summer", () => {
    expect(screeningTimes({ date: "2026-12-16", startTime: "20:10", endTime: "23:10" })).toEqual({
      startsAt: new Date("2026-12-16T20:10:00Z"),
      endsAt: new Date("2026-12-16T23:10:00Z"),
    });
    expect(screeningTimes({ date: "2026-07-01", startTime: "21:00", endTime: null }).startsAt).toEqual(
      new Date("2026-07-01T20:00:00Z"),
    );
  });
  it("puts an end before the start on the next day", () => {
    expect(screeningTimes({ date: "2026-12-31", startTime: "23:40", endTime: "02:15" }).endsAt).toEqual(
      new Date("2027-01-01T02:15:00Z"),
    );
  });
});

describe("grouping", () => {
  const t = (row: string, seat: number) => ({ row, seat }) as Ticket;
  it("sorts rows by length then letter, seats numerically", () => {
    const s = sortTickets([t("AA", 1), t("J", 2), t("H", 10), t("H", 9), t("Z", 1)]);
    expect(s.map((x) => `${x.row}${x.seat}`)).toEqual(["H9", "H10", "J2", "Z1", "AA1"]);
  });
  it("labels selections as runs", () => {
    expect(selectionLabel([t("J", 20), t("H", 14), t("H", 15), t("J", 15), t("J", 16)])).toBe(
      "H14-15, J15-16, J20",
    );
  });
  it("groups any seats by the presets", () => {
    const seats = [t("J", 20), t("H", 14), t("H", 15), t("J", 15), t("J", 16)];
    const labels = (mode: "all" | "row" | "split" | "single") => groupSeats(seats, mode).map((g) => `${g.label}:${g.tickets.length}`);
    expect(labels("all")).toEqual([":5"]);
    expect(labels("row")).toEqual(["H:2", "J:3"]);
    expect(labels("split")).toEqual(["H:2", "J15-16:2", "J20:1"]);
    expect(labels("single")).toEqual(["H14:1", "H15:1", "J15:1", "J16:1", "J20:1"]);
  });
});

describe.skipIf(!hasFixtures)("NOS tickets (fixtures)", () => {
  it("parses screening info, seats, uuids and prices", async () => {
    const parsed = await parseNosPdf(pdfjs, read(path.join(DIR, "H14H21.pdf")), "H14H21.pdf");
    expect(parsed.screening).toEqual({
      cinema: "Cinemas NOS NorteShopping",
      title: "Vingadores - Doomsday",
      format: "XLVISION ATMOS INFINITY",
      room: "Sala NOS XL vision",
      date: "2026-12-16",
      startTime: "20:10",
      endTime: "23:10",
    });
    expect(parsed.tickets.map((x) => [x.row, x.seat, x.uuid, x.priceCents, x.ticketType])).toEqual([
      ["H", 14, "ebffc014-297e-4f2d-81af-6b6f79ebdca0", 1090, "Cartão NOS (1=2) NOS Vision"],
      ["H", 21, "e64f6551-0c41-4ead-b530-9b6dd402e700", 1090, "Cartão NOS (1=2) NOS Vision"],
    ]);
  });

  it("finds the reference cut positions (text block top − 5)", async () => {
    const { tickets } = await loadAll();
    expect(tickets).toHaveLength(14);
    for (const t of tickets) {
      const expected = t.seat === tickets.find((x) => x.sourceId === t.sourceId)!.seat ? 210.19 : 430.19;
      expect(Math.abs(t.top - expected)).toBeLessThan(0.5);
    }
  });

  it("names groups like the reference output", async () => {
    const { tickets } = await loadAll();
    for (const mode of ["all", "row", "split", "single"] as const) {
      const refDir = path.join(DIR, "expected", mode);
      if (!fs.existsSync(refDir)) continue;
      const expected = fs.readdirSync(refDir).map((f) => f.replace(/\.pdf$/, "")).sort();
      const names = groupTickets(tickets, mode, "Doomsday").map((g) => g.name).sort();
      expect(names, mode).toEqual(expected);
    }
  });

  it("cuts tickets identical to the reference output", async () => {
    const { sources, tickets } = await loadAll();
    const refDir = path.join(DIR, "expected", "single");
    for (const g of groupTickets(tickets, "single", "Doomsday")) {
      const refFile = path.join(refDir, `${g.name}.pdf`);
      if (!fs.existsSync(refFile)) continue;
      const [a, b] = await Promise.all([png(await buildTicketsPdf(g.tickets, sources)), png(read(refFile))]);
      expect([a.width, a.height], g.name).toEqual([b.width, b.height]);
      let diff = 0;
      for (let i = 0; i < a.data.length; i++) diff += Math.abs(a.data[i] - b.data[i]);
      const meanDiff = diff / a.data.length;
      expect(meanDiff, g.name).toBeLessThan(1); // 0–255 scale; anti-aliasing noise only
    }
  });

  it("reads every page of a multi-page purchase", async () => {
    // Simulate a 4-ticket purchase: two pages in one PDF.
    const multi = await PDFDocument.create();
    for (const f of ["H14H21.pdf", "J15J20.pdf"]) {
      const src = await PDFDocument.load(read(path.join(DIR, f)));
      const [p] = await multi.copyPages(src, [0]);
      multi.addPage(p);
    }
    const bytes = await multi.save();
    const parsed = await parseNosPdf(pdfjs, bytes, "multi");
    expect(parsed.tickets.map((t) => [t.page, `${t.row}${t.seat}`])).toEqual([
      [0, "H14"], [0, "H21"], [1, "J15"], [1, "J20"],
    ]);
    const out = await PDFDocument.load(await buildTicketsPdf(sortTickets(parsed.tickets), new Map([["multi", bytes]])));
    expect(out.getPageCount()).toBe(4);
  });

  it("merges single-ticket PDFs in order", async () => {
    const { sources, tickets } = await loadAll();
    const sorted = sortTickets(tickets).slice(0, 3);
    const singles = await Promise.all(sorted.map((t) => buildTicketsPdf([t], sources)));
    const merged = await PDFDocument.load(await mergePdfs(singles));
    expect(merged.getPageCount()).toBe(3);
  });
});

const ODI = path.resolve("fixtures/odisseia");
describe.skipIf(!fs.existsSync(ODI))("NOS tickets over several pages (fixtures)", () => {
  const load = async (f: string) => {
    const bytes = read(path.join(ODI, f));
    return { bytes, parsed: await parseNosPdf(pdfjs, bytes, f) };
  };

  it("reads a one-seat purchase with a non-'Sala' room", async () => {
    const { parsed } = await load("1lugar.pdf");
    expect(parsed.screening).toEqual({
      cinema: "Cinemas NOS Mar Matosinhos Shopping",
      title: "A Odisseia",
      format: "IMAX",
      room: "IMAX",
      date: "2026-07-18",
      startTime: "00:10",
      endTime: "03:18",
    });
    expect(parsed.tickets.map((t) => [t.row, t.seat, t.uuid, t.priceCents, t.ticketType])).toEqual([
      ["J", 15, "1b0512ee-6f41-4a25-931b-3c21b6a9e700", 1350, "Bilhete IMAX"],
    ]);
  });

  it("reads seats on pages without header or footer", async () => {
    const { parsed } = await load("6lugares.pdf");
    expect(parsed.screening.endTime).toBe("03:18");
    expect(parsed.pages.map((p) => [p.page, p.screening ? "header" : "-", p.tickets.map((t) => t.seat)])).toEqual([
      [0, "header", [18, 19]],
      [1, "-", [20, 21]],
      [2, "-", [22, 23]],
    ]);
    expect(parsed.tickets.every((t) => t.uuid && t.priceCents === 1350 && t.ticketType === "Bilhete IMAX")).toBe(true);
    expect(new Set(parsed.tickets.map((t) => t.uuid)).size).toBe(6);
  });

  it("cuts every seat with the first page's header and the last page's footer", async () => {
    const { bytes, parsed } = await load("6lugares.pdf");
    for (const t of parsed.tickets) {
      const pages = t.bands.map((b) => b.page);
      expect(pages[0], `${t.row}${t.seat}`).toBe(0); // header
      expect(pages[pages.length - 1], `${t.row}${t.seat}`).toBe(2); // footer
      expect(t.bands).toHaveLength(4); // header, type line, seat block, footer
    }
    const one = await load("1lugar.pdf");
    const height = (b: { from: number; to: number }[]) => b.reduce((s, x) => s + x.to - x.from, 0);
    // Same NOS layout → a seat from page 2 is cut to the same size as the one-seat purchase.
    expect(Math.abs(height(parsed.tickets[5].bands) - height(one.parsed.tickets[0].bands))).toBeLessThan(15);

    const out = await buildTicketsPdf(parsed.tickets, new Map([["6lugares.pdf", bytes]]));
    expect((await PDFDocument.load(out)).getPageCount()).toBe(6);
    // Our own cut output is not mistaken for an original NOS PDF.
    await expect(parseNosPdf(pdfjs, out, "cut")).rejects.toThrow();
  });
});
