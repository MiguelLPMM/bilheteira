"use client";

import { useSyncExternalStore } from "react";
import { useI18n } from "@/i18n/client";
import { formatCountdown, isUrgent, sessionPhase } from "@/lib/timeline";

// One shared clock that ticks every second while something shows it.
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
function subscribe(fn: () => void) {
  listeners.add(fn);
  timer ??= setInterval(() => listeners.forEach((l) => l()), 1000);
  return () => {
    listeners.delete(fn);
    if (!listeners.size) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}
const now = () => Math.floor(Date.now() / 1000) * 1000;

/** Live countdown / state of a session ("Começa em 2h 05min", "Anúncios", …). */
export function Countdown({ startsAt, endsAt, className = "" }: { startsAt: string; endsAt: string | null; className?: string }) {
  const { m } = useI18n();
  const t = useSyncExternalStore(subscribe, now, () => null);
  // Nothing on the server: the time there isn't the visitor's.
  if (t === null) return <span className={className}>&nbsp;</span>;
  const p = sessionPhase(Date.parse(startsAt), endsAt ? Date.parse(endsAt) : null, t);
  const text =
    p.kind === "countdown" ? `${m.timeline.startsIn} ${formatCountdown(p.ms)}`
    : p.kind === "ads" ? m.timeline.ads
    : p.kind === "starting" ? m.timeline.starting
    : p.kind === "started" ? m.timeline.started
    : m.timeline.ended;
  return (
    <span className={`${className} tabular-nums ${isUrgent(p) ? "font-semibold text-red-600 dark:text-red-400" : ""}`} role="timer">
      {text}
    </span>
  );
}
