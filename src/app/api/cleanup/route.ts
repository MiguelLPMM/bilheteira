import { cleanupFiles } from "@/lib/cleanup";
import { createAdminClient } from "@/lib/supabase/admin";

/** Daily (Vercel Cron, see vercel.json): deletes ticket files 7 days after each session. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  try {
    const sessions = await cleanupFiles(createAdminClient(), Date.now());
    return Response.json({ ok: true, sessions: sessions.length });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
