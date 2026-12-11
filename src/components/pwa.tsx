"use client";

import { useEffect, useSyncExternalStore } from "react";
import { offlineTickets, type OfflineTicket } from "@/app/sessions/offline";
import { useI18n } from "@/i18n/client";

/** Where the offline copies live; public/offline.html reads the same names. */
const TICKETS = "bilheteira-tickets";
const INDEX = "/offline/index.json";
const imageKey = (ticketId: string) => `/offline/t/${ticketId}`;

type Stored = Omit<OfflineTicket, "url">;

/**
 * Registers the service worker and keeps this device's offline copy of my tickets in step:
 * new tickets are saved, ones no longer mine (or of ended sessions) are dropped, and
 * everything is wiped when nobody is logged in.
 */
export function PwaClient({ loggedIn }: { loggedIn: boolean }) {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
    if (!("caches" in window)) return;
    if (!loggedIn) {
      caches.delete(TICKETS).catch(() => {});
      return;
    }
    syncTickets().catch(() => {});
  }, [loggedIn]);
  return null;
}

async function syncTickets() {
  const cache = await caches.open(TICKETS);
  const old: Stored[] = await cache.match(INDEX).then((r) => (r ? r.json() : []), () => []);
  // Only count a ticket as saved if its image is really there.
  const have = (await Promise.all(old.map(async (t) => ((await cache.match(imageKey(t.ticketId))) ? t.key : null)))).filter(
    (k): k is string => !!k,
  );
  const list = await offlineTickets(have);
  if (!list) return;

  const kept: Stored[] = [];
  for (const { url, ...t } of list) {
    if (url) {
      const res = await fetch(url).catch(() => null);
      if (!res?.ok) continue;
      await cache.put(imageKey(t.ticketId), new Response(await res.blob(), { headers: { "Content-Type": "image/png" } }));
    }
    kept.push(t);
  }
  const keep = new Set(kept.map((t) => imageKey(t.ticketId)));
  for (const t of old) if (!keep.has(imageKey(t.ticketId))) await cache.delete(imageKey(t.ticketId));
  await cache.put(INDEX, new Response(JSON.stringify(kept), { headers: { "Content-Type": "application/json" } }));
}

// The install prompt can fire before any component mounts, so catch it here.
type InstallEvent = Event & { prompt: () => Promise<void> };
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    listeners.forEach((l) => l());
  });
}

const DISMISSED = "install-hint-dismissed";

function installState(): "none" | "prompt" | "ios" {
  if (localStorage.getItem(DISMISSED)) return "none";
  const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone;
  if (standalone) return "none";
  if (deferred) return "prompt";
  return /iPhone|iPad|iPod/.test(navigator.userAgent) ? "ios" : "none";
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** "Install the app" card: a button where the browser offers it, instructions on iPhone. */
export function InstallHint() {
  const { m } = useI18n();
  const state = useSyncExternalStore(subscribe, installState, () => "none" as const);
  if (state === "none") return null;
  const dismiss = () => {
    localStorage.setItem(DISMISSED, "1");
    listeners.forEach((l) => l());
  };
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-3 text-sm">
      <span className="flex-1">{state === "ios" ? m.pwa.iosHelp : m.pwa.installHelp}</span>
      {state === "prompt" && (
        <button
          type="button"
          className="rounded-md bg-accent px-3 py-1 font-medium text-accent-foreground"
          onClick={async () => {
            await deferred?.prompt();
            deferred = null;
            listeners.forEach((l) => l());
          }}
        >
          {m.pwa.install}
        </button>
      )}
      <button type="button" className="text-muted hover:underline" onClick={dismiss}>
        {m.pwa.dismiss}
      </button>
    </div>
  );
}
