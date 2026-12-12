"use client";

import { useEffect, useRef, useState } from "react";

/**
 * One line "main · suffix" that fits its width: when the whole line is too long the suffix
 * goes short ("6 bilhetes" → "6"), and if it still doesn't fit, `main` is cut with "…" (the
 * suffix always stays visible).
 */
export function FitLine({ main, full, short, className = "" }: { main: string; full: string; short: string; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // Fires once right away and again whenever the width changes.
    const ro = new ResizeObserver(() => setCompact((probe.current?.offsetWidth ?? 0) > el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [main, full]);

  if (!full) return <span className={`block truncate ${className}`}>{main}</span>;
  const suffix = compact ? short : full;
  return (
    <span ref={box} className={`relative flex min-w-0 ${className}`}>
      {main && <span className="truncate">{main}</span>}
      <span className="shrink-0 whitespace-pre">{main ? ` · ${suffix}` : suffix}</span>
      {/* The whole line at full length, invisible, to know whether it fits. */}
      <span ref={probe} aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0 whitespace-pre">
        {main ? `${main} · ${full}` : full}
      </span>
    </span>
  );
}
