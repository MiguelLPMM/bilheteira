import { describe, expect, it } from "vitest";
import { computeDebts, type MoneyRow, plainEuros } from "./debts";

let n = 0;
const seat = (buyer: string, person: string | null, price: number | null, extra: Partial<MoneyRow> = {}): MoneyRow => ({
  sessionId: "s",
  ticketId: `t${++n}`,
  ticketType: null,
  priceCents: price,
  buyerId: buyer,
  buyerName: buyer.toUpperCase(),
  attendeeId: person ? `att-${person}` : null,
  profileId: person,
  personName: person,
  paid: false,
  ...extra,
});

const owes = (rows: MoneyRow[]) =>
  computeDebts(rows).map((d) => `${d.debtorName}>${d.creditorName}:${d.amountCents}${d.paid ? " paid" : ""}`).sort();

describe("computeDebts", () => {
  it("each person owes the buyer of their seat; the buyer owes nothing; empty seats nobody", () => {
    expect(owes([seat("ana", "ana", 1000), seat("ana", "rui", 1000), seat("ana", "zé", 1000), seat("ana", null, 1000)])).toEqual([
      "rui>ANA:1000",
      "zé>ANA:1000",
    ]);
  });

  it("uses the real price of 1=2 seats (one price per pair, split over the purchase)", () => {
    const t = { ticketType: "Cartão NOS (1=2)" };
    expect(owes([seat("ana", "ana", 1000, t), seat("ana", "rui", 1000, t), seat("ana", "zé", 1000, t)])).toEqual([
      "rui>ANA:667",
      "zé>ANA:666", // 20,00 € over 3 seats: leftover cents go to the first ones
    ]);
  });

  it("splits a buyer's 1=2 purchase within its own session, not across sessions", () => {
    const t = { ticketType: "Cartão NOS (1=2)" }, b = { sessionId: "b" };
    const rows = [seat("ana", "ana", 1350), seat("ana", "rui", 1350), seat("ana", "ana", 1090, { ...t, ...b }), seat("ana", "rui", 1090, { ...t, ...b })];
    expect(computeDebts(rows).map((d) => `${d.sessionId}:${d.amountCents}`).sort()).toEqual(["b:545", "s:1350"]);
  });

  it("two buyers on each other's tickets: only the difference", () => {
    expect(owes([seat("ana", "rui", 1000), seat("rui", "ana", 700), seat("rui", "rui", 700)])).toEqual(["rui>ANA:300"]);
    const even = computeDebts([seat("ana", "rui", 1000), seat("rui", "ana", 1000)]);
    expect(even).toEqual([]);
    const [net] = computeDebts([seat("ana", "rui", 1000), seat("rui", "ana", 700)]);
    expect(net.attendeeIds.sort()).toEqual(["att-ana", "att-rui"]); // ticking settles both
  });

  it("keeps paid people (marked) and flags missing prices", () => {
    expect(owes([seat("ana", "rui", 1000, { paid: true })])).toEqual(["rui>ANA:1000 paid"]);
    const [d] = computeDebts([seat("ana", "rui", null)]);
    expect(d.unknownPrice).toBe(true);
  });

  it("writes amounts for pasting", () => {
    expect(plainEuros(750)).toBe("7,50");
    expect(plainEuros(1000)).toBe("10,00");
  });
});
