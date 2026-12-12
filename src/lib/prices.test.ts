import { describe, expect, it } from "vitest";
import { effectivePrices, isTwoForOne } from "./prices";

const card = "Cartão NOS (1=2) NOS Vision";
const t = (id: string, buyer: string, ticketType: string | null = card, priceCents: number | null = 1090) => ({ id, buyer, ticketType, priceCents });
const get = (p: Map<string, number | null>, ids: string[]) => ids.map((id) => p.get(id));

describe("effectivePrices", () => {
  it("recognises 1=2 tickets", () => {
    expect(isTwoForOne(card)).toBe(true);
    expect(isTwoForOne("WTF (1=2).")).toBe(true);
    expect(isTwoForOne("Bilhete IMAX")).toBe(false);
    expect(isTwoForOne(null)).toBe(false);
  });

  it("halves 1=2 pairs", () => {
    expect(get(effectivePrices([t("a", "x"), t("b", "x")]), ["a", "b"])).toEqual([545, 545]);
  });

  it("splits a purchase with 1=2 and normal tickets evenly", () => {
    // One 1=2 pair (10,90) + a normal ticket (7,40) = 18,30 paid -> 6,10 each.
    const p = effectivePrices([t("a", "x"), t("b", "x"), t("c", "x", "Bilhete Normal", 740)]);
    expect(get(p, ["a", "b", "c"])).toEqual([610, 610, 610]);
  });

  it("pairs Cartão NOS and WTF tickets together (both 2 for 1)", () => {
    const p = effectivePrices([t("a", "x"), t("b", "x", "WTF (1=2) NOS Vision"), t("c", "x", "Bilhete Normal", 740)]);
    expect(get(p, ["a", "b", "c"])).toEqual([610, 610, 610]);
  });

  it("keeps printed prices for purchases without 1=2 and never mixes buyers", () => {
    const p = effectivePrices([
      t("a", "x", "Bilhete IMAX", 1350),
      t("b", "x", "Estudante", 715),
      t("c", "y"),
      t("d", "y"),
    ]);
    expect(get(p, ["a", "b", "c", "d"])).toEqual([1350, 715, 545, 545]);
  });

  it("leaves tickets without a price alone", () => {
    const p = effectivePrices([t("a", "x"), t("b", "x"), t("c", "x", "Convite", null)]);
    expect(get(p, ["a", "b", "c"])).toEqual([545, 545, null]);
  });
});
