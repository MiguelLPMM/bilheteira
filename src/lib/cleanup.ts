import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabase/database.types";
import { FILES_KEPT_FOR } from "./timeline";

/** Every object in a bucket folder (one session's files). */
async function folder(admin: SupabaseClient<Database>, bucket: string, prefix: string): Promise<string[]> {
  const paths: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error) throw error;
    paths.push(...(data ?? []).filter((f) => f.id).map((f) => `${prefix}/${f.name}`));
    if (!data || data.length < 1000) return paths;
  }
}

/**
 * Deletes the ticket files (cut tickets and original PDFs) of sessions that started more than
 * 7 days ago, unless the session keeps them. The session, list and seats stay as history.
 */
export async function cleanupFiles(admin: SupabaseClient<Database>, now: number) {
  const { data: due, error } = await admin
    .from("sessions")
    .select("id")
    .eq("keep_files", false)
    .is("files_deleted_at", null)
    .lt("starts_at", new Date(now - FILES_KEPT_FOR).toISOString());
  if (error) throw error;

  const done: string[] = [];
  for (const { id } of due ?? []) {
    for (const bucket of ["tickets", "originals"]) {
      const paths = await folder(admin, bucket, id);
      for (let i = 0; i < paths.length; i += 100) {
        const { error: rmError } = await admin.storage.from(bucket).remove(paths.slice(i, i + 100));
        if (rmError) throw rmError;
      }
    }
    await admin.from("tickets").update({ png_path: null, pdf_path: null }).eq("session_id", id);
    // Uploading the same PDF again later must be possible, so its fingerprint goes too.
    await admin.from("source_files").delete().eq("session_id", id);
    await admin.from("sessions").update({ files_deleted_at: new Date(now).toISOString() }).eq("id", id);
    done.push(id);
  }
  return done;
}
