"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { cls } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import type { PosterOption } from "@/lib/tmdb";
import { searchPosters, setPoster } from "./actions";

/** Hosts pick the film's poster from TMDB results (searched by the title at first). */
export function PosterPicker({ sessionId, title, current }: { sessionId: string; title: string; current: string | null }) {
  const { m } = useI18n();
  const [query, setQuery] = useState(title);
  const [options, setOptions] = useState<PosterOption[] | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const searched = useRef(false);

  const search = (q: string) =>
    start(async () => {
      setError("");
      const r = await searchPosters(sessionId, q);
      if (r.ok) setOptions(r.options);
      else setError(r.error === "noToken" ? m.poster.noToken : m.login.errorGeneric);
    });

  // Without a poster yet, look for one straight away.
  useEffect(() => {
    if (current || searched.current) return;
    searched.current = true;
    search(title);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  const choose = (url: string | null) =>
    start(async () => {
      setError("");
      const r = await setPoster(sessionId, url);
      if (!r.ok) setError(m.login.errorGeneric);
    });

  return (
    <div className="space-y-3">
      {current && (
        <div className="flex items-end gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- TMDB image */}
          <img src={current} alt={m.poster.current} className="w-24 rounded-md" />
          <button type="button" className={cls.ghost} disabled={pending} onClick={() => choose(null)}>{m.poster.remove}</button>
        </div>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          search(query);
        }}
      >
        <input className={cls.input} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={m.poster.search} />
        <button className={cls.button} disabled={pending || !query.trim()}>{m.poster.search}</button>
      </form>
      {options && options.length === 0 && <p className={cls.muted}>{m.poster.none}</p>}
      {options && options.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {options.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                disabled={pending}
                onClick={() => choose(o.url)}
                aria-pressed={o.url === current}
                className={`block w-full overflow-hidden rounded-md border-2 text-left ${o.url === current ? "border-accent" : "border-transparent"}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- TMDB image */}
                <img src={o.url} alt="" className="aspect-[2/3] w-full object-cover" loading="lazy" />
                <span className="block truncate px-1 text-xs">{o.title}{o.year ? ` (${o.year})` : ""}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
