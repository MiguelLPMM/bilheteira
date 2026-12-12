"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useI18n } from "@/i18n/client";
import { LOCALE_COOKIE, THEME_COLORS, THEME_COOKIE } from "@/i18n/messages";
import { saveLocale } from "./locale-actions";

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
        void saveLocale(next); // also on my profile, for push notifications and my calendar feed
      }}
    >
      {next}
    </button>
  );
}

export function ThemeToggle() {
  const { m } = useI18n();
  // Until a theme is chosen, follow the device as it changes (e.g. automatic dark at night).
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const follow = () => {
      if (!document.cookie.includes(`${THEME_COOKIE}=`)) document.documentElement.classList.toggle("dark", media.matches);
    };
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, []);
  return (
    <button
      className="rounded px-2 py-1 hover:bg-card"
      aria-label={m.nav.themeDark}
      onClick={() => {
        const dark = !document.documentElement.classList.contains("dark");
        document.documentElement.classList.toggle("dark", dark);
        setCookie(THEME_COOKIE, dark ? "dark" : "light");
        // Status bar colour too (both light/dark tags, in case they still follow the device).
        document.querySelectorAll('meta[name="theme-color"]').forEach((el) => {
          el.setAttribute("content", THEME_COLORS[dark ? "dark" : "light"]);
          el.removeAttribute("media");
        });
      }}
    >
      <span className="dark:hidden" title={m.nav.themeDark}>☾</span>
      <span className="hidden dark:inline" title={m.nav.themeLight}>☀</span>
    </button>
  );
}
