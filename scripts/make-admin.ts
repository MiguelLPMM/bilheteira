/**
 * Make someone a site admin, creating their profile if needed.
 *
 *   npm run make-admin -- <email> <first name> <last name>
 *
 * Uses SUPABASE_SECRET_KEY from .env.local. If the email already belongs to a profile, that
 * profile is promoted (names are ignored). The person logs in with that email (code or Google)
 * and is linked to the profile automatically.
 */
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../src/lib/supabase/database.types";

async function main() {
  const [email, firstName, lastName] = process.argv.slice(2);
  if (!email || !firstName || !lastName) {
    console.error("Usage: npm run make-admin -- <email> <first name> <last name>");
    process.exit(1);
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set");
  const db = createClient<Database>(url, key, { auth: { persistSession: false } });

  const { data: existing, error: findErr } = await db
    .from("profile_emails")
    .select("profile_id")
    .ilike("email", email)
    .maybeSingle();
  if (findErr) throw findErr;

  let profileId = existing?.profile_id;
  if (!profileId) {
    const { data: profile, error } = await db
      .from("profiles")
      .insert({ first_name: firstName, last_name: lastName })
      .select("id")
      .single();
    if (error) throw error;
    profileId = profile.id;
    const { error: emailErr } = await db.from("profile_emails").insert({ profile_id: profileId, email });
    if (emailErr) throw emailErr;
    console.log(`Created profile ${firstName} ${lastName}`);
  } else {
    console.log("Profile already exists for that email");
  }

  const { error } = await db.from("site_admins").upsert({ profile_id: profileId });
  if (error) throw error;
  console.log(`Site admin: ${email} (profile ${profileId})`);
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
