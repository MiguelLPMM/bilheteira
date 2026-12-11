"use client";

import { useState, useTransition } from "react";
import { Feedback, cls } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { type SessionSettings, updateSession } from "./actions";

/** NOS link + visibility settings (the latter in "Advanced"). */
export function SessionSettingsForm({ sessionId, initial }: { sessionId: string; initial: SessionSettings }) {
  const { m } = useI18n();
  const [s, setS] = useState(initial);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const set = <K extends keyof SessionSettings>(k: K, v: SessionSettings[K]) => setS((p) => ({ ...p, [k]: v }));

  const level = (k: "public_visibility" | "group_visibility" | "attendee_visibility", label: string) => (
    <label className={cls.label}>
      <span>{label}</span>
      <select className={cls.input} value={s[k]} onChange={(e) => set(k, e.target.value as SessionSettings[typeof k])}>
        <option value="none">{m.session.levelNone}</option>
        <option value="session">{m.session.levelSession}</option>
        <option value="seats">{m.session.levelSeats}</option>
        <option value="full">{m.session.levelFull}</option>
      </select>
    </label>
  );

  return (
    <form
      className={`${cls.card} space-y-3`}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await updateSession(sessionId, s);
          setError(r.ok ? "" : r.error === "invalid" ? m.session.nosLinkInvalid : m.admin.errorGeneric);
          setSuccess(r.ok ? m.admin.saved : "");
        });
      }}
    >
      <label className={cls.label}>
        <span>{m.session.nosLink}</span>
        <input
          className={cls.input}
          type="url"
          value={s.nos_url}
          onChange={(e) => set("nos_url", e.target.value)}
          placeholder="https://bilheteira.cinemas.nos.pt/…"
        />
        <span className="block text-xs text-muted">{m.session.nosLinkHelp}</span>
      </label>
      <details>
        <summary className="text-sm font-medium">{m.admin.advanced}</summary>
        <div className="mt-3 space-y-3">
          <p className="text-sm font-medium">{m.session.visibility}</p>
          {level("public_visibility", m.session.visPublic)}
          {level("group_visibility", m.session.visGroup)}
          {level("attendee_visibility", m.session.visAttendee)}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={s.contacts_visible_to_attendees}
              onChange={(e) => set("contacts_visible_to_attendees", e.target.checked)}
            />
            {m.session.contactsAttendees}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={s.keep_files} onChange={(e) => set("keep_files", e.target.checked)} />
            {m.session.keepFiles}
          </label>
        </div>
      </details>
      <div className="flex items-center gap-3">
        <button className={cls.button} disabled={pending}>{m.admin.save}</button>
        <Feedback error={error} success={success} />
      </div>
    </form>
  );
}
