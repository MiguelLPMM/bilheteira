"use client";

import { useState, useTransition } from "react";
import { cls } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/messages";
import { formatSessionTime } from "@/lib/format";
import { setReminderMinutes } from "./push-actions";

const PRESETS = [0, 15, 30, 60, 120, 180, 1440];

function nowMs() {
  return Date.now();
}

/** Pick how long before a session the reminder comes, with a preview for my next session. */
export function ReminderForm({
  initial,
  next,
}: {
  initial: number;
  /** My next session (on its list), to show when the reminder would come. */
  next: { film: string; startsAt: string; endsAt: string | null } | null;
}) {
  const { m, locale } = useI18n();
  const [minutes, setMinutes] = useState(initial);
  const [custom, setCustom] = useState(PRESETS.includes(initial) ? "" : String(initial));
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const label = (n: number) =>
    n === 0 ? m.reminder.off : n % 1440 === 0 ? fmt(m.reminder.days, { n: n / 1440 }) : n % 60 === 0 ? fmt(m.reminder.hours, { n: n / 60 }) : fmt(m.reminder.minutes, { n });

  const save = (n: number) =>
    start(async () => {
      setError("");
      const r = await setReminderMinutes(n);
      if (!r.ok) setError(m.login.errorGeneric);
    });

  const pick = (n: number) => {
    setMinutes(n);
    setCustom("");
    save(n);
  };

  // When the reminder for the next session would come: what's being typed counts already.
  const typed = Number(custom);
  const shown = custom && Number.isInteger(typed) && typed >= 1 && typed <= 10080 ? typed : minutes;
  let preview = m.reminder.noNext;
  if (shown === 0) preview = m.reminder.offHelp;
  else if (next) {
    const startMs = Date.parse(next.startsAt);
    const at = new Date(startMs - shown * 60_000);
    const session = `${next.film}, ${formatSessionTime(new Date(next.startsAt), next.endsAt ? new Date(next.endsAt) : null, locale)}`;
    preview =
      at.getTime() <= nowMs()
        ? fmt(m.reminder.previewNow, { session })
        : fmt(m.reminder.preview, { session, when: formatSessionTime(at, null, locale) });
  }

  return (
    <div className="space-y-2 text-sm">
      <p className="font-medium">{m.reminder.title}</p>
      <div className="flex flex-wrap gap-1">
        {PRESETS.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={minutes === n && !custom}
            disabled={pending}
            onClick={() => pick(n)}
            className={`rounded-full border px-3 py-1 ${minutes === n && !custom ? "border-accent bg-accent text-accent-foreground" : "border-border hover:bg-card"}`}
          >
            {label(n)}
          </button>
        ))}
      </div>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number(custom);
          if (!Number.isInteger(n) || n < 1 || n > 10080) return setError(m.reminder.invalid);
          setMinutes(n);
          save(n);
        }}
      >
        <label className="flex items-center gap-2">
          <span className="text-muted">{m.reminder.custom}</span>
          <input
            className={`${cls.input} w-24`}
            type="number"
            min={1}
            max={10080}
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            aria-label={m.reminder.custom}
          />
          <span className="text-muted">{m.reminder.minutesUnit}</span>
        </label>
        <button className={`${cls.ghost} border border-border`} disabled={pending || !custom}>{m.admin.save}</button>
      </form>
      <p className="text-muted">{preview}</p>
      {error && <p role="alert" className="text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
