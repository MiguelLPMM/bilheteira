import "server-only";
import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import type { Database } from "./database.types";

/** Supabase client for Server Components, Server Functions and Route Handlers, acting as the
 *  logged-in user (RLS applies). Create one per request. */
export async function createClient() {
  // Supabase compares token expiry with the current time; tell Next.js this runs per request
  // (not during prerendering). Resolves immediately at request time.
  await io();
  const cookieStore = await cookies();
  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Called from a Server Component, where cookies are read-only. The proxy refreshes
            // the session on every request, so this can be ignored.
          }
        },
      },
    },
  );
}
