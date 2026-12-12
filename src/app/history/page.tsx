import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NoProfile } from "@/components/no-profile";
import { SessionBrowser } from "@/components/session-browser";
import { Page } from "@/components/ui";
import { getLocale, getMessages } from "@/i18n/server";
import { getCurrentUser } from "@/lib/auth";
import { ORDER_COOKIE, VIEW_COOKIE, toOrder, toView } from "@/lib/browser-prefs";
import { loadSessionRows } from "@/lib/session-rows";
import { createClient } from "@/lib/supabase/server";

/** Sessions that have left the home page (08:00 the morning after), in year sections. */
export default async function HistoryPage() {
  const [m, locale, user, jar] = await Promise.all([getMessages(), getLocale(), getCurrentUser(), cookies()]);
  if (!user) redirect("/login?next=/history");
  if (!user.profile) {
    return (
      <main className="mx-auto w-full max-w-xl space-y-3 px-4 py-10">
        <NoProfile user={user} />
      </main>
    );
  }

  const supabase = await createClient();
  const now = nowMs();
  const { data: sessions } = await supabase
    .from("sessions")
    .select("id, film_title, cinema, room, starts_at, ends_at, poster_url")
    .lt("starts_at", new Date(now).toISOString())
    .order("starts_at", { ascending: false })
    .limit(500);
  const rows = (await loadSessionRows(supabase, sessions ?? [], now)).filter((r) => r.past);

  return (
    <Page title={m.history.title} back={<Link href="/" className="text-sm text-muted hover:underline">← {m.nav.home}</Link>}>
      <SessionBrowser
        rows={rows}
        view={toView(jar.get(VIEW_COOKIE)?.value)}
        order={toOrder(jar.get(ORDER_COOKIE)?.value)}
        from="history"
        locale={locale}
        m={m}
        empty={m.history.empty}
      />
    </Page>
  );
}

function nowMs() {
  return Date.now();
}
