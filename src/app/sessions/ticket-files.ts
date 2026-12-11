"use server";

import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export type TicketAction = "view" | "download_png" | "download_pdf" | "copy" | "share";

export type TicketFilesResult =
  | { ok: true; files: { id: string; url: string }[] }
  | { ok: false; error: "auth" | "missing" | "generic" };

/**
 * Short-lived links to ticket files I'm allowed to open, fetched right when I act (so they
 * never expire on an open page), and the action written to the access log as me.
 */
export async function ticketFiles(
  sessionId: string,
  ticketIds: string[],
  kind: "png" | "pdf",
  action: TicketAction,
): Promise<TicketFilesResult> {
  const user = await getCurrentUser();
  if (!user?.profile) return { ok: false, error: "auth" };
  const supabase = await createClient();
  const { data: rows, error } = await supabase.rpc("accessible_tickets", { p_session_id: sessionId });
  if (error) return { ok: false, error: "generic" };
  const wanted = new Set(ticketIds);
  const chosen = (rows ?? []).filter((r) => wanted.has(r.ticket_id));
  const paths = chosen.map((r) => (kind === "png" ? r.png_path : r.pdf_path));
  if (!chosen.length || paths.some((p) => !p)) return { ok: false, error: "missing" };

  const { data: signed, error: signError } = await supabase.storage.from("tickets").createSignedUrls(paths as string[], 300);
  if (signError || !signed || signed.some((s) => !s.signedUrl)) return { ok: false, error: "generic" };

  await supabase.from("access_log").insert(
    chosen.map((r) => ({ session_id: sessionId, ticket_id: r.ticket_id, profile_id: user.profile!.id, action })),
  );
  const urlOf = new Map(signed.map((s) => [s.path, s.signedUrl as string]));
  return { ok: true, files: chosen.map((r, i) => ({ id: r.ticket_id, url: urlOf.get(paths[i]!) ?? (signed[i].signedUrl as string) })) };
}
