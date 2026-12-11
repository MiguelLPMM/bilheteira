"use client";

import { useState, useTransition } from "react";
import { cls } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { type Messages, fmt } from "@/i18n/messages";
import { errorText } from "../admin/admin-forms";
import { type SwapResult, cancelSwap, checkIn, decideSwap, requestSwap, respondSwap } from "./actions";

const small = "rounded-md border border-border px-2 py-1 text-xs hover:bg-card disabled:opacity-50";

export function swapOutcome(r: SwapResult, m: Messages): { error?: string; info?: string } {
  if (!r.ok) return { error: errorText(r.error, m) };
  if (r.status === "applied") return { info: m.session.swapDone };
  if (r.status === "stale") return { error: m.session.swapStale };
  if (r.status === "pending") return { info: m.session.swapSent };
  return {};
}

function useRun() {
  const { m } = useI18n();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ error?: string; info?: string }>({});
  const run = (fn: () => Promise<SwapResult>) => start(async () => setMessage(swapOutcome(await fn(), m)));
  return { m, pending, message, run };
}

function Message({ message }: { message: { error?: string; info?: string } }) {
  if (message.error) return <span role="alert" className="text-xs text-red-600 dark:text-red-400">{message.error}</span>;
  if (message.info) return <span className="text-xs text-green-700 dark:text-green-400">{message.info}</span>;
  return null;
}

/** "Propor troca": swap one of my seats with the selected person's. */
export function SwapPropose({ sessionId, theirTicket, mySeats }: { sessionId: string; theirTicket: string; mySeats: { id: string; label: string }[] }) {
  const { m, pending, message, run } = useRun();
  const [mine, setMine] = useState(mySeats[0]?.id ?? "");
  if (!mySeats.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {mySeats.length > 1 && (
        <select className={`${cls.input} w-auto py-1 text-xs`} value={mine} onChange={(e) => setMine(e.target.value)} aria-label={m.session.swapWhich}>
          {mySeats.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      )}
      <button type="button" className={small} disabled={pending} onClick={() => run(() => requestSwap(sessionId, mine, theirTicket))}>
        {mySeats.length > 1 ? m.session.swapButton : fmt(m.session.swapPropose, { mine: mySeats[0].label })}
      </button>
      <Message message={message} />
    </div>
  );
}

/** One pending request with the buttons I'm entitled to. */
export function SwapRequestItem({
  sessionId,
  requestId,
  text,
  waiting,
  can,
}: {
  sessionId: string;
  requestId: string;
  text: string;
  waiting: string;
  can: { cancel?: boolean; accept?: boolean; refuse?: boolean; approve?: boolean; reject?: boolean };
}) {
  const { m, pending, message, run } = useRun();
  return (
    <li className="space-y-1 px-3 py-2 text-sm">
      <p>{text}{waiting && <span className="text-xs text-muted"> · {waiting}</span>}</p>
      <div className="flex flex-wrap items-center gap-1">
        {can.accept && <button type="button" className={cls.button} disabled={pending} onClick={() => run(() => respondSwap(sessionId, requestId, true))}>{m.session.accept}</button>}
        {can.refuse && <button type="button" className={cls.danger} disabled={pending} onClick={() => run(() => respondSwap(sessionId, requestId, false))}>{m.session.refuse}</button>}
        {can.approve && <button type="button" className={cls.button} disabled={pending} onClick={() => run(() => decideSwap(sessionId, requestId, true))}>{m.session.approve}</button>}
        {can.reject && <button type="button" className={cls.danger} disabled={pending} onClick={() => run(() => decideSwap(sessionId, requestId, false))}>{m.session.refuse}</button>}
        {can.cancel && <button type="button" className={small} disabled={pending} onClick={() => run(() => cancelSwap(sessionId, requestId))}>{m.session.cancelRequest}</button>}
        <Message message={message} />
      </div>
    </li>
  );
}

/** "Cheguei" for me, or (hosts) a small toggle for someone on the list. */
export function CheckInButton({ sessionId, arrived, attendeeId }: { sessionId: string; arrived: boolean; attendeeId?: string }) {
  const { m } = useI18n();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const toggle = () => start(async () => {
    const r = await checkIn(sessionId, !arrived, attendeeId);
    setError(r.ok ? "" : errorText(r.error, m));
  });
  if (attendeeId) {
    return (
      <button type="button" aria-pressed={arrived} disabled={pending} onClick={toggle} title={m.session.arrived}
        className={`rounded-full border px-2 text-xs ${arrived ? "border-green-600 bg-green-600 text-white" : "border-border text-muted hover:bg-card"}`}>
        {arrived ? "✓" : "—"}
      </button>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {arrived ? (
        <>
          <span className="font-medium text-green-700 dark:text-green-400">{m.session.checkedIn}</span>
          <button type="button" className={small} disabled={pending} onClick={toggle}>{m.session.undoCheckIn}</button>
        </>
      ) : (
        <>
          <button type="button" className={cls.button} disabled={pending} onClick={toggle}>{m.session.checkIn}</button>
          <span className="text-xs text-muted">{m.session.checkInHelp}</span>
        </>
      )}
      {error && <span role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</span>}
    </span>
  );
}
