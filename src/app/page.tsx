import Link from "next/link";
import { cls } from "@/components/ui";
import { getLocale, getMessages } from "@/i18n/server";
import { fmt } from "@/i18n/messages";
import { getCurrentUser } from "@/lib/auth";
import { formatSessionTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export default async function Home() {
  const [m, user] = await Promise.all([getMessages(), getCurrentUser()]);

  if (!user) {
    return (
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-4 py-16 text-center">
        <p className="text-5xl">🎟️</p>
        <h1 className="text-3xl font-bold">{m.home.guestTitle}</h1>
        <p className="text-muted">{m.home.guestText}</p>
        <Link href="/login" className="rounded-md bg-accent px-5 py-2 font-medium text-accent-foreground">
          {m.nav.login}
        </Link>
      </main>
    );
  }

  if (!user.profile) {
    return (
      <main className="mx-auto w-full max-w-xl space-y-3 px-4 py-10">
        <div className="space-y-2 rounded-lg border border-border bg-card p-5">
          <h1 className="text-lg font-semibold">{m.home.noProfileTitle}</h1>
          <p className="text-sm text-muted">{fmt(m.home.noProfileText, { email: user.email ?? "" })}</p>
        </div>
      </main>
    );
  }

  // Temporary list (phase 4b); phase 5 turns this into session cards with countdowns.
  const supabase = await createClient();
  const since = hoursAgo(24);
  const [locale, { data: sessions }, { data: canCreate }] = await Promise.all([
    getLocale(),
    supabase
      .from("sessions")
      .select("id, film_title, cinema, starts_at, ends_at")
      .gte("starts_at", since)
      .order("starts_at")
      .limit(50),
    supabase.rpc("my_session_groups"),
  ]);
  const hosting = await Promise.all(
    (sessions ?? []).map(async (s) => (await supabase.rpc("is_host", { p_session_id: s.id })).data === true),
  );

  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">{fmt(m.home.welcome, { name: user.profile.firstName })}</h1>
        {((canCreate ?? []).length > 0 || user.isSiteAdmin) && (
          <Link href="/sessions/new" className={cls.button}>{m.session.newButton}</Link>
        )}
      </div>
      {(sessions ?? []).length === 0 ? (
        <p className="text-muted">{m.home.sessionsSoon}</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {(sessions ?? []).map((s, i) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
              <span className="font-medium">{s.film_title}</span>
              <span className={cls.muted}>
                {formatSessionTime(new Date(s.starts_at), s.ends_at ? new Date(s.ends_at) : null, locale)}
              </span>
              {hosting[i] && (
                <Link href={`/sessions/${s.id}/manage`} className={`${cls.ghost} ml-auto border border-border`}>
                  {m.session.manage}
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

/** ISO time some hours ago (request time; pages here are dynamic). */
function hoursAgo(hours: number) {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}
