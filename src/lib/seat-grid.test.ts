import { describe, expect, it } from "vitest";
import { seatGrid } from "./seat-grid";

describe("seatGrid", () => {
  it("stacks rows in order and lines up seat numbers, collapsing shared gaps", () => {
    const seats = [["J", 19], ["H", 14], ["J", 15], ["J", 16], ["H", 15], ["H", 16], ["J", 20], ["K", 30]]
      .map(([r, n]) => ({ seat_row: r as string, seat_number: n as number }));
    const { columns, rows } = seatGrid(seats);
    expect(columns.map((c) => (c.kind === "gap" ? "·" : c.number)).join(" ")).toBe("14 15 16 · 19 20 · 30");
    expect(rows.map((r) => `${r.row}: ${r.cells.map((c) => (c ? c.seat_number : "_")).join(" ")}`)).toEqual([
      "H: 14 15 16 _ _ _ _ _",
      "J: _ 15 16 _ 19 20 _ _",
      "K: _ _ _ _ _ _ _ 30",
    ]);
  });
});
