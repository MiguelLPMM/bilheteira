import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { I18nProvider } from "@/i18n/client";
import { getLocale, getMessages, getTheme } from "@/i18n/server";
import { THEME_COOKIE } from "@/i18n/messages";
import { Header } from "./header";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Bilheteira",
  description: "Bilhetes de cinema partilhados com o teu grupo",
};

// Every page depends on the visitor (language, theme, login), so render per request.
export const instant = false;

// Before first paint: follow the device's dark mode unless a theme was chosen.
const themeScript = `(function(){try{if(!document.cookie.includes("${THEME_COOKIE}=")&&matchMedia("(prefers-color-scheme: dark)").matches)document.documentElement.classList.add("dark")}catch(e){}})()`;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [locale, m, theme] = await Promise.all([getLocale(), getMessages(), getTheme()]);
  return (
    <html
      lang={locale === "pt" ? "pt-PT" : "en"}
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased ${theme === "dark" ? "dark" : ""}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="flex min-h-full flex-col">
        <I18nProvider locale={locale} m={m}>
          <Header />
          <div className="flex flex-1 flex-col">{children}</div>
          <footer className="flex justify-center gap-4 p-4 text-xs text-muted">
            <Link href="/privacy" className="hover:underline">{m.legal.privacy}</Link>
            <Link href="/terms" className="hover:underline">{m.legal.terms}</Link>
          </footer>
        </I18nProvider>
      </body>
    </html>
  );
}
