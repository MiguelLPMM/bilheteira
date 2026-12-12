/**
 * What each seat really cost. NOS prints the full price on every "(1=2)" ticket (Cartão NOS,
 * WTF: both are 2 for 1 at the room's price), but those come in pairs and each pair costs one
 * price. When someone's purchase has
 * any 1=2 tickets, what they paid in total (one price per 1=2 pair plus every other ticket
 * at its price) is split evenly over all their seats: the seats were bought together, so
 * nobody's seat is "the free one". Purchases without 1=2 tickets keep their printed prices.
 * Tickets are grouped by buyer (whoever uploaded them).
 */
export interface PricedTicket {
  id: string;
  ticketType: string | null;
  priceCents: number | null;
  /** Who bought (uploaded) it; different buyers' tickets are never mixed. */
  buyer: string | null;
}

export const isTwoForOne = (type: string | null) => !!type && /1\s*=\s*2/.test(type);

export function effectivePrices(tickets: PricedTicket[]): Map<string, number | null> {
  const out = new Map<string, number | null>();
  const byBuyer = new Map<string, PricedTicket[]>();
  for (const t of tickets) {
    out.set(t.id, t.priceCents);
    if (t.priceCents == null) continue;
    const key = t.buyer ?? "";
    byBuyer.set(key, [...(byBuyer.get(key) ?? []), t]);
  }

  for (const list of byBuyer.values()) {
    if (!list.some((t) => isTwoForOne(t.ticketType))) continue;
    // 1=2 tickets by price: any two of them (whatever the card) make a pair.
    const pairs = new Map<number, number>();
    let paid = 0;
    for (const t of list) {
      if (!isTwoForOne(t.ticketType)) {
        paid += t.priceCents!;
        continue;
      }
      pairs.set(t.priceCents!, (pairs.get(t.priceCents!) ?? 0) + 1);
    }
    for (const [price, n] of pairs) paid += Math.ceil(n / 2) * price;
    // Leftover cents go to the first seats, so the seats add up to what was paid.
    const base = Math.floor(paid / list.length);
    const extra = paid - base * list.length;
    list.forEach((t, i) => out.set(t.id, base + (i < extra ? 1 : 0)));
  }
  return out;
}
