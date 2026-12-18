"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { offlineTickets, type OfflineTicket } from "@/app/sessions/offline";
import { useI18n } from "@/i18n/client";
import { canOfferPush, turnOnPush } from "@/lib/push/browser";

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
  useBackUpOnLaunch();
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

const LAUNCH = "bilheteiraLaunch";
let launchChecked = false;

/** Put a marked copy of this page underneath it in the history. */
function addUpStep() {
  // Next.js keeps its own data in history.state: keep it in both entries.
  const state = history.state as Record<string, unknown> | null;
  history.replaceState({ ...state, [LAUNCH]: true }, "");
  history.pushState({ ...state }, "", location.href);
}

/**
 * The installed app opened straight on an inner page (a notification, a shared link) has
 * nothing to go back to, so the back gesture would close it. Put a step underneath: going back
 * to it opens where the page's "←" link points, or Home, and that page gets a step of its own,
 * so back climbs up like breadcrumbs until Home (then the app closes, as usual).
 */
function useBackUpOnLaunch() {
  const router = useRouter();
  const pathname = usePathname();
  const climbing = useRef(false);

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      if (!(e.state as Record<string, unknown> | null)?.[LAUNCH]) return;
      // Hidden earlier pages stay in the DOM: take the visible page's link.
      const up = [...document.querySelectorAll<HTMLAnchorElement>("[data-up] a")].find((a) => a.checkVisibility());
      const raw = up?.getAttribute("href") ?? "/";
      const href = raw.startsWith("/") ? raw : "/";
      climbing.current = href !== "/";
      // After Next.js has handled this same back step (it would undo an immediate replace).
      setTimeout(() => router.replace(href), 0);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [router]);

  useEffect(() => {
    if (!launchChecked) {
      launchChecked = true;
      const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone;
      if (standalone && pathname !== "/" && history.length === 1) addUpStep();
    } else if (climbing.current && pathname !== "/") {
      climbing.current = false;
      addUpStep();
    }
  }, [pathname]);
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

const useInstallState = () => useSyncExternalStore(subscribe, installState, () => "none" as const);

/** "Install the app" card: a button where the browser offers it, instructions on iPhone. */
export function InstallHint() {
  const { m } = useI18n();
  const state = useInstallState();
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

const NOTIFY_DISMISSED = "notify-hint-dismissed";

/** "Turn on notifications" card, once the install card is out of the way (or not needed). */
export function NotifyHint() {
  const { m } = useI18n();
  const install = useInstallState();
  const [show, setShow] = useState(false);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (localStorage.getItem(NOTIFY_DISMISSED)) return;
    let alive = true;
    canOfferPush().then((v) => alive && setShow(v), () => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!show || install !== "none") return null;
  const dismiss = () => {
    localStorage.setItem(NOTIFY_DISMISSED, "1");
    setShow(false);
  };
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-3 text-sm">
      <span className="flex-1">
        {m.pwa.notifyHelp}
        {error && <span className="block text-red-600 dark:text-red-400">{m.login.errorGeneric}</span>}
      </span>
      <button
        type="button"
        disabled={pending}
        className="rounded-md bg-accent px-3 py-1 font-medium text-accent-foreground disabled:opacity-50"
        onClick={() =>
          start(async () => {
            const r = await turnOnPush();
            setError(r === "error");
            if (r === "on") setShow(false);
            if (r === "denied") dismiss();
          })
        }
      >
        {m.pwa.notifyOn}
      </button>
      <button type="button" className="text-muted hover:underline" onClick={dismiss}>
        {m.pwa.dismiss}
      </button>
    </div>
  );
}
