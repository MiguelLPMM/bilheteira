"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { cls } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/messages";
import { plainEuros } from "@/lib/debts";
import { formatPrice } from "@/lib/format";
import { errorText } from "../admin/admin-forms";
import { setPaid, setTicketBuyer } from "./actions";

/** Square white button with a payment app's mark (both are drawn for light backgrounds). */
const brand = "inline-flex size-12 items-center justify-center rounded-xl border border-border bg-white shadow-sm hover:brightness-95";
const chip = "inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-sm hover:bg-card";

function CopyIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

/** Opens the MB WAY app on Android (Play Store when it isn't installed). */
const MBWAY_INTENT =
  "intent://#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=pt.sibs.android.mbway;" +
  `S.browser_fallback_url=${encodeURIComponent("https://play.google.com/store/apps/details?id=pt.sibs.android.mbway")};end`;

const noSubscribe = () => () => {};
function useIsAndroid() {
  return useSyncExternalStore(noSubscribe, () => /Android/i.test(navigator.userAgent), () => false);
}

export interface PayItem {
  /** Unique key (the debt's attendees). */
  id: string;
  film: string;
  name: string;
  amountCents: number;
  unknownPrice: boolean;
  /** Starts selected (my own debts). */
  mine: boolean;
}

/** Paying one person: pick whose seats, then open Revolut / MB WAY or copy what's needed. */
export function PayBox({
  creditorName,
  revolut,
  mbway,
  items,
  othersToggle = false,
}: {
  creditorName: string;
  revolut: string | null;
  mbway: string | null;
  items: PayItem[];
  /** Others' seats stay hidden until "also pay for others" is ticked (the /payments page). */
  othersToggle?: boolean;
}) {
  const { m, locale } = useI18n();
  const android = useIsAndroid();
  const [picked, setPicked] = useState(() => new Set(items.filter((i) => i.mine).map((i) => i.id)));
  const [note, setNote] = useState("");
  const hasOthers = items.some((i) => !i.mine);
  const [withOthers, setWithOthers] = useState(!othersToggle);
  const shown = withOthers ? items : items.filter((i) => i.mine);
  const chosen = shown.filter((i) => picked.has(i.id));
  const total = chosen.reduce((s, i) => s + i.amountCents, 0);
  const unknown = chosen.some((i) => i.unknownPrice);

  // "Bilheteira · Dune: Ana, Rui · Wicked: Ana"
  const byFilm = new Map<string, string[]>();
  for (const i of chosen) byFilm.set(i.film, [...(byFilm.get(i.film) ?? []), i.name]);
  const message = ["Bilheteira", ...[...byFilm].map(([film, names]) => `${film}: ${names.join(", ")}`)].join(" · ");

  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNote(done);
    } catch {
      setNote(text);
    }
  };
  const toggle = (id: string) =>
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className={`${cls.card} space-y-3`}>
      {othersToggle && hasOthers && (
        <button
          type="button"
          role="switch"
          aria-checked={withOthers}
          onClick={() => setWithOthers((v) => !v)}
          className="flex items-center gap-3 text-left text-sm"
        >
          <span className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${withOthers ? "bg-accent" : "bg-border"}`}>
            <span className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform ${withOthers ? "translate-x-5" : ""}`} />
          </span>
          {m.pay.payForOthers}
        </button>
      )}
      {shown.length > 1 ? (
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">{m.pay.payFor}</legend>
          {shown.map((i) => (
            <label key={i.id} className="flex items-center justify-between gap-3 text-sm">
              <span className="flex items-center gap-2">
                <input type="checkbox" checked={picked.has(i.id)} onChange={() => toggle(i.id)} />
                {i.name}
                {byFilmCount(items) > 1 && <span className="text-muted">· {i.film}</span>}
              </span>
              <span className="text-muted">{formatPrice(i.amountCents, locale)}{i.unknownPrice ? " +?" : ""}</span>
            </label>
          ))}
        </fieldset>
      ) : null}
      <p className="font-semibold">
        {fmt(m.pay.total, { amount: formatPrice(total, locale) })}
        {unknown && <span className="ml-2 text-xs font-normal text-amber-700 dark:text-amber-400">{m.pay.unknownPrice}</span>}
      </p>
      {chosen.length > 0 && (
        <div className="space-y-2">
          {(revolut || (mbway && android)) && (
            <div className="flex flex-wrap gap-2">
              {revolut && (
                <button
                  type="button"
                  className={brand}
                  aria-label={m.pay.revolut}
                  onClick={() => {
                    void copy(message, m.pay.messageCopied);
                    window.open(`https://revolut.me/${encodeURIComponent(revolut)}`, "_blank", "noopener");
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- small static SVG */}
                  <img src="/brands/revolut-r.svg" alt="" className="h-6" />
                </button>
              )}
              {mbway && android && (
                <a href={MBWAY_INTENT} className={brand} aria-label={m.pay.mbway} onClick={() => void copy(mbway, m.pay.copied)}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- small static SVG */}
                  <img src="/brands/mbway-mb.svg" alt="" className="h-7" />
                </a>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={chip} title={m.pay.copyAmount} onClick={() => copy(plainEuros(total), m.pay.copied)}>
              <CopyIcon />
              {formatPrice(total, locale)}
            </button>
            {mbway && (
              <button type="button" className={chip} title={m.pay.copyNumber} onClick={() => copy(mbway, m.pay.copied)}>
                <CopyIcon />
                {mbway}
              </button>
            )}
            <button type="button" className={chip} title={m.pay.copyMessage} onClick={() => copy(message, m.pay.messageCopied)}>
              <CopyIcon />
              {m.pay.message}
            </button>
          </div>
        </div>
      )}
      {!revolut && !mbway && <p className={cls.muted}>{fmt(m.pay.noDetails, { name: creditorName })}</p>}
      {note && <p className="text-xs text-green-700 dark:text-green-400">{note}</p>}
    </div>
  );
}

function byFilmCount(items: PayItem[]) {
  return new Set(items.map((i) => i.film)).size;
}

/** The tick next to someone who owes: the person paid (or a host) marks it. */
export function PaidToggle({ attendeeIds, paid, sessionId }: { attendeeIds: string[]; paid: boolean; sessionId?: string }) {
  const { m } = useI18n();
  const [pending, start] = useTransition();
  const [on, setOn] = useState(paid);
  const [error, setError] = useState("");
  return (
    <span className="inline-flex items-center gap-2">
      {error && <span role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</span>}
      <label className={`inline-flex items-center gap-1 text-xs ${on ? "text-green-700 dark:text-green-400" : "text-muted"}`}>
        <input
          type="checkbox"
          checked={on}
          disabled={pending}
          onChange={(e) => {
            const next = e.target.checked;
            setOn(next);
            start(async () => {
              const r = await setPaid(attendeeIds, next, sessionId);
              if (!r.ok) {
                setOn(!next);
                setError(errorText(r.error, m));
              } else setError("");
            });
          }}
        />
        {m.pay.paid}
      </label>
    </span>
  );
}

/** Hosts: who bought a seat (empty = whoever uploaded its PDF). */
export function BuyerSelect({
  sessionId,
  ticketId,
  value,
  uploaderName,
  people,
}: {
  sessionId: string;
  ticketId: string;
  value: string | null;
  uploaderName: string;
  people: { id: string; label: string }[];
}) {
  const { m } = useI18n();
  const [pending, start] = useTransition();
  const [current, setCurrent] = useState(value ?? "");
  const [error, setError] = useState("");
  return (
    <label className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted">
      <span>{m.pay.buyer}:</span>
      <select
        className="max-w-[12rem] rounded border border-border bg-background px-1 py-0.5 text-xs"
        value={current}
        disabled={pending}
        onChange={(e) => {
          const prev = current, next = e.target.value;
          setCurrent(next);
          start(async () => {
            const r = await setTicketBuyer(sessionId, ticketId, next || null);
            if (!r.ok) {
              setCurrent(prev);
              setError(errorText(r.error, m));
            } else setError("");
          });
        }}
      >
        <option value="">{uploaderName} ({m.pay.buyerUploader})</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>{p.label}</option>
        ))}
      </select>
      {error && <span role="alert" className="text-red-600 dark:text-red-400">{error}</span>}
    </label>
  );
}
