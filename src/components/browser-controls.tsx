"use client";

import { useRouter } from "next/navigation";
import { useI18n } from "@/i18n/client";
import { type BrowserOrder, type BrowserView, ORDER_COOKIE, VIEW_COOKIE } from "@/lib/browser-prefs";

const YEAR = 60 * 60 * 24 * 365;

/** Order (newest / oldest first) and list / grid, remembered in cookies so the page renders them. */
export function BrowserControls({ view, order }: { view: BrowserView; order: BrowserOrder }) {
  const { m } = useI18n();
  const router = useRouter();
  const set = (name: string, value: string) => {
    document.cookie = `${name}=${value}; path=/; max-age=${YEAR}; samesite=lax`;
    router.refresh();
  };
  const seg = (active: boolean) => `flex items-center px-2.5 py-1.5 ${active ? "bg-card text-foreground" : "text-muted hover:bg-card"}`;
  const orderLabel = order === "desc" ? m.browser.newestFirst : m.browser.oldestFirst;

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        className="flex items-center rounded-md border border-border px-2.5 py-1.5 text-muted hover:bg-card hover:text-foreground"
        title={orderLabel}
        aria-label={orderLabel}
        onClick={() => set(ORDER_COOKIE, order === "desc" ? "asc" : "desc")}
      >
        <OrderIcon down={order === "desc"} />
      </button>
      <div className="flex overflow-hidden rounded-md border border-border" role="group">
        <button type="button" aria-pressed={view === "list"} title={m.browser.list} aria-label={m.browser.list} className={seg(view === "list")} onClick={() => set(VIEW_COOKIE, "list")}>
          <ListIcon />
        </button>
        <button type="button" aria-pressed={view === "grid"} title={m.browser.grid} aria-label={m.browser.grid} className={`${seg(view === "grid")} border-l border-border`} onClick={() => set(VIEW_COOKIE, "grid")}>
          <GridIcon />
        </button>
      </div>
    </div>
  );
}

/** Arrow with lines getting shorter: newest first (down) or oldest first (up). */
function OrderIcon({ down }: { down: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {down ? <path d="M4 2.5v11M1.5 11 4 13.5 6.5 11" /> : <path d="M4 13.5v-11M1.5 5 4 2.5 6.5 5" />}
      <path d="M9 4h5.5M9 8h4M9 12h2.5" />
    </svg>
  );
}

function ListIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function GridIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <rect x="2" y="2" width="5" height="5" rx="1" />
      <rect x="9" y="2" width="5" height="5" rx="1" />
      <rect x="2" y="9" width="5" height="5" rx="1" />
      <rect x="9" y="9" width="5" height="5" rx="1" />
    </svg>
  );
}
