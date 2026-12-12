import "server-only";

export type PosterOption = { id: number; title: string; year: string; url: string };

const IMAGE = "https://image.tmdb.org/t/p/w342";

/** Only TMDB image links may be stored as posters. */
export const isTmdbPoster = (url: string) => /^https:\/\/image\.tmdb\.org\/t\/p\/w\d+\/[\w-]+\.(jpg|png|webp)$/.test(url);

export const tmdbConfigured = () => !!process.env.TMDB_READ_TOKEN;

async function search(query: string): Promise<PosterOption[]> {
  const q = new URLSearchParams({ query, language: "pt-PT", include_adult: "false" });
  const res = await fetch(`https://api.themoviedb.org/3/search/movie?${q}`, {
    headers: { Authorization: `Bearer ${process.env.TMDB_READ_TOKEN}`, Accept: "application/json" },
    next: { revalidate: 86400 },
  });
  if (!res.ok) throw new Error(`TMDB ${res.status}`);
  const body = (await res.json()) as { results?: { id: number; title: string; release_date?: string; poster_path: string | null }[] };
  return (body.results ?? [])
    .filter((r) => r.poster_path)
    .map((r) => ({ id: r.id, title: r.title, year: (r.release_date ?? "").slice(0, 4), url: `${IMAGE}${r.poster_path}` }));
}

/**
 * Posters for a film title. NOS titles are often "Original - Portuguese" ("Dune - Duna: Parte
 * Dois"), so the whole title is tried first, then each part.
 */
export async function findPosters(title: string): Promise<PosterOption[]> {
  const parts = [title, ...title.split(/\s+-\s+/)].map((p) => p.trim()).filter((p, i, all) => p && all.indexOf(p) === i);
  const seen = new Set<number>();
  const out: PosterOption[] = [];
  for (const p of parts) {
    for (const r of await search(p)) {
      if (!seen.has(r.id)) {
        seen.add(r.id);
        out.push(r);
      }
    }
    if (out.length >= 9) break;
  }
  // Exact title matches first (TMDB ranks by popularity), then the rest in TMDB's order.
  const norm = (x: string) => x.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const wanted = new Set(parts.map(norm));
  const rank = (o: PosterOption) => (wanted.has(norm(o.title)) ? 0 : 1);
  return out
    .map((o, i) => ({ o, i }))
    .sort((a, b) => rank(a.o) - rank(b.o) || a.i - b.i)
    .map((x) => x.o)
    .slice(0, 9);
}
