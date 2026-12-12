import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { I18nProvider } from "@/i18n/client";
import { getLocale, getMessages, getTheme } from "@/i18n/server";
import { THEME_COOKIE } from "@/i18n/messages";
import { NavProgress } from "@/components/nav-progress";
import { PwaClient } from "@/components/pwa";
import { getCurrentUser } from "@/lib/auth";
import { Header } from "./header";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Bilheteira",
  description: "Bilhetes de cinema partilhados com o teu grupo",
  appleWebApp: { capable: true, title: "Bilheteira", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0b0c" },
  ],
};

// Every page depends on the visitor (language, theme, login), so render per request.
export const instant = false;

// Before first paint: follow the device's dark mode unless a theme was chosen.
const themeScript = `(function(){try{if(!document.cookie.includes("${THEME_COOKIE}=")&&matchMedia("(prefers-color-scheme: dark)").matches)document.documentElement.classList.add("dark")}catch(e){}})()`;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [locale, m, theme, user] = await Promise.all([getLocale(), getMessages(), getTheme(), getCurrentUser()]);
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
          <PwaClient loggedIn={!!user?.profile} />
          <NavProgress />
          <Header />
          <div className="flex flex-1 flex-col">{children}</div>
          {/* Logged in, these links live in the side menu. */}
          {!user?.profile && (
            <footer className="flex justify-center gap-4 p-4 text-xs text-muted">
              <Link href="/privacy" className="hover:underline">{m.legal.privacy}</Link>
              <Link href="/terms" className="hover:underline">{m.legal.terms}</Link>
            </footer>
          )}
        </I18nProvider>
      </body>
    </html>
  );
}
