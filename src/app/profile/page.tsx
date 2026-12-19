import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { CalendarFeed } from "./calendar-feed";
import { PushSettings } from "./push-toggle";
import { ProfileTabs } from "./profile-tabs";
import { PROFILE_TABS, type ProfileTab } from "./tabs";
import { PayDetailsForm } from "../payments/details-form";
import { getMessages } from "@/i18n/server";
import { fmt } from "@/i18n/messages";
import { getCurrentUser } from "@/lib/auth";
import { NoProfile } from "@/components/no-profile";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { ReviewEmail, SharingPicker } from "../admin/admin-forms";
import { AddEmail, AddSimple, CancelRemoval, PasswordForm, RemoveItem } from "./profile-forms";

export default async function ProfilePage({ searchParams }: PageProps<"/profile">) {
  const [user, query] = await Promise.all([getCurrentUser(), searchParams]);
  if (!user) redirect("/login?next=/profile");
  const m = await getMessages();

  if (!user.profile) {
    return (
      <main className="mx-auto w-full max-w-xl px-4 py-10">
        <NoProfile user={user} />
        <Section title={m.profile.password} help={fmt(m.profile.passwordHelp, { email: user.email ?? "" })}>
          <PasswordForm />
        </Section>
      </main>
    );
  }

  const supabase = await createClient();
  const id = user.profile.id;
  const [emails, phones, groups, removals] = await Promise.all([
    supabase.from("profile_emails").select("id, email, verified, pending, shared_with, adder:profiles!profile_emails_added_by_fkey(first_name, last_name)").eq("profile_id", id).order("created_at"),
    supabase.from("profile_phones").select("id, phone, shared_with").eq("profile_id", id).order("created_at"),
    supabase.from("group_members").select("role, group:groups(id, name)").eq("profile_id", id),
    // My removal requests: open ones, and recent closed ones (to say if a group refused).
    supabase
      .from("removal_requests")
      .select("id, item_id, remove_item, status, removal_request_groups(group_id, status)")
      .eq("profile_id", id)
      .or(`status.eq.open,closed_at.gte.${daysAgo(30)}`)
      .order("created_at", { ascending: false }),
  ]);

  const [reminder, { data: calendarToken }, h, { data: payRow }] = await Promise.all([
    reminderInfo(supabase, id),
    supabase.rpc("my_calendar_token"),
    headers(),
    supabase.from("payment_settings").select("revolut_username, mbway_phone").eq("profile_id", id).maybeSingle(),
  ]);
  const host = h.get("host") ?? "";
  const { muted: pushMuted, ...reminderRest } = reminder;
  const myGroups = (groups.data ?? []).flatMap((g) => (g.group ? [{ id: g.group.id, name: g.group.name }] : []));
  const groupNames = (ids: string[]) =>
    ids.map((g) => myGroups.find((x) => x.id === g)?.name ?? m.profile.otherGroup).join(", ");

  // Per item: the open request (groups still to decide) or the last closed one's refusals.
  const open = new Map<string, { id: string; removeItem: boolean; waiting: string[] }>();
  const refused = new Map<string, string[]>();
  for (const r of removals.data ?? []) {
    const by = (st: string) => r.removal_request_groups.filter((g) => g.status === st).map((g) => g.group_id);
    if (r.status === "open") open.set(r.item_id, { id: r.id, removeItem: r.remove_item, waiting: by("pending") });
    else if (r.status === "closed" && !refused.has(r.item_id)) refused.set(r.item_id, r.remove_item ? by("rejected") : []);
  }
  const removal = (kind: "email" | "phone" | "nickname", itemId: string, value: string) => {
    const req = open.get(itemId);
    const no = refused.get(itemId) ?? [];
    return {
      action: req?.removeItem ? undefined : <RemoveItem kind={kind} id={itemId} value={value} />,
      status: req ? (
        <p className="flex flex-wrap items-center gap-1 text-xs text-amber-700 dark:text-amber-300">
          {fmt(req.removeItem ? m.profile.removalPending : m.profile.unsharePending, { groups: groupNames(req.waiting) })}
          <CancelRemoval requestId={req.id} />
        </p>
      ) : no.length ? (
        <p className="text-xs text-muted">{fmt(m.profile.removalRefused, { groups: groupNames(no) })}</p>
      ) : null,
      waiting: req?.waiting ?? [],
    };
  };

  const tab: ProfileTab = (PROFILE_TABS as readonly string[]).includes(String(query.tab)) ? (query.tab as ProfileTab) : "contact";
  return (
    <main className="mx-auto w-full max-w-xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold">{m.profile.title}</h1>
        {user.isSiteAdmin && (
          <span className="mt-1 inline-block rounded bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
            {m.profile.admin}
          </span>
        )}
      </div>

      <ProfileTabs
        initial={tab}
        labels={{ contact: m.profile.tabContact, calendar: m.profile.tabCalendar, notifications: m.profile.tabNotifications }}
        panes={{
          contact: (
            <div className="space-y-8">
            <Section title={m.profile.name} help={m.profile.nameLocked}>
              <p className="text-lg">{user.profile.firstName} {user.profile.lastName}</p>
            </Section>
            {(emails.data ?? []).some((e) => e.pending) && (
              <Section title={m.profile.pendingTitle}>
                <ul className="space-y-2">
                  {(emails.data ?? []).filter((e) => e.pending).map((e) => (
                    <li key={e.id} className="space-y-2 rounded-md border border-amber-400 bg-amber-50 p-3 text-sm dark:bg-amber-950">
                      <p>
                        {fmt(m.profile.pendingText, {
                          name: e.adder ? `${e.adder.first_name} ${e.adder.last_name}` : "?",
                          email: e.email,
                        })}
                      </p>
                      <ReviewEmail emailId={e.id} />
                    </li>
                  ))}
                </ul>
              </Section>
            )}
            <div className="space-y-1 text-sm text-muted">
              <p>{m.profile.contactsSharingHelp}</p>
              <p>{m.profile.removalHelp}</p>
            </div>
            <Section title={m.profile.emails} help={m.profile.emailsHelp}>
              <List
                empty={m.profile.none}
                items={(emails.data ?? []).filter((e) => !e.pending).map((e) => {
                  const r = removal("email", e.id, e.email);
                  return {
                    key: e.id,
                    label: e.email,
                    note: e.verified ? m.profile.verified : m.profile.notVerified,
                    action: r.action,
                    extra: (
                      <>
                        <SharingPicker
                          key={`${e.shared_with.join()}|${r.waiting.join()}`}
                          profileId={id} kind="email" id={e.id} groups={myGroups} shared={e.shared_with} pending={r.waiting}
                        />
                        {r.status}
                      </>
                    ),
                  };
                })}
              />
              <AddEmail />
            </Section>
            <Section title={m.profile.phones} help={m.profile.phonesHelp}>
              <List
                empty={m.profile.none}
                items={(phones.data ?? []).map((p) => {
                  const r = removal("phone", p.id, p.phone);
                  return {
                    key: p.id,
                    label: p.phone,
                    action: r.action,
                    extra: (
                      <>
                        <SharingPicker
                          key={`${p.shared_with.join()}|${r.waiting.join()}`}
                          profileId={id} kind="phone" id={p.id} groups={myGroups} shared={p.shared_with} pending={r.waiting}
                        />
                        {r.status}
                      </>
                    ),
                  };
                })}
              />
              <AddSimple kind="phone" />
            </Section>
            <div id="pay" className="scroll-mt-20">
              <Section title={m.pay.details} help={m.pay.detailsHelp}>
                <PayDetailsForm revolut={payRow?.revolut_username ?? ""} mbway={payRow?.mbway_phone ?? ""} />
              </Section>
            </div>
            <Section title={m.profile.password} help={fmt(m.profile.passwordHelp, { email: user.email ?? "" })}>
              <PasswordForm />
            </Section>
            </div>
          ),
          calendar: (
            <div className="space-y-8">
            <Section title={m.calendar.feedTitle} help={m.calendar.feedHelp}>
              {calendarToken && <CalendarFeed host={host} initialToken={calendarToken} />}
            </Section>
            </div>
          ),
          notifications: (
            <Section title={m.push.title} help={m.push.help}>
              <PushSettings muted={pushMuted} reminder={reminderRest} />
            </Section>
          ),
        }}
      />
    </main>
  );
}

function Section({ title, help, children }: { title: string; help?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">{title}</h2>
      {help && <p className="text-sm text-muted">{help}</p>}
      {children}
    </section>
  );
}

function List({
  items,
  empty,
}: {
  items: { key: string; label: string; note?: string; href?: string; action?: React.ReactNode; extra?: React.ReactNode }[];
  empty: string;
}) {
  if (!items.length) return <p className="text-sm text-muted italic">{empty}</p>;
  return (
    <ul className="divide-y divide-border rounded-md border border-border">
      {items.map((i) => (
        <li key={i.key} className="relative space-y-1 px-3 py-2 has-[a.row-link:hover]:bg-card has-[a.row-link:active]:bg-card">
          <div className="flex items-center justify-between gap-3">
            {i.href ? (
              // The whole row opens it (the link stretches over the row).
              <Link href={i.href} className="row-link break-all after:absolute after:inset-0 after:content-['']">{i.label} <span className="text-muted">›</span></Link>
            ) : (
              <span className="break-all">{i.label}</span>
            )}
            <span className="flex shrink-0 items-center gap-2">
              {i.note && <span className="text-xs text-muted">{i.note}</span>}
              {i.action}
            </span>
          </div>
          {i.extra}
        </li>
      ))}
    </ul>
  );
}

/** My reminder setting and my next session (on its list), for the reminder preview. */
async function reminderInfo(supabase: Awaited<ReturnType<typeof createClient>>, profileId: string) {
  const [{ data: me }, { data: mine }] = await Promise.all([
    supabase.from("profiles").select("reminder_minutes, push_muted").eq("id", profileId).single(),
    supabase.rpc("my_sessions"),
  ]);
  const { data: next } = mine?.length
    ? await supabase
        .from("sessions")
        .select("film_title, starts_at, ends_at")
        .in("id", mine as string[])
        .gt("starts_at", new Date(nowMs()).toISOString())
        .order("starts_at")
        .limit(1)
        .maybeSingle()
    : { data: null };
  return {
    minutes: me?.reminder_minutes ?? 60,
    muted: me?.push_muted ?? [],
    next: next ? { film: next.film_title, startsAt: next.starts_at, endsAt: next.ends_at } : null,
  };
}

function nowMs() {
  return Date.now();
}

/** ISO time some days ago (request time; this page is dynamic). */
function daysAgo(days: number) {
  return new Date(Date.now() - days * 86400_000).toISOString();
}
