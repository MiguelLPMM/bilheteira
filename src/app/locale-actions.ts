"use server";

import { getCurrentUser } from "@/lib/auth";
import { isLocale } from "@/i18n/messages";
import { createClient } from "@/lib/supabase/server";

/** Remember my language on my profile (push notifications and my calendar feed use it). */
export async function saveLocale(locale: string): Promise<void> {
  if (!isLocale(locale)) return;
  const user = await getCurrentUser();
  if (!user?.profile) return;
  const supabase = await createClient();
  await supabase.rpc("set_my_locale", { p_locale: locale });
}
