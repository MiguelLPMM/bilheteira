import type { GroupMode, Ticket, TicketGroup } from "./types";

/** Row order: shorter labels first (Z before AA), then alphabetical / numeric. */
export function compareRows(a: string, b: string): number {
  const na = /^\d+$/.test(a), nb = /^\d+$/.test(b);
  if (na && nb) return Number(a) - Number(b);
  if (na !== nb) return na ? -1 : 1;
  return a.length - b.length || a.localeCompare(b);
}

/** Sort by row ascending, then seat ascending. Returns a new array. */
export function sortTickets<T extends Pick<Ticket, "row" | "seat">>(tickets: T[]): T[] {
  return [...tickets].sort((a, b) => compareRows(a.row, b.row) || a.seat - b.seat);
}

/** Split a sorted list into runs of consecutive seat numbers within the same row. */
export function runs<T extends Pick<Ticket, "row" | "seat">>(tickets: T[]): T[][] {
  const out: T[][] = [];
  for (const t of tickets) {
    const cur = out[out.length - 1];
    const prev = cur?.[cur.length - 1];
    if (prev && prev.row === t.row && t.seat === prev.seat + 1) cur.push(t);
    else out.push([t]);
  }
  return out;
}

function byRow<T extends Pick<Ticket, "row">>(tickets: T[]): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const t of tickets) {
    if (!map.has(t.row)) map.set(t.row, []);
    map.get(t.row)!.push(t);
  }
  return [...map];
}

/** Human label for a run of seats: "H14", "J15-16". */
export function runLabel(run: Pick<Ticket, "row" | "seat">[]): string {
  const a = run[0], b = run[run.length - 1];
  return a.seat === b.seat ? `${a.row}${a.seat}` : `${a.row}${a.seat}-${b.seat}`;
}

/** Group tickets of ONE film into output files: "Title", "Title - H", "Title - J15-16", "Title - H14". */
export function groupTickets(tickets: Ticket[], mode: GroupMode, title: string): TicketGroup[] {
  const sorted = sortTickets(tickets);
  if (mode === "all") return [{ name: title, tickets: sorted }];
  const out: TicketGroup[] = [];
  for (const [row, seats] of byRow(sorted)) {
    if (mode === "row") {
      out.push({ name: `${title} - ${row}`, tickets: seats });
    } else if (mode === "single") {
      for (const t of seats) out.push({ name: `${title} - ${row}${t.seat}`, tickets: [t] });
    } else {
      const parts = runs(seats);
      if (parts.length === 1) out.push({ name: `${title} - ${row}`, tickets: seats });
      else for (const p of parts) out.push({ name: `${title} - ${runLabel(p)}`, tickets: p });
    }
  }
  return out;
}

/** The same presets for any seats: one group for all (label ""), per row ("H"), per run of
 *  consecutive seats ("J15-16"; a row with one run is labelled "J"), or per seat ("H14"). */
export function groupSeats<T extends Pick<Ticket, "row" | "seat">>(tickets: T[], mode: GroupMode): { label: string; tickets: T[] }[] {
  const sorted = sortTickets(tickets);
  if (mode === "all") return sorted.length ? [{ label: "", tickets: sorted }] : [];
  return byRow(sorted).flatMap(([row, seats]) => {
    if (mode === "row") return [{ label: row, tickets: seats }];
    if (mode === "single") return seats.map((t) => ({ label: `${row}${t.seat}`, tickets: [t] }));
    const parts = runs(seats);
    return parts.length === 1 ? [{ label: row, tickets: seats }] : parts.map((p) => ({ label: runLabel(p), tickets: p }));
  });
}

/** Label for an arbitrary selection: "H14-17, J19" — used to name custom merged PDFs. */
export function selectionLabel(tickets: Pick<Ticket, "row" | "seat">[]): string {
  return runs(sortTickets(tickets)).map(runLabel).join(", ");
}

/** Remove characters that are not allowed in file names. */
export function safeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*]/g, "").trim();
}
