"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/messages";
import { createClient } from "@/lib/supabase/client";
import { authErrorMessage } from "./errors";

type Step = "email" | "code" | "password";

const input =
  "w-full rounded-md border border-border bg-background px-3 py-2 outline-none focus:ring-2 focus:ring-accent";
const primary =
  "w-full rounded-md bg-accent px-3 py-2 font-medium text-accent-foreground disabled:opacity-50";
const link = "text-sm text-muted underline-offset-2 hover:underline";

export function LoginForm({ next, oauthError }: { next: string; oauthError: boolean }) {
  const { m } = useI18n();
  const router = useRouter();
  const supabase = createClient();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(oauthError ? m.login.errorGeneric : "");

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  }

  const done = () => {
    router.replace(next);
    router.refresh();
  };

  const google = () =>
    run(async () => {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
      });
      if (error) setError(authErrorMessage(error, m));
    });

  const sendCode = () =>
    run(async () => {
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { shouldCreateUser: true },
      });
      if (error) setError(authErrorMessage(error, m));
      else setStep("code");
    });

  const verifyCode = () =>
    run(async () => {
      const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: "email" });
      if (error) setError(authErrorMessage(error, m, "code"));
      else done();
    });

  const signInWithPassword = () =>
    run(async () => {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) setError(authErrorMessage(error, m, "password"));
      else done();
    });

  return (
    <div className="space-y-5">
      <button
        onClick={google}
        disabled={busy}
        className="flex w-full items-center justify-center gap-2 rounded-md border border-border px-3 py-2 font-medium hover:bg-card disabled:opacity-50"
      >
        <GoogleIcon /> {m.login.google}
      </button>

      <div className="flex items-center gap-3 text-xs text-muted">
        <span className="h-px flex-1 bg-border" />
        {m.login.or}
        <span className="h-px flex-1 bg-border" />
      </div>

      {step === "code" ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            verifyCode();
          }}
        >
          <p className="text-sm">{fmt(m.login.codeSent, { email })}</p>
          <label className="block space-y-1">
            <span className="text-sm font-medium">{m.login.code}</span>
            <input
              className={`${input} text-center font-mono text-lg tracking-[0.5em]`}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              autoFocus
              required
            />
          </label>
          <button className={primary} disabled={busy || code.length < 6}>{m.login.verify}</button>
          <div className="flex justify-between">
            <button type="button" className={link} onClick={sendCode} disabled={busy}>{m.login.resend}</button>
            <button type="button" className={link} onClick={() => { setStep("email"); setCode(""); }}>
              {m.login.changeEmail}
            </button>
          </div>
        </form>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (step === "password") signInWithPassword();
            else sendCode();
          }}
        >
          <label className="block space-y-1">
            <span className="text-sm font-medium">{m.login.email}</span>
            <input
              className={input}
              type="email"
              autoComplete="email"
              placeholder={m.login.emailPlaceholder}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>
          {step === "password" && (
            <label className="block space-y-1">
              <span className="text-sm font-medium">{m.login.password}</span>
              <input
                className={input}
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
          )}
          <button className={primary} disabled={busy}>
            {step === "password" ? m.login.signIn : m.login.sendCode}
          </button>
          <button
            type="button"
            className={link}
            onClick={() => setStep(step === "password" ? "email" : "password")}
          >
            {step === "password" ? m.login.useCode : m.login.usePassword}
          </button>
        </form>
      )}

      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2c-2 1.5-4.5 2.4-7.2 2.4-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
