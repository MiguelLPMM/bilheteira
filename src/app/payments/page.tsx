import Link from "next/link";
import { redirect } from "next/navigation";
import { NoProfile } from "@/components/no-profile";
import { Page, Section, cls } from "@/components/ui";
import { getLocale, getMessages } from "@/i18n/server";
import { getCurrentUser } from "@/lib/auth";
import { formatDay } from "@/lib/format";
import { loadDebts, loadPayDetails } from "@/lib/payments";
import { createClient } from "@/lib/supabase/server";
import { DebtList, PayBoxes } from "./debt-views";

/** Everything I owe (paid all at once per person) and what others owe me. */
export default async function PaymentsPage() {
  const [m, locale, user] = await Promise.all([getMessages(), getLocale(), getCurrentUser()]);
  if (!user) redirect("/login?next=/payments");
  if (!user.profile) {
    return (
      <main className="mx-auto w-full max-w-xl space-y-3 px-4 py-10">
        <NoProfile user={user} />
      </main>
    );
  }
  const me = user.profile.id;
  const supabase = await createClient();
  const debts = await loadDebts(supabase);
  const iOwe = debts.filter((d) => d.debtorProfileId === me && !d.paid);
  // What's owed to me: sessions where someone still owes, with everyone there (to untick too).
  const openSessions = new Set(debts.filter((d) => d.creditorId === me && !d.paid).map((d) => d.sessionId));
  const owedToMe = debts.filter((d) => d.creditorId === me && openSessions.has(d.sessionId));

  const sessionIds = [...new Set([...iOwe, ...owedToMe].map((d) => d.sessionId))];
  const [details, sessionRows] = await Promise.all([
    loadPayDetails(supabase, iOwe.map((d) => d.creditorId)),
    sessionIds.length
      ? supabase.from("sessions").select("id, film_title, starts_at").in("id", sessionIds).order("starts_at")
      : Promise.resolve({ data: [] as { id: string; film_title: string; starts_at: string }[] }),
  ]);
  const sessions = sessionRows.data ?? [];
  const films = new Map(sessions.map((s) => [s.id, `${s.film_title} (${formatDay(new Date(s.starts_at), locale)})`]));

  return (
    <Page title={m.pay.title} back={<Link href="/" className="text-sm text-muted hover:underline">← {m.nav.home}</Link>}>
      <Section title={m.pay.myDebts}>
        {iOwe.length ? <PayBoxes debts={debts} me={me} films={films} details={details} locale={locale} m={m} othersToggle /> : <p className={cls.muted}>{m.pay.nothingOwed}</p>}
      </Section>

      <Section title={m.pay.owedToMe}>
        {owedToMe.length === 0 && <p className={cls.muted}>{m.pay.nobodyOwes}</p>}
        {sessions
          .filter((s) => openSessions.has(s.id))
          .map((s) => (
            <div key={s.id} className="space-y-1">
              <Link href={`/sessions/${s.id}`} className="text-sm font-medium hover:underline">{films.get(s.id)}</Link>
              <DebtList debts={owedToMe.filter((d) => d.sessionId === s.id)} locale={locale} m={m} showCreditor={false} canTick={() => true} />
            </div>
          ))}
      </Section>

      <p className="text-sm">
        <Link href="/profile#pay" className="underline">{m.pay.details}</Link>
      </p>
    </Page>
  );
}
