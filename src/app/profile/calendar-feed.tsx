"use client";

import { useState, useTransition } from "react";
import { cls } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { resetCalendarToken } from "./push-actions";

/** Links to subscribe to my "Cinema" calendar in Google or Apple Calendar. */
export function CalendarFeed({ host, initialToken }: { host: string; initialToken: string }) {
  const { m } = useI18n();
  const [token, setToken] = useState(initialToken);
  const [info, setInfo] = useState("");
  const [pending, start] = useTransition();
  // Google and Apple fetch the feed from their servers: a link to this computer never works.
  const local = /^(localhost|127\.|192\.168\.|10\.)/.test(host);
  const https = `${local ? "http" : "https"}://${host}/api/calendar/${token}.ics`;
  const webcal = `webcal://${host}/api/calendar/${token}.ics`;

  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap gap-2">
        <a className={cls.button} href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noreferrer">
          {m.calendar.feedGoogle} ↗
        </a>
        <a className={`${cls.ghost} border border-border`} href={webcal}>{m.calendar.feedApple}</a>
        <button
          type="button"
          className={`${cls.ghost} border border-border`}
          onClick={() => navigator.clipboard.writeText(https).then(() => setInfo(m.calendar.feedCopied))}
        >
          {m.calendar.feedCopy}
        </button>
      </div>
      <p className="text-xs text-muted">
        {m.calendar.feedPrivate}{" "}
        <button
          type="button"
          className="underline disabled:opacity-50"
          disabled={pending}
          onClick={() => {
            if (!window.confirm(m.calendar.feedResetConfirm)) return;
            start(async () => {
              const r = await resetCalendarToken();
              if (r.ok) setToken(r.token);
            });
          }}
        >
          {m.calendar.feedReset}
        </button>
      </p>
      {local && <p className="text-xs text-red-600 dark:text-red-400">{m.calendar.feedLocal}</p>}
      {info && <p className="text-muted">{info}</p>}
    </div>
  );
}
