"use client";

import { createContext, use } from "react";
import type { Locale, Messages } from "./messages";

const I18nContext = createContext<{ locale: Locale; m: Messages } | null>(null);

export function I18nProvider({
  locale,
  m,
  children,
}: {
  locale: Locale;
  m: Messages;
  children: React.ReactNode;
}) {
  return <I18nContext value={{ locale, m }}>{children}</I18nContext>;
}

/** UI text for Client Components. */
export function useI18n() {
  const ctx = use(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside I18nProvider");
  return ctx;
}
