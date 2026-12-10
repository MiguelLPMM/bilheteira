import type { Messages } from "@/i18n/messages";

/** Turn a Supabase Auth error into a message for people. */
export function authErrorMessage(
  error: { code?: string; status?: number },
  m: Messages,
  context?: "code" | "password",
): string {
  if (error.code?.includes("rate_limit") || error.status === 429) return m.login.errorRateLimit;
  if (context === "code" || error.code === "otp_expired") return m.login.errorCode;
  if (context === "password" || error.code === "invalid_credentials") return m.login.errorPassword;
  return m.login.errorGeneric;
}
