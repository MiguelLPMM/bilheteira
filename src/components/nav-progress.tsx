"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * A thin bar at the top from the moment an internal link is tapped until the new page shows,
 * so a slow load never looks like a missed tap.
 */
export function NavProgress() {
  const pathname = usePathname();
  // The page we were on when the tap happened; the bar shows until the path changes.
  const [from, setFrom] = useState<string | null>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      setFrom(location.pathname);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  useEffect(() => {
    if (!from) return;
    const t = setTimeout(() => setFrom(null), 15000);
    return () => clearTimeout(t);
  }, [from]);

  if (!from || from !== pathname) return null;
  return <div aria-hidden className="nav-progress fixed inset-x-0 top-0 z-50 h-0.5 bg-accent" />;
}
