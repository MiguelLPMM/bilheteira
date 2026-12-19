"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type Result = { ok: true } | { ok: false; error: "forbidden" | "invalid" | "generic" };

const fail = (code?: string): Result => ({
  ok: false,
  error: code === "42501" ? "forbidden" : code === "22023" || code === "23514" ? "invalid" : "generic",
});

function refresh(sessionId?: string) {
  revalidatePath("/payments");
  if (sessionId) revalidatePath(`/sessions/${sessionId}`);
}

/** Tick (or untick) people as paid: the buyer of their seat or a host. */
export async function setPaid(attendeeIds: string[], paid: boolean, sessionId?: string): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_paid", { p_attendee_ids: attendeeIds, p_paid: paid });
  refresh(sessionId);
  return error ? fail(error.code) : { ok: true };
}

/** My Revolut username and MB WAY number (empty = none / my phone). */
export async function setPaymentDetails(revolut: string, mbway: string): Promise<Result> {
  const r = revolut.trim().replace(/^@/, "");
  const p = mbway.trim();
  if (r && !/^[A-Za-z0-9._-]{2,40}$/.test(r)) return { ok: false, error: "invalid" };
  if (p && !/^\+?[0-9 ()-]{6,20}$/.test(p)) return { ok: false, error: "invalid" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_payment_details", { p_revolut: r, p_mbway: p });
  revalidatePath("/profile");
  return error ? fail(error.code) : { ok: true };
}

/** Hosts: who bought a ticket (null = whoever uploaded its PDF). */
export async function setTicketBuyer(sessionId: string, ticketId: string, buyerId: string | null): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("tickets").update({ buyer_id: buyerId }).eq("id", ticketId).eq("session_id", sessionId).select("id");
  revalidatePath(`/sessions/${sessionId}/manage`);
  refresh(sessionId);
  if (error) return fail(error.code);
  return data?.length ? { ok: true } : { ok: false, error: "forbidden" };
}
