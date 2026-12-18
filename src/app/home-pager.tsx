"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "@/i18n/client";
import { useCloseOnBack } from "@/lib/use-close-on-back";
import { TicketViewer, useWakeLock } from "./sessions/ticket-tools";
import { ticketFiles } from "./sessions/ticket-files";

export interface PagerTicket {
  sessionId: string;
  film: string;
  seats: { id: string; label: string }[];
}

/**
 * The home page with a bottom bar: Home and Ticket. Right before a session I have a seat in,
 * the ticket is a second page to the right (swipe or tap the bar), and opening the app in
 * that window lands on it (once per app launch and session). Otherwise the Ticket tab is
 * greyed out.
 */
export function HomePager({ ticket, children }: { ticket: PagerTicket | null; children: ReactNode }) {
  const { m } = useI18n();
  const track = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  const [pane, setPane] = useState(0);

  const goTo = (i: number, smooth = true) => {
    const el = track.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: smooth ? "smooth" : "instant" });
    if (i === 1) window.scrollTo({ top: 0, behavior: smooth ? "smooth" : "instant" });
  };

  // Back on the ticket page returns to Home instead of closing the app.
  useCloseOnBack(pane === 1, () => goTo(0));

  const sessionId = ticket?.sessionId;
  useEffect(() => {
    if (!sessionId) return;
    const key = `auto-open:${sessionId}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    goTo(1, false);
  }, [sessionId]);

  // The ticket page fills the screen between header and bar and never scrolls up or down: its
  // height is measured into --pane-h, and while it shows the track is cut to the screen too.
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const fit = () => {
      const bar = document.querySelector<HTMLElement>("[data-pager-bar]")?.offsetHeight ?? 0;
      const room = window.innerHeight - el.offsetTop;
      el.style.setProperty("--pane-h", `${room - bar}px`);
      el.style.height = pane === 1 ? `${room}px` : "";
      el.style.flex = pane === 1 ? "none" : "";
    };
    fit();
    // No up-down scrolling at all while the ticket shows (sideways still swipes back).
    document.documentElement.style.overflowY = pane === 1 ? "hidden" : "";
    window.addEventListener("resize", fit);
    return () => {
      window.removeEventListener("resize", fit);
      document.documentElement.style.overflowY = "";
    };
  }, [pane]);

  const onScroll = () => {
    const el = track.current;
    if (!el) return;
    // The red line follows the finger: same fraction of the way as the swipe.
    const progress = el.scrollLeft / el.clientWidth;
    if (indicator.current) indicator.current.style.transform = `translateX(${progress * 100}%)`;
    const next = Math.round(progress);
    if (next !== pane) {
      setPane(next);
      if (next === 1) window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <>
      <div
        ref={track}
        onScroll={onScroll}
        className="flex flex-1 snap-x snap-mandatory items-start overflow-x-auto overflow-y-hidden overscroll-x-contain pb-[calc(4.5rem+env(safe-area-inset-bottom))] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <div className="w-full shrink-0 snap-start snap-always">{children}</div>
        {ticket && (
          <div className="h-[var(--pane-h,70dvh)] w-full shrink-0 snap-start snap-always" aria-hidden={pane !== 1} inert={pane !== 1}>
            <TicketPane ticket={ticket} active={pane === 1} />
          </div>
        )}
      </div>

      <nav data-pager-bar className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <div className="relative mx-auto flex max-w-md">
          <span ref={indicator} className="absolute top-0 h-0.5 w-1/2 bg-accent" aria-hidden="true" />
          {[
            { label: m.nav.home, icon: <HomeIcon /> },
            { label: m.nav.ticket, icon: <TicketIcon /> },
          ].map((tab, i) => (
            <button
              key={i}
              type="button"
              onClick={() => goTo(i)}
              disabled={i === 1 && !ticket}
              title={i === 1 && !ticket ? m.ticketPane.notYet : undefined}
              aria-label={tab.label}
              aria-current={pane === i ? "page" : undefined}
              className={`flex flex-1 items-center justify-center py-3 transition-colors disabled:opacity-35 ${pane === i ? "text-accent" : "text-muted"}`}
            >
              {tab.icon}
            </button>
          ))}
        </div>
      </nav>
    </>
  );
}

function TicketPane({ ticket, active }: { ticket: PagerTicket; active: boolean }) {
  const { m } = useI18n();
  const [images, setImages] = useState<{ url: string; label: string }[] | null>(null);
  const [error, setError] = useState("");
  const [full, setFull] = useState(false);
  const loading = useRef(false);

  // Links are fetched the first time the page is shown (that's when it counts as a view).
  useEffect(() => {
    if (!active || images || loading.current) return;
    loading.current = true;
    ticketFiles(ticket.sessionId, ticket.seats.map((s) => s.id), "png", "view").then(
      (r) => {
        if (!r.ok) return setError(r.error === "missing" ? m.tickets.missing : m.tickets.error);
        const byId = new Map(r.files.map((f) => [f.id, f.url]));
        setImages(ticket.seats.map((s) => ({ url: byId.get(s.id)!, label: s.label })));
      },
      () => setError(m.tickets.error),
    );
  }, [active, images, ticket, m]);

  return (
    <main className="mx-auto flex h-full w-full max-w-md flex-col items-center justify-center gap-3 p-3">
      {active && <KeepAwake />}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!images && !error && <p className="text-sm text-muted">{m.ticketPane.loading}</p>}
      {images?.map((i) => (
        <button
          key={i.url}
          type="button"
          className="flex min-h-0 w-full flex-1 items-center justify-center"
          onClick={() => setFull(true)}
          aria-label={`${ticket.film} · ${i.label}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
          <img src={i.url} alt={i.label} className="max-h-full max-w-full rounded-md bg-white object-contain p-1" />
        </button>
      ))}
      {full && images && <TicketViewer images={images} title={ticket.film} onClose={() => setFull(false)} />}
    </main>
  );
}

/** Keeps the screen on while the ticket page is the one showing. */
function KeepAwake() {
  useWakeLock();
  return null;
}

function HomeIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />
    </svg>
  );
}

function TicketIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v3a2 2 0 0 0 0 4v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a2 2 0 0 0 0-4z" />
      <path d="M14 6v12" strokeDasharray="2 2" />
    </svg>
  );
}
