"use client";

import { useRouter } from "next/navigation";
import { useI18n } from "@/i18n/client";
import { LOCALE_COOKIE, THEME_COOKIE } from "@/i18n/messages";

const YEAR = 60 * 60 * 24 * 365;
const setCookie = (name: string, value: string) =>
  (document.cookie = `${name}=${value}; path=/; max-age=${YEAR}; samesite=lax`);

export function LanguageToggle() {
  const { locale, m } = useI18n();
  const router = useRouter();
  const next = locale === "pt" ? "en" : "pt";
  return (
    <button
      className="rounded px-2 py-1 text-xs font-semibold uppercase hover:bg-card"
      title={m.nav.language}
      aria-label={m.nav.language}
      onClick={() => {
        setCookie(LOCALE_COOKIE, next);
        router.refresh();
      }}
    >
      {next}
    </button>
  );
}

export function ThemeToggle() {
  const { m } = useI18n();
  return (
    <button
      className="rounded px-2 py-1 hover:bg-card"
      aria-label={m.nav.themeDark}
      onClick={() => {
        const dark = !document.documentElement.classList.contains("dark");
        document.documentElement.classList.toggle("dark", dark);
        setCookie(THEME_COOKIE, dark ? "dark" : "light");
      }}
    >
      <span className="dark:hidden" title={m.nav.themeDark}>☾</span>
      <span className="hidden dark:inline" title={m.nav.themeLight}>☀</span>
    </button>
  );
}
