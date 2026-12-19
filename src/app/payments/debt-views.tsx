/** Server pieces for showing debts (session page and /payments). */
import Link from "next/link";
import { Section, cls } from "@/components/ui";
import { type Locale, type Messages, fmt } from "@/i18n/messages";
import type { Debt } from "@/lib/debts";
import { formatPrice } from "@/lib/format";
import type { PayDetails } from "@/lib/payments";
import { PaidToggle, PayBox, type PayItem } from "./pay-tools";

export const debtKey = (d: Debt) => d.attendeeIds.join(",");

const amount = (d: Debt, locale: Locale) => `${formatPrice(d.amountCents, locale)}${d.unknownPrice ? " +?" : ""}`;

/** One pay box per person I owe: my debts first (selected), then others' I may pay too. */
export function PayBoxes({
  debts,
  me,
  films,
  details,
  locale,
  m,
  othersToggle = false,
}: {
  debts: Debt[];
  me: string;
  films: Map<string, string>;
  details: Map<string, PayDetails>;
  locale: Locale;
  m: Messages;
  othersToggle?: boolean;
}) {
  const mine = debts.filter((d) => d.debtorProfileId === me && !d.paid);
  const creditors = [...new Map(mine.map((d) => [d.creditorId, d.creditorName])).entries()];
  return creditors.map(([creditorId, creditorName]) => {
    const mySessions = new Set(mine.filter((d) => d.creditorId === creditorId).map((d) => d.sessionId));
    const items: PayItem[] = debts
      .filter((d) => d.creditorId === creditorId && !d.paid && mySessions.has(d.sessionId))
      .sort((a, b) => Number(b.debtorProfileId === me) - Number(a.debtorProfileId === me))
      .map((d) => ({
        id: debtKey(d),
        film: films.get(d.sessionId) ?? "",
        name: d.debtorName,
        amountCents: d.amountCents,
        unknownPrice: d.unknownPrice,
        mine: d.debtorProfileId === me,
      }));
    const pay = details.get(creditorId);
    const myTotal = mine.filter((d) => d.creditorId === creditorId).reduce((s, d) => s + d.amountCents, 0);
    return (
      <div key={creditorId} className="space-y-1">
        <p className="text-sm font-medium">{fmt(m.pay.youOwe, { amount: formatPrice(myTotal, locale), name: creditorName })}</p>
        <PayBox creditorName={creditorName} revolut={pay?.revolut ?? null} mbway={pay?.mbway ?? null} items={items} othersToggle={othersToggle} />
      </div>
    );
  });
}

/** A list of debts with the paid tick (when I may tick them). */
export function DebtList({
  debts,
  locale,
  m,
  showCreditor,
  canTick,
}: {
  debts: Debt[];
  locale: Locale;
  m: Messages;
  showCreditor: boolean;
  canTick: (d: Debt) => boolean;
}) {
  return (
    <ul className="divide-y divide-border rounded-md border border-border text-sm">
      {debts.map((d) => (
        <li key={`${d.sessionId}:${debtKey(d)}`} className="flex items-center justify-between gap-3 px-3 py-1.5">
          <span className={d.paid ? "text-muted" : ""}>
            {showCreditor ? fmt(m.pay.owes, { name: d.debtorName, amount: amount(d, locale), creditor: d.creditorName }) : `${d.debtorName} · ${amount(d, locale)}`}
          </span>
          {canTick(d) ? (
            <PaidToggle attendeeIds={d.attendeeIds} paid={d.paid} sessionId={d.sessionId} />
          ) : (
            d.paid && <span className="text-xs text-green-700 dark:text-green-400">✓ {m.pay.paid}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** "Pagamentos" on a session page. */
export function SessionPayments({
  debts,
  me,
  host,
  film,
  details,
  locale,
  m,
}: {
  debts: Debt[];
  me: string | null;
  host: boolean;
  film: string;
  details: Map<string, PayDetails>;
  locale: Locale;
  m: Messages;
}) {
  if (!debts.length) return null;
  const owedToMe = debts.filter((d) => d.creditorId === me);
  const others = host ? debts.filter((d) => d.creditorId !== me) : [];
  const iOwe = debts.some((d) => d.debtorProfileId === me && !d.paid);
  const myPaid = debts.filter((d) => d.debtorProfileId === me && d.paid);
  if (!iOwe && !owedToMe.length && !others.length && !myPaid.length) return null;
  const sessionId = debts[0].sessionId;
  return (
    <Section title={m.pay.title} actions={<Link href="/payments" className="text-sm text-muted hover:underline">{m.pay.seeAll}</Link>}>
      {me && iOwe && <PayBoxes debts={debts} me={me} films={new Map([[sessionId, film]])} details={details} locale={locale} m={m} />}
      {myPaid.map((d) => (
        <p key={debtKey(d)} className="text-sm text-green-700 dark:text-green-400">
          ✓ {fmt(m.pay.youOwe, { amount: amount(d, locale), name: d.creditorName })} · {m.pay.paid}
        </p>
      ))}
      {owedToMe.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-sm font-medium">{m.pay.owedToMe}</h3>
          <DebtList debts={owedToMe} locale={locale} m={m} showCreditor={false} canTick={() => true} />
        </div>
      )}
      {others.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-sm font-medium">{m.pay.allDebts}</h3>
          <DebtList debts={others} locale={locale} m={m} showCreditor canTick={() => host} />
        </div>
      )}
      {!iOwe && !owedToMe.some((d) => !d.paid) && !others.some((d) => !d.paid) && <p className={cls.muted}>{m.pay.allSettled}</p>}
    </Section>
  );
}
