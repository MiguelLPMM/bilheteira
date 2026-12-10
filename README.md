# Bilheteira

A PWA for sharing cinema tickets (Cinemas NOS) with friends and family. An admin uploads
the ticket PDFs; the app cuts them into one ticket per seat, assigns seats to the people
going, and lets them view, download, copy or share their ticket. A countdown shows how long
until the film starts.

**Stack:** Next.js 16 (App Router, TypeScript, Tailwind 4) on Vercel · Supabase (Postgres,
Auth, Storage) · pdf.js + pdf-lib for the tickets.

## Status

| Phase | What                                              | State       |
|-------|---------------------------------------------------|-------------|
| 0     | Project setup, keep-alive cron                    | done        |
| 1     | Ticket engine (parse, sort, cut, merge, PNG)      | done        |
| 2     | Database schema, permissions, storage             | next        |
| 3     | Login (Google + email code)                       |             |
| 4     | Admin: people, groups, upload, list, assignments  |             |
| 5     | User: sessions, countdown, tickets                |             |
| 6+    | Timeline, PWA, push, calendar, posters, Gmail import |          |

## Getting started

Requires Node 24+.

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3000
```

| Command             | Does                                         |
|---------------------|----------------------------------------------|
| `npm run dev`       | Development server                           |
| `npm run build`     | Production build                             |
| `npm test`          | Engine tests (Vitest)                        |
| `npm run typecheck` | TypeScript check                             |
| `npm run lint`      | ESLint                                       |

### Ticket lab (dev only)

`/dev/tickets` lets you drop NOS ticket PDFs and see what the engine does: parsed
screening info, one PNG per seat, PDF downloads per mode (all / row / split / single) and
for a custom selection, copy to clipboard and share. It returns 404 in production builds.

## Ticket engine — `src/lib/tickets`

Runs in the browser and in Node; pdf.js is passed in (`loadPdfjs()` in the browser,
`pdfjs-dist/legacy` in Node).

| File         | Purpose                                                              |
|--------------|----------------------------------------------------------------------|
| `parse.ts`   | Reads every page: cinema, title, format, room, date, start, expected end, ticket type, price, row, seat, ticket UUID and cut position |
| `group.ts`   | Sort (row, then seat), runs of consecutive seats, the four grouping modes, file names |
| `pdf.ts`     | Cuts tickets (header + seat block + footer) into vector PDFs; merges PDFs |
| `render.ts`  | Renders a PDF page to a canvas (PNG at 3×, ~216 dpi)                  |
| `time.ts`    | Europe/Lisbon wall time → instants; end after midnight → next day     |
| `layout.ts`  | Cut positions for the NOS ticket layout                               |
| `browser.ts` | Browser helpers: pdf.js loader, PNG blob, download, copy, share       |

Notes:

- A NOS purchase PDF holds 1–6 tickets, two per A4 page; all pages are read.

### Tests

The tests use real ticket PDFs. Those are valid tickets, so **PDFs are never committed**:
`*.pdf` and `fixtures/` are gitignored. Put them in `fixtures/doomsday/` (or point
`TICKETS_FIXTURE_DIR` elsewhere):

```
fixtures/doomsday/
  *.pdf                                   original NOS purchase PDFs
  expected/{all,row,split,single}/*.pdf   reference cut tickets (names and pixels are compared)
```

Tests that need the PDFs are skipped when the folder is missing.

## Deployment

- **Vercel** builds from GitHub. Set the variables from `.env.example` under
  Project → Settings → Environment Variables.
- **Keep-alive:** `vercel.json` schedules `GET /api/keep-alive` daily (06:00 UTC). It
  queries Supabase so the free project is never paused for inactivity. It needs
  `CRON_SECRET`, which Vercel sends as a Bearer token.
