"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { PROFILE_TABS, type ProfileTab } from "./tabs";

/**
 * The profile's parts side by side: swipe between them or tap their icons. The track takes the
 * height of the part showing, and the URL remembers it (?tab=) so a link can open one.
 */
export function ProfileTabs({ initial, labels, panes }: { initial: ProfileTab; labels: Record<ProfileTab, string>; panes: Record<ProfileTab, ReactNode> }) {
  const track = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  const paneRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [pane, setPane] = useState(PROFILE_TABS.indexOf(initial));

  const goTo = (i: number, smooth = true) => {
    const el = track.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: smooth ? "smooth" : "instant" });
  };

  // Start on the tab from the URL.
  useLayoutEffect(() => {
    goTo(PROFILE_TABS.indexOf(initial), false);
  }, [initial]);

  // Only as tall as the part showing (the others would leave empty space below).
  useEffect(() => {
    const el = paneRefs.current[pane];
    const t = track.current;
    if (!el || !t) return;
    const fit = () => (t.style.height = `${el.offsetHeight}px`);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    const url = new URL(location.href);
    url.searchParams.set("tab", PROFILE_TABS[pane]);
    history.replaceState(history.state, "", url);
    return () => ro.disconnect();
  }, [pane]);

  const onScroll = () => {
    const el = track.current;
    if (!el) return;
    const progress = el.scrollLeft / el.clientWidth;
    if (indicator.current) indicator.current.style.transform = `translateX(${progress * 100}%)`;
    const next = Math.round(progress);
    if (next !== pane) setPane(next);
  };

  return (
    <div className="space-y-6">
      <nav className="relative flex border-b border-border">
        <span
          ref={indicator}
          className="absolute bottom-0 h-0.5 w-1/3 bg-accent"
          style={{ transform: `translateX(${PROFILE_TABS.indexOf(initial) * 100}%)` }}
          aria-hidden="true"
        />
        {PROFILE_TABS.map((t, i) => (
          <button
            key={t}
            type="button"
            onClick={() => goTo(i)}
            aria-label={labels[t]}
            aria-current={pane === i ? "page" : undefined}
            title={labels[t]}
            className={`flex flex-1 items-center justify-center py-3 transition-colors ${pane === i ? "text-accent" : "text-muted hover:text-foreground"}`}
          >
            {ICONS[t]}
          </button>
        ))}
      </nav>
      <div
        ref={track}
        onScroll={onScroll}
        className="-mx-4 flex snap-x snap-mandatory items-start overflow-x-auto overflow-y-hidden overscroll-x-contain transition-[height] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {PROFILE_TABS.map((t, i) => (
          <div
            key={t}
            ref={(el) => {
              paneRefs.current[i] = el;
            }}
            className="w-full shrink-0 snap-start snap-always px-4 pb-2"
            aria-hidden={pane !== i}
            inert={pane !== i}
          >
            {panes[t]}
          </div>
        ))}
      </div>
    </div>
  );
}

const icon = (children: ReactNode) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

const ICONS: Record<ProfileTab, ReactNode> = {
  // The blank profile picture: head and shoulders.
  contact: icon(
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" />
    </>,
  ),
  calendar: icon(
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>,
  ),
  notifications: icon(
    <>
      <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </>,
  ),
};
