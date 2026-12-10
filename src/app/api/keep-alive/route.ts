/**
 * Daily ping (Vercel Cron, see vercel.json) so the free Supabase project never reaches
 * 7 days without activity and gets paused. Hits PostgREST, which queries the database.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return new Response("Supabase not configured", { status: 500 });

  const res = await fetch(`${url}/rest/v1/`, { headers: { apikey: key }, cache: "no-store" });
  return Response.json({ ok: res.ok, status: res.status }, { status: res.ok ? 200 : 502 });
}
