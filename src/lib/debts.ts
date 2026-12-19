/**
 * Who owes whom for a session's seats. Each seat is paid to its buyer, at its real price
 * (`effectivePrices`: 1=2 pairs split evenly). A buyer owes nothing for their own seats; two
 * buyers sitting on each other's tickets cancel out (only the difference is owed). Each person
 * on the list is paid up or not as a whole (attendees.paid_at).
 */
import { effectivePrices } from "./prices";

export interface MoneyRow {
  sessionId: string;
  ticketId: string;
  ticketType: string | null;
  priceCents: number | null;
  buyerId: string | null;
  buyerName: string | null;
  attendeeId: string | null;
  profileId: string | null;
  personName: string | null;
  paid: boolean;
}

export interface Debt {
  sessionId: string;
  creditorId: string;
  creditorName: string;
  /** The person who owes (their profile; guests have one too). */
  debtorProfileId: string | null;
  debtorName: string;
  amountCents: number;
  /** Some seat had no price: the amount is a lower bound. */
  unknownPrice: boolean;
  paid: boolean;
  /** People to tick when this is settled (both sides when two debts cancel out). */
  attendeeIds: string[];
}

export function computeDebts(rows: MoneyRow[]): Debt[] {
  const out: Debt[] = [];
  const bySession = new Map<string, MoneyRow[]>();
  for (const r of rows) bySession.set(r.sessionId, [...(bySession.get(r.sessionId) ?? []), r]);

  for (const [sessionId, list] of bySession) {
    // Per session: a buyer's 1=2 pairs are split over that purchase only.
    const prices = effectivePrices(list.map((r) => ({ id: r.ticketId, ticketType: r.ticketType, priceCents: r.priceCents, buyer: r.buyerId })));
    const debts = new Map<string, Debt>();
    for (const r of list) {
      if (!r.attendeeId || !r.buyerId || r.profileId === r.buyerId) continue;
      const who = r.profileId ?? `a:${r.attendeeId}`;
      const key = `${who}>${r.buyerId}`;
      const price = prices.get(r.ticketId);
      const d = debts.get(key) ?? {
        sessionId,
        creditorId: r.buyerId,
        creditorName: r.buyerName ?? "?",
        debtorProfileId: r.profileId,
        debtorName: r.personName ?? "?",
        amountCents: 0,
        unknownPrice: false,
        paid: r.paid,
        attendeeIds: [r.attendeeId],
      };
      if (price == null) d.unknownPrice = true;
      else d.amountCents += price;
      debts.set(key, d);
    }

    // Two people who each owe the other (both still unpaid): only the difference is owed.
    for (const [key, d] of debts) {
      if (d.paid || !d.debtorProfileId) continue;
      const back = debts.get(`${d.creditorId}>${d.debtorProfileId}`);
      if (!back || back.paid || !debts.has(key)) continue;
      const [big, small] = d.amountCents >= back.amountCents ? [d, back] : [back, d];
      debts.delete(`${small.debtorProfileId}>${small.creditorId}`);
      if (big.amountCents === small.amountCents) {
        debts.delete(`${big.debtorProfileId}>${big.creditorId}`);
        continue;
      }
      big.amountCents -= small.amountCents;
      big.unknownPrice ||= small.unknownPrice;
      big.attendeeIds = [...big.attendeeIds, ...small.attendeeIds];
    }
    out.push(...debts.values());
  }
  return out;
}

/** "7,50" (for pasting into a payment app). */
export const plainEuros = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
