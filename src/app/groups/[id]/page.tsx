import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Countdown } from "@/components/countdown";
import { Page, Section, cls } from "@/components/ui";
import { fmt } from "@/i18n/messages";
import { getLocale, getMessages } from "@/i18n/server";
import { getAdminContext } from "@/lib/admin";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { hiddenFrom } from "@/lib/timeline";
import { SessionTime } from "@/components/session-time";

/** A group as a member sees it: its sessions I may see (upcoming, then past). */
export default async function GroupPage({ params }: PageProps<"/groups/[id]">) {
  const { id } = await params;
  const [m, locale, user, admin] = await Promise.all([getMessages(), getLocale(), getCurrentUser(), getAdminContext()]);
  if (!user) redirect(`/login?next=/groups/${id}`);
  const supabase = await createClient();
  const [{ data: group }, { data: links }] = await Promise.all([
    supabase.from("groups").select("id, name").eq("id", id).maybeSingle(),
    // Sessions of this group I may see (RLS on sessions), newest first.
    supabase
      .from("session_groups")
      .select("session:sessions(id, film_title, cinema, room, starts_at, ends_at, poster_url)")
      .eq("group_id", id),
  ]);
  if (!group) notFound();

  const now = nowMs();
  const sessions = (links ?? []).flatMap((l) => (l.session ? [l.session] : []));
  const isPast = (s: (typeof sessions)[number]) => now >= hiddenFrom(Date.parse(s.starts_at), s.ends_at ? Date.parse(s.ends_at) : null);
  const upcoming = sessions.filter((s) => !isPast(s)).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const past = sessions.filter(isPast).sort((a, b) => b.starts_at.localeCompare(a.starts_at)).slice(0, 50);
  // Tickets I can see in each session (what the session's settings let me see).
  const shownIds = [...upcoming, ...past].map((s) => s.id);
  const { data: visible } = shownIds.length ? await supabase.from("tickets").select("session_id").in("session_id", shownIds) : { data: [] };
  const ticketCount = (sid: string) => (visible ?? []).filter((t) => t.session_id === sid).length;
  const canManage = !!admin && (admin.isSiteAdmin || admin.groups.some((g) => g.id === id));

  const row = (s: (typeof sessions)[number], countdown: boolean) => (
    <li key={s.id}>
      <Link href={`/sessions/${s.id}?from=group-${id}`} className="flex gap-3 px-3 py-2 hover:bg-card">
        {s.poster_url && (
          // eslint-disable-next-line @next/next/no-img-element -- TMDB image, already sized
          <img src={s.poster_url} alt="" className="w-10 shrink-0 self-start rounded" loading="lazy" />
        )}
        <span className="min-w-0 flex-1">
          <span className="font-medium">{s.film_title}</span>
          <SessionTime startsAt={s.starts_at} endsAt={s.ends_at} locale={locale} className="text-sm text-muted" />
          <span className="block text-sm text-muted">
            {s.cinema}{s.room ? ` · ${s.room}` : ""}
            {ticketCount(s.id) > 0 && ` · ${ticketCount(s.id) === 1 ? m.home.ticketsOne : fmt(m.home.ticketsMany, { n: ticketCount(s.id) })}`}
          </span>
          {countdown && <Countdown startsAt={s.starts_at} endsAt={s.ends_at} className="text-sm" />}
        </span>
      </Link>
    </li>
  );

  return (
    <Page title={group.name} back={<Link href="/groups" className="text-sm text-muted hover:underline">← {m.nav.groups}</Link>}>
      {canManage && (
        <Link href={`/admin/groups/${id}`} className={`${cls.ghost} inline-block border border-border`}>{m.group.manage}</Link>
      )}
      <Section title={m.group.upcoming}>
        {upcoming.length === 0 ? (
          <p className={cls.muted}>{m.group.noUpcoming}</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">{upcoming.map((s) => row(s, true))}</ul>
        )}
      </Section>
      {past.length > 0 && (
        <Section title={m.history.title}>
          <ul className="divide-y divide-border rounded-md border border-border">{past.map((s) => row(s, false))}</ul>
        </Section>
      )}
    </Page>
  );
}

function nowMs() {
  return Date.now();
}
