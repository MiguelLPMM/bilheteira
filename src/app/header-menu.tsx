"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/i18n/client";
import { useCloseOnBack } from "@/lib/use-close-on-back";

/** Burger button and the side menu it slides in (Sessions, Groups, Admin, Profile). */
export function NavDrawer({ isAdmin, waiting, invites }: { isAdmin: boolean; waiting: number; invites: number }) {
  const { m } = useI18n();
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  // The header's backdrop blur would trap fixed children inside it: render the menu in <body>.
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);

  // Close when the page changes (a link was followed) and on Escape.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  // The phone's back gesture closes the menu rather than leaving the page.
  useCloseOnBack(open, () => setOpen(false));

  const items = [
    { href: "/sessions", label: m.nav.sessions, active: pathname.startsWith("/sessions") || pathname === "/history" },
    { href: "/groups", label: m.nav.groups, active: pathname.startsWith("/groups"), badge: invites, badgeTitle: m.invites.title },
    { href: "/payments", label: m.pay.title, active: pathname.startsWith("/payments") },
    { href: "/profile", label: m.nav.profile, active: pathname.startsWith("/profile") },
    ...(isAdmin ? [{ href: "/admin", label: m.admin.nav, active: pathname.startsWith("/admin"), badge: waiting, badgeTitle: m.admin.removalRequests }] : []),
  ];

  return (
    <>
      <button
        type="button"
        className="relative -ml-2 rounded p-2 hover:bg-card"
        aria-label={m.nav.menu}
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        {waiting + invites > 0 && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-amber-500" />}
      </button>

      {mounted && createPortal(<>
      {/* Always rendered so it can animate in and out. */}
      <div
        className={`fixed inset-0 z-40 bg-black/40 transition-opacity duration-300 ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 max-w-[80vw] flex-col border-r border-border bg-background shadow-xl transition-transform duration-300 ease-out ${open ? "translate-x-0" : "-translate-x-full"}`}
        aria-hidden={!open}
        inert={!open}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <Link href="/" className="font-bold tracking-tight" onClick={() => setOpen(false)}>🎟️ {m.app.name}</Link>
          <button type="button" className="rounded p-1 text-lg leading-none hover:bg-card" aria-label={m.nav.closeMenu} onClick={() => setOpen(false)}>
            ×
          </button>
        </div>
        <nav className="flex flex-col p-2">
          {items.map((i) => (
            <Link
              key={i.href}
              href={i.href}
              onClick={() => setOpen(false)}
              className={`flex items-center justify-between rounded-md px-3 py-2.5 ${i.active ? "bg-card font-semibold" : "hover:bg-card"}`}
            >
              {i.label}
              {"badge" in i && i.badge ? (
                <span className="rounded-full bg-amber-500 px-1.5 text-xs font-medium text-white" title={i.badgeTitle}>{i.badge}</span>
              ) : null}
            </Link>
          ))}
        </nav>
        <div className="mt-auto flex gap-4 border-t border-border px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-xs text-muted">
          <Link href="/privacy" className="hover:underline" onClick={() => setOpen(false)}>{m.legal.privacy}</Link>
          <Link href="/terms" className="hover:underline" onClick={() => setOpen(false)}>{m.legal.terms}</Link>
        </div>
      </aside>
      </>, document.body)}
    </>
  );
}

/** My name in the header; opens Profile and Log out. */
export function UserMenu({ name, logout }: { name: string; logout: () => Promise<void> }) {
  const { m } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className="flex items-center gap-1 rounded px-2 py-1 text-sm hover:bg-card"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {name}
        <span className={`text-[10px] transition-transform duration-200 ${open ? "rotate-180" : ""}`} aria-hidden="true">▾</span>
      </button>
      <div
        role="menu"
        className={`absolute right-0 top-full z-30 mt-1 w-40 origin-top-right rounded-md border border-border bg-background p-1 shadow-lg transition duration-150 ${open ? "scale-100 opacity-100" : "pointer-events-none scale-95 opacity-0"}`}
        inert={!open}
      >
        <Link role="menuitem" href="/profile" className="block rounded px-3 py-2 text-sm hover:bg-card" onClick={() => setOpen(false)}>
          {m.nav.profile}
        </Link>
        <form action={logout}>
          <button role="menuitem" className="block w-full rounded px-3 py-2 text-left text-sm hover:bg-card">{m.nav.logout}</button>
        </form>
      </div>
    </div>
  );
}
