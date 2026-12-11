import { compareRows } from "./tickets/group";

export type GridColumn = { kind: "seat"; number: number } | { kind: "gap" };

/**
 * Seats as a grid: rows stacked in row order with nothing between them (NOS rooms skip
 * letters, so H and J are neighbours), and one column per seat number so the same number lines
 * up across rows (J15 under H15). Numbers missing in every row collapse into one narrow gap
 * column; a number missing in just one row is an empty cell there.
 */
export function seatGrid<T extends { seat_row: string; seat_number: number }>(seats: T[]) {
  const numbers = [...new Set(seats.map((s) => s.seat_number))].sort((a, b) => a - b);
  const columns: GridColumn[] = [];
  numbers.forEach((n, i) => {
    if (i && n - numbers[i - 1] > 1) columns.push({ kind: "gap" });
    columns.push({ kind: "seat", number: n });
  });
  const rowNames = [...new Set(seats.map((s) => s.seat_row))].sort(compareRows);
  const rows = rowNames.map((row) => ({
    row,
    cells: columns.map((c) =>
      c.kind === "seat" ? (seats.find((s) => s.seat_row === row && s.seat_number === c.number) ?? null) : null,
    ),
  }));
  return { columns, rows };
}
