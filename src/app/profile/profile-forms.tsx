"use client";

import { useState, useTransition } from "react";
import { useI18n } from "@/i18n/client";
import { type Messages, fmt } from "@/i18n/messages";
import { createClient } from "@/lib/supabase/client";
import { type ActionResult, addNickname, addPhone, cancelRemoval, confirmEmailCode, requestRemoval, sendEmailCode } from "./actions";

const input =
  "min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-1.5 outline-none focus:ring-2 focus:ring-accent";
const button = "rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-foreground disabled:opacity-50";
const ghost = "rounded-md px-3 py-1.5 text-sm text-muted hover:bg-card";

function errorText(r: ActionResult, m: Messages): string {
  if (r.ok) return "";
  switch (r.error) {
    case "taken": return m.profile.emailTaken;
    case "code": return m.login.errorCode;
    case "rate": return m.login.errorRateLimit;
    default: return m.login.errorGeneric;
  }
}

function Feedback({ error, success }: { error?: string; success?: string }) {
  if (error) return <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>;
  if (success) return <p className="text-sm text-green-700 dark:text-green-400">{success}</p>;
  return null;
}

const danger = "rounded-md px-2 py-0.5 text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950 disabled:opacity-50";

/** Remove one of my emails/phones/nicknames: at once, or as a request to the group admins. */
export function RemoveItem({ kind, id, value }: { kind: "email" | "phone" | "nickname"; id: string; value: string }) {
  const { m } = useI18n();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ error?: string; success?: string }>({});
  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        className={danger}
        disabled={pending}
        onClick={() => {
          if (!window.confirm(fmt(m.profile.confirmRemove, { value }))) return;
          start(async () => {
            const r = await requestRemoval(kind, id);
            if (r.ok) setMessage({ success: r.removed ? m.profile.removed : m.profile.removalSent });
            else setMessage({ error: r.error === "lastEmail" ? m.profile.lastEmail : m.login.errorGeneric });
          });
        }}
      >
        {m.profile.remove}
      </button>
      {message.error && <span role="alert" className="text-xs text-red-600 dark:text-red-400">{message.error}</span>}
      {message.success && <span className="text-xs text-green-700 dark:text-green-400">{message.success}</span>}
    </span>
  );
}

/** Withdraw my open removal request. */
export function CancelRemoval({ requestId }: { requestId: string }) {
  const { m } = useI18n();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        className="rounded-md px-2 py-0.5 text-xs underline hover:bg-card disabled:opacity-50"
        disabled={pending}
        onClick={() => start(async () => {
          const r = await cancelRemoval(requestId);
          setError(r.ok ? "" : m.login.errorGeneric);
        })}
      >
        {m.profile.cancelRequest}
      </button>
      {error && <span role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</span>}
    </span>
  );
}

/** Add a phone or a nickname (applies straight away). */
export function AddSimple({ kind }: { kind: "phone" | "nickname" }) {
  const { m } = useI18n();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-1"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await (kind === "phone" ? addPhone : addNickname)(value);
          setError(r.ok ? "" : r.error === "taken" ? "" : errorText(r, m));
          if (r.ok || r.error === "taken") setValue("");
        });
      }}
    >
      <div className="flex gap-2">
        <input
          className={input}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={kind === "phone" ? m.profile.phonePlaceholder : m.profile.addNickname}
          type={kind === "phone" ? "tel" : "text"}
          aria-label={kind === "phone" ? m.profile.addPhone : m.profile.addNickname}
          required
        />
        <button className={button} disabled={pending || !value.trim()}>{m.profile.add}</button>
      </div>
      <Feedback error={error} />
    </form>
  );
}

/** Add an email in two steps: send a code to it, then confirm the code. */
export function AddEmail() {
  const { m } = useI18n();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [pending, start] = useTransition();

  if (!open) {
    return (
      <div className="space-y-1">
        <button className={ghost} onClick={() => { setOpen(true); setSuccess(""); }}>+ {m.profile.addEmail}</button>
        <Feedback success={success} />
      </div>
    );
  }

  const reset = () => { setOpen(false); setSent(false); setEmail(""); setCode(""); setError(""); };

  return (
    <form
      className="space-y-2 rounded-md border border-border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          if (!sent) {
            const r = await sendEmailCode(email);
            setError(errorText(r, m));
            if (r.ok) setSent(true);
          } else {
            const r = await confirmEmailCode(email, code);
            setError(errorText(r, m));
            if (r.ok) { reset(); setSuccess(m.profile.emailAdded); }
          }
        });
      }}
    >
      <p className="text-sm text-muted">{m.profile.addEmailHelp}</p>
      <input
        className={`${input} w-full`}
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder={m.login.emailPlaceholder}
        disabled={sent}
        required
      />
      {sent && (
        <input
          className={`${input} w-full text-center font-mono tracking-[0.4em]`}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder={m.login.code}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          autoFocus
          required
        />
      )}
      <div className="flex gap-2">
        <button className={button} disabled={pending || (sent && code.length < 6)}>
          {sent ? m.profile.confirm : m.login.sendCode}
        </button>
        <button type="button" className={ghost} onClick={reset}>{m.profile.cancel}</button>
      </div>
      <Feedback error={error} />
    </form>
  );
}

/** Set or change the password of the current login. */
export function PasswordForm() {
  const { m } = useI18n();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-1"
      onSubmit={(e) => {
        e.preventDefault();
        setSuccess("");
        if (password.length < 8) return setError(m.profile.passwordTooShort);
        start(async () => {
          const { error } = await createClient().auth.updateUser({ password });
          setError(error ? m.login.errorGeneric : "");
          if (!error) { setPassword(""); setSuccess(m.profile.passwordSaved); }
        });
      }}
    >
      <div className="flex gap-2">
        <input
          className={input}
          type="password"
          autoComplete="new-password"
          placeholder={m.profile.newPassword}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <button className={button} disabled={pending}>{m.profile.setPassword}</button>
      </div>
      <Feedback error={error} success={success} />
    </form>
  );
}
