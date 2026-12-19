/** Loading who owes whom (server side): money_rows → computeDebts, plus creditors' payment details. */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { type Debt, computeDebts } from "./debts";

type Client = SupabaseClient<Database>;

export interface PayDetails {
  revolut: string | null;
  mbway: string | null;
}

/** Debts in these sessions (all sessions I'm part of when omitted). */
export async function loadDebts(supabase: Client, sessionIds?: string[]): Promise<Debt[]> {
  const { data } = await supabase.rpc("money_rows", sessionIds ? { p_session_ids: sessionIds } : {});
  return computeDebts(
    (data ?? []).map((r) => ({
      sessionId: r.session_id,
      ticketId: r.ticket_id,
      ticketType: r.ticket_type,
      priceCents: r.price_cents,
      buyerId: r.buyer_id,
      buyerName: r.buyer_name,
      attendeeId: r.attendee_id,
      profileId: r.profile_id,
      personName: r.person_name,
      paid: r.paid,
    })),
  );
}

/** Revolut / MB WAY of people I owe (others are left out by the database). */
export async function loadPayDetails(supabase: Client, profileIds: string[]): Promise<Map<string, PayDetails>> {
  if (!profileIds.length) return new Map();
  const { data } = await supabase.rpc("payment_details", { p_profile_ids: [...new Set(profileIds)] });
  return new Map((data ?? []).map((d) => [d.profile_id, { revolut: d.revolut_username, mbway: d.mbway_phone }]));
}
