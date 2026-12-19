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
| 2     | Database schema, permissions, storage             | done        |
| 3     | Login, profile, language and theme                | done        |
| 4     | Admin: people, groups, upload, list, assignments, removal requests | done |
| 5     | User: sessions, countdown, tickets, swaps, check-in | done |
| 6     | Timeline: auto-open, hiding at 08:00, history, cleanup | done    |
| 7     | PWA: install, offline tickets, screen kept on      | done        |
| 8     | Push notifications, calendar, posters, access log  | done        |
| 9     | Gmail import                                       | done        |
| 10    | Polish (PT/EN, dark mode)                          | done        |

## Getting started

Requires Node 24+. Tests run through `scripts/vitest.mjs`, which works around a Windows
drive-letter issue in some terminals.

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3000
```

| Command             | Does                                         |
|---------------------|----------------------------------------------|
| `npm run dev`       | Development server                           |
| `npm run build`     | Production build                             |
| `npm test`          | Unit tests: ticket engine, CSV reader, date formats, name matching (Vitest) |
| `npm run typecheck` | TypeScript check                             |
| `npm run lint`      | ESLint                                       |
| `npm run test:db`   | Permission tests against the Supabase project in `.env.local` (creates and deletes temporary users and data) |
| `npm run db:push`   | Apply new migrations to the linked Supabase project |
| `npm run db:types`  | Regenerate `src/lib/supabase/database.types.ts` from the database |
| `npm run make-admin -- <email> <first> <last>` | Create (or find) a profile and make it a site admin |

### Ticket lab (dev only)

`/dev/tickets` lets you drop NOS ticket PDFs and see what the engine does: parsed
screening info, one PNG per seat, PDF downloads per mode (all / row / split / single) and
for a custom selection, copy to clipboard and share. It returns 404 in production builds.

## App structure

| Path                      | What |
|---------------------------|------|
| `src/app/layout.tsx`      | Root layout: language, theme, header, footer. `instant = false`: pages depend on the visitor |
| `src/app/login/`          | Login: Google, 6-digit email code, or password |
| `src/app/auth/`           | Google sign-in callback, logout |
| `src/app/profile/`        | Own profile: see data, add emails (verified with a code), phones, set a password (nicknames are admin-only) |
| `src/app/groups/[id]/`    | A group as a member sees it: its upcoming and past sessions I may see ("Gerir grupo" for admins) |
| `src/app/admin/`          | Admin: groups (settings, members, roles, contacts, group nicknames, add person, CSV import) and, for site admins, all people |
| `src/app/sessions/`       | New session from NOS PDFs (`new/`), session management (`[id]/manage/`): tickets, add PDFs, NOS link, groups, hosts, visibility, delete |
| `src/lib/format.ts`       | Session date/time (both days written out when it runs past midnight) and prices |
| `src/lib/admin.ts`        | `getAdminContext()` / `requireAdmin()`: which groups the user administers |
| `src/lib/match-names.ts`  | Cleans typed names (emojis, numbering) and matches them to profiles (names someone is called by — main nickname/display name, full name, other nicknames — beat a bare first name or surname; case/accent-insensitive; several matches in the winning tier → ask) |
| `src/lib/people-csv.ts`   | Reads a people list exported from Excel/Sheets as CSV (PT or EN headers, `;` or `,`) |
| `src/components/ui.tsx`   | Shared styles and small layout pieces |
| `src/proxy.ts`            | Refreshes the Supabase login cookie on every request (no permission checks here) |
| `src/lib/auth.ts`         | `getCurrentUser()`: login, linked person (or none), site admin flag |
| `src/lib/supabase/`       | Clients: `server.ts` (as the user), `client.ts` (browser), `admin.ts` (secret key, server only), generated `database.types.ts` |
| `src/i18n/`               | UI text in Portuguese (default) and English; chosen language and theme are cookies. Switching the language also saves it on the profile (`profiles.locale`), so push notifications and the calendar feed, made without a browser, use it |

**Login model.** Supabase Auth creates one login per email address. A person (profile) can
have several emails, so `profile_logins` maps each login to its person; logging in with any
email listed on a profile opens that profile. A login whose email is on no profile works
but sees only what anonymous visitors see.

Email templates for the login codes: [docs/email-templates.md](docs/email-templates.md).

## Ticket engine — `src/lib/tickets`

Runs in the browser and in Node; pdf.js is passed in (`loadPdfjs()` in the browser,
`pdfjs-dist/legacy` in Node).

| File         | Purpose                                                              |
|--------------|----------------------------------------------------------------------|
| `parse.ts`   | Reads every page: cinema, title, format, room, date, start, expected end, ticket type, price, row, seat, ticket UUID and cut position |
| `group.ts`   | Sort (row, then seat), runs of consecutive seats, the four grouping modes, file names |
| `pdf.ts`     | Cuts tickets (header + type line + seat block + footer) into vector PDFs; merges PDFs |
| `render.ts`  | Renders a PDF page to a canvas (PNG at 3×, ~216 dpi)                  |
| `time.ts`    | Europe/Lisbon wall time → instants; end after midnight → next day     |
| `layout.ts`  | Measurements for cutting the NOS ticket layout                        |
| `browser.ts` | Browser helpers: pdf.js loader, PNG blob, download, copy, share       |

Notes:

- A NOS purchase PDF holds 1–6 tickets, up to two per A4 page; all pages are read.
- NOS prints the header (cinema, film, room/time/date) on the first page only and the footer
  on the last page only; some purchases repeat the "type  price" line above every seat. Every
  cut position is measured from the text, so each cut ticket gets the first page's header, its
  own type line and seat block, and the last page's footer.

### Tests

The tests use real ticket PDFs. Those are valid tickets, so **PDFs are never committed**:
`*.pdf` and `fixtures/` are gitignored. Put them in `fixtures/doomsday/` (or point
`TICKETS_FIXTURE_DIR` elsewhere):

```
fixtures/doomsday/
  *.pdf                                   original NOS purchase PDFs
  expected/{all,row,split,single}/*.pdf   reference cut tickets (names and pixels are compared)
fixtures/odisseia/
  1lugar.pdf                              a one-seat purchase
  6lugares.pdf                            a three-page purchase (header and footer on one page each)
```

Tests that need the PDFs are skipped when the folder is missing.

## Database — `supabase/`

Schema changes are SQL migrations in `supabase/migrations/`, applied with `npm run db:push`
(the project must be linked once: `npx supabase link --project-ref <ref>`). Never edit a
migration that has already been applied; add a new one.

**Tables**

| Area      | Tables |
|-----------|--------|
| People    | `profiles` (first/last name), `profile_logins` (login → person), `profile_emails`, `profile_phones`, `profile_nicknames` (global or per group), `site_admins` |
| Groups    | `groups` (with the group settings), `group_members` (member/admin) |
| Sessions  | `sessions` (film, cinema, times, NOS link, visibility per category), `session_groups`, `session_hosts` |
| Lists     | `session_lists` (main list + sub-lists, raw text, ticket access), `attendees` (one per name, matched profile or guest, check-in) |
| Tickets   | `source_files` (original PDFs), `tickets` (one per seat, assignment), `ticket_prices`, `ticket_grants`, `access_log` |

**Permissions** (Row Level Security; helper functions in the non-exposed `private` schema)

- *Site admins* can do everything.
- *Hosts* of a session = its creator and co-hosts, plus admins of any group the session is
  shared with. They manage the session, lists, tickets and files, and see prices.
- *Session visibility* is set per category — not logged in / outside the groups, group members,
  people on the list — as a level: `none` < `session` < `seats` < `full` (full adds the list).
- *Ticket files* (PDF/PNG) open for hosts, and for people on the list according to the list's
  ticket access: `all`, `own`, or `own_plus` (own + granted).
- A *profile* (name) is visible to people who share a group or a session. Everyone else sees
  one *display name* per person, the same everywhere: `profiles.display_name` (set by site
  admins or admins of the person's groups, `set_display_name`), else first + last name
  (`display_names` RPC). *Nicknames* are only an admin tool for matching names in lists (the
  display name also counts there); people don't see or add their own.
- *Contacts* (emails, phones) are shared per group (`shared_with`). The person and site
  admins see them all. Through a group, only contacts shared with that group are seen: by its
  admins, and by its members if the group allows it (`groups.contacts_visible_to_members`, off
  by default). Hosts and people on a session (unless `sessions.contacts_visible_to_attendees`
  is off) see contacts shared with a group linked to the session. A group admin's additions are
  shared with their group only, so adding someone by an email you know reveals nothing else.
  Contacts a person adds themselves start private; they pick the groups on their profile
  (`set_contact_sharing`). A group admin can take a contact out of their group
  (`unshare_contact`) but cannot delete it. Admin pages show
  everything the viewer can see about a person (through any group or session) and tag what is
  not shared with the group being viewed.
- Logging in with an email that belongs to a profile links the login to it automatically
  (also when the email is added to the profile later). Every listed email is trusted: admins
  add them, or the person confirms them with a code.

**Removing things from your profile** (`request_removal`, tables `removal_requests` +
`removal_request_groups`): adding is immediate, removing is not. Removing an email, phone or
nickname, or no longer sharing a contact with a group (unticking it), needs the approval of the
admins of each group that sees it; each admin decides for their own groups (`decide_removal`),
and groups the person administers agree at once. Something no group sees goes at once. Each
approval takes effect for that group; when all have decided the item is deleted, or kept only in
the groups that refused (a global nickname becomes a nickname of those groups). The person can
withdraw a request (`cancel_removal`, or tick the group again). Site admins see every pending
request on /admin as a last resort (a separate list; the header count is only for groups you
administer). You can't remove your last email; a removed email stops logging in to that
profile: that login then shows "this email was removed from your profile" (`removed_logins`)
until you log in with another email. Leaving a group settles its pending part.

**Admin functions** (RPCs that check permissions themselves): `create_group` (anyone with a
profile; becomes its admin; 3 per hour, 10 per day), `import_people` (add people to one
or more groups — the form and CSV import let you tick them; an email that already exists
reuses that person and shares just that email; phones and nicknames from the row go to the
chosen groups), `admin_add_contact` (group admins add
phones; an email they add stays *pending* — unusable for login — until the person or a site
admin approves it with `review_email`, unless the person never logged in and is only in groups
that admin runs), `my_admin_groups`, `profile_has_login`.

**Invitations**: nobody joins a group without saying yes. When a group admin adds someone they
don't fully manage (the person has logged in, or is in a group that admin doesn't run), the
person gets an invite (`group_invites`, plus a push notification) instead of membership, and
the import reports them as *invited*; nothing else about them changes until they accept. Open
invites show on /groups (accept or decline: `respond_group_invite`; a badge on Groups in the
menu) and on the group's admin page (cancel). Site admins still add people directly. The same
rule covers merging a guest (the target must already share one of the guest's groups; the
others become invites). Group admins can't insert members directly or change a membership
row's person, and hosts can only put people from the session's groups on the list or among
the hosts.

**Other guards**: the database only accepts NOS "buy tickets" links (`cinemas.nos.pt`) and TMDB
poster images, even when someone skips the app and writes to the API; a push subscription
moves to another account only with its own keys (same device); every page refuses to be
framed by other sites (`next.config.ts`).

**Session functions**: `create_session` (follows each group's "who can create sessions"
setting; the creator becomes host and an empty main list is made), `add_session_tickets`
(hosts; a ticket already in the session is reused, one in another session is refused),
`find_tickets` (is this NOS ticket code already uploaded?), `set_session_group`,
`my_session_groups`, `is_host`.

**List of people and seats**: the host types the list on the session's manage page; names are
matched in the browser (`src/lib/match-names.ts`) against members of the session's groups, and
lines that match several people or nobody must be resolved (a person, or a new guest) before
saving. A *guest* is a profile too (`profiles.is_guest`): a name and/or nicknames (all
optional, but at least one), no emails/phones, no login. A new guest from a list is stored as a
nickname in each of the session's groups (not everywhere) and joins them, so the name matches
next time there; making the guest a real person or merging it keeps those nicknames per group. Adding people (form or
CSV) without first and last name also makes guests; their emails/phones are reported as not
kept. `save_session_list` keeps every seat already given: removed people free theirs,
newcomers take the first free seats in ticket order (row, then seat), and more people than
seats is refused. `swap_seats` swaps or moves people by hand. Group admins can turn a guest
into a real profile (`make_profile_real`) or merge it into an existing one (`merge_profiles`;
`merge_conflicts` first lists sessions where both are on the list — the guest leaves those).

**Hosts** are the creator and the people added as hosts (plus site admins). A group admin who
is put on a session's list becomes a host once, if the group's `admins_auto_host` setting is on
(Advanced, default on); removing them sticks.

**Home and session page**: the home page shows session cards (yours first, then others in
your groups) with your seats and a live countdown (`src/lib/timeline.ts`: red in the last
15 min, then "Anúncios", "A começar", "A decorrer"). A card opens `/sessions/[id]`; hosts also
get "Gerir". The session page shows the details, your seat and ticket image, the seat grid
(`src/lib/seat-grid.ts`: rows stacked, seat numbers aligned in columns, numbers missing
in every row collapsed into one gap) and the list, each only as far
as the session's visibility allows. People are shown by their main nickname, or the name as
written in the list (`src/lib/display-names.ts`). `my_seats` / `my_sessions` give your own
seats even when the session hides the list from attendees. Someone who can't see a session
gets "Não estás nesta sessão" (logged-out visitors are sent to log in first).

**Ticket actions** (session page, `src/app/sessions/ticket-tools.tsx`): tickets are picked in
the seat grid. Tapping a seat you can open (`accessible_tickets`, following the list's ticket
access) selects it — your own seat is selected at first; "Escolher vários" switches to tapping
several on and off (with Todos / Nenhum). Under the grid: View (full screen on white; several
stack), PDF (merged when several), PNG(s), Copy (one ticket) and Share (Web Share; if the
browser blocks it after the download, a second tap shares), plus PDF presets for several (per
row, per run of seats, per seat). Files are fetched when you
act: the server action `ticketFiles` signs fresh 5-minute links (storage rules check again)
and writes the action to `access_log` as you. Merging happens in the browser (pdf-lib).

**Seat swaps** (`swap_requests`): someone on the list taps another person's seat and proposes a
swap (`request_swap`). Who decides follows the group's swap setting — the strictest when the
session is in several groups: *both* (the other person accepts, `respond_swap`), *both or
admin* (default: the other person, or an approver with `decide_swap`), *admin*. Approvers are
the session's hosts and the admins of its groups; their own proposals apply at once. A new
proposal replaces your previous one, `cancel_swap` withdraws it, and any change of who sits on
either seat drops the request (`stale`). Pending requests show above the grid on the session
page with the buttons each person may use.

**Check-in** means "my ticket has been scanned at the door". From 15 minutes before the start
until the end, people on the list get "Já entrei" (`check_in`, undo possible). Everyone on the
session page sees ✓ per person and "x de y já entraram"; hosts can also mark people themselves.

**Uploading tickets** happens in the browser: the PDFs are read and each seat is cut into its
own PDF and PNG there, then uploaded with the user's login (storage rules allow hosts only).

**Time** (`src/lib/timeline.ts`, Europe/Lisbon): a session leaves the home page at 08:00 the
morning after it ends (`hiddenFrom`) and moves to `/history`. From 15 minutes before the start
until the end, when I have a seat, the home page becomes two side-by-side pages
(`src/app/home-pager.tsx`): home and my ticket alone (tap for full screen, screen kept on).
Swipe between them (CSS scroll snap) or use the bottom bar (Home / Ticket; outside that window
the Ticket tab is greyed out); opening the app then lands on the ticket, once per app launch. After the cleanup the session page says the tickets were deleted.

**Language and theme**: everything visible has Portuguese and English text, including the
Privacy and Terms pages and the page metadata. Push notifications (`src/lib/push/send.ts`) and
the "Cinema" calendar feed use the person's saved language; a session's .ics and Google link
use the viewer's. The theme is light or dark when chosen (cookie), otherwise it follows the
device live; the phone's status bar colour (`theme-color`) follows it too.

**Navigation**: the header has a burger menu (`src/app/header-menu.tsx`, a drawer rendered in
`<body>` so the header's blur doesn't trap it) with Sessions, Groups (`/groups`), Profile and Admin (with
the removal-request count), and Privacy / Terms at the bottom (the page footer with those
links is only for visitors who aren't logged in); my name opens Profile and Log out; language
and theme stay in the header. The home page shows my next session, my other upcoming ones
(I'm on their lists), then other sessions I can see; each card names its groups above my
seats, then the history link. A session page opened from the Sessions page, the history or a group page goes back there
(`?from=`, kept through the manage page).

**Session lists**: `/sessions` (my sessions, upcoming and past; the menu's "Sessions") and
`/history` (those that left the home page) share `SessionBrowser`
(`src/components/session-browser.tsx`, rows from `src/lib/session-rows.ts`). "My" sessions
are the ones I'm on the list of (outlined in the grid) plus the ones I look after
(`my_hosted_sessions`: host, or admin of a group they're shared with, who fill the lists);
site admins aren't given every session there. Year sections, newest or oldest first, list or
poster grid, from icon buttons on the first year's line; the choice is kept in cookies so the
server renders it. Cards and rows (home and group pages too) show how many tickets I can see.

**Push notifications**: events write rows to `notifications` (an outbox) through database
triggers: a seat given or taken (checked at commit, so a swap reads as one change), a swap
proposed to me (or to the hosts when only an approver decides), my swap refused, being put on
a list (once per session), a new session in one of my groups (when a future session is linked
to the group and its members may see it; once per person and session; not for guests or the
session's hosts), a
group invite, and a reminder before the start (each person picks how long in the
profile, `profiles.reminder_minutes`, default 60, 0 = none; `pg_cron` job `push-reminders`,
every minute, with a preview of when the next one comes). Nobody is told about their own action. Inserting rows
calls `POST /api/push/send` through `pg_net` (URL and secret from Supabase Vault: `app_url`,
`cron_secret`), which sends them with `web-push` to the person's devices
(`push_subscriptions`, turned on per device in the profile) and forgets devices the push
service no longer knows. Texts are in `src/lib/push/compose.ts` (Portuguese). Each person
picks which topics they get (seats, lists, new sessions, swaps, group invites, reminder:
`profiles.push_muted`, `set_push_muted`, `src/lib/push/topics.ts`); turning a device on starts
with all of them. Muted rows stay in the outbox but aren't sent.

**Profile**: three parts side by side — Contacto (name, emails, phones, payment details,
password), Calendário (the feed) and Notificações (device switch, test, topics, reminder
time) — swiped between or picked from icons at the top; `?tab=` opens one. Groups live on
their own page (with "create group").

**Calendar**: an event's location is just the cinema (maps find the place by name); the
notes have the room and the group's seats as ranges, not who sits where (`src/lib/session-event.ts`). The
session page links to `/sessions/[id]/calendar` (one .ics event) and to a Google Calendar "add
event" link. Each person also has a private feed, `/api/calendar/<token>.ics`, named "Cinema",
with every session they're on the list of, past ones included: subscribed once from the profile (Google link with
`cid=`, `webcal://` for Apple), it keeps every session in that one calendar. The token lives in
`calendar_tokens` (no policies; `my_calendar_token`, `reset_calendar_token`).

**Posters** come from TMDB (`src/lib/tmdb.ts`, needs `TMDB_READ_TOKEN`): on the manage page
hosts get the results for the title (whole title, then each part of NOS's "Original -
Português") and pick one, search another name, or remove it. Shown on home cards, the
session page, history and group pages. Sessions of the same film share the poster (database
triggers: a new session takes it from a same-title one; picking one fills the same-title
sessions that have none); a host can still pick another for one session. **Access log**: the manage page lists who viewed, downloaded, copied, shared or
saved offline which ticket, newest first.

**Prices**: NOS prints the full price on every "(1=2)" ticket (Cartão NOS, WTF), but each
pair costs one price. `src/lib/prices.ts` works out what each seat cost when prices are shown
(upload preview, manage page): when a buyer's tickets (by uploader) include any 1=2 ones, what
they paid (one price per pair plus the other tickets) is split evenly over all their seats;
purchases without 1=2 keep the printed prices.

**Payments**: each seat is paid back to whoever bought it — the person who uploaded its PDF,
unless a host picks someone else on the manage page ("Comprado por", `tickets.buyer_id`; it
must be a host or someone on the list). `money_rows` gives the seats, prices and buyers of my
sessions and `src/lib/debts.ts` works out who owes whom: a buyer owes nothing for their own
seats, and two people sitting on each other's tickets only pay the difference. Each person on a
list is paid up or not (`attendees.paid_at`): the person they owe (or a host) ticks it
(`set_paid`), and a "✅" next to a name on the typed list marks it at once. The session page
shows my debt, what I'm owed and, for hosts, everyone's; `/payments` (menu) lists all my debts
and pays each person everything at once. Paying picks whose seats (mine, plus others'
owed to the same person; on `/payments` those only show after "Pagar também por outras pessoas"), then opens `revolut.me/<user>` (the message saying who it's for
is copied first; Revolut can't be prefilled) or the MB WAY app (Android), with buttons to copy
the amount, number and message (the buttons show the apps' marks, `public/brands`, cropped from their logos on
Wikimedia Commons). Revolut username and MB WAY number (empty = the person's
first phone) are set in the profile and live in `payment_settings`, read only by their owner;
others get them through `payment_details`, and only for people they owe.

**Gmail import** (`/admin/gmail`, site admins): Google's token client asks for read-only
Gmail access in the browser (`src/lib/gmail.ts`); the short-lived token is never stored or
sent to the server. The page searches Gmail (default `"Cinemas NOS" has:attachment
filename:pdf`, editable), skips emails imported before (`imported_gmail_messages`),
downloads the PDF attachments and reads them with the same engine as an upload (invoices are
ignored). Tickets are grouped by screening, so several purchases for one showing make one
session. Each screening is shown as new, joining an existing session (same screening, or
some of its tickets already there), already in the app, or held in a session you can't see.
Imported sessions are shared with the groups you pick (remembered on that device). Sessions
that are over keep no files (`mark_session_files_gone`, history only); upcoming ones get
their seats cut like an upload. The save step is shared with the upload form
(`src/app/sessions/save-tickets.ts`); files record `origin = gmail` and the message id.

**App (PWA)**: `src/app/manifest.ts` + icons in `public/icons` make it installable (the home
page shows an "Instalar" button where the browser offers one, and Safari instructions on
iPhone; once that's done or not needed, a card offers to turn notifications on for the device
where they're supported and not on or refused yet — "Agora não" hides either card for good).
**Coming back to the app**: phones resume it as it was left, so the home page fetches itself
again when it comes back into view after more than a minute away (`RefreshOnReturn`);
finished sessions leave (08:00 the morning after) and new ones show up.

**Back gesture** (Android): the menu and the ticket page close with it (`useCloseOnBack`, the
browser's CloseWatcher) instead of leaving the page, and the installed app opened straight on
an inner page (a notification) gets a step underneath: back goes where the page's "←" link
points (`Page` marks it `data-up`), and from there up again, like breadcrumbs, until Home —
only then does back close the app (`PwaClient`). `public/sw.js` only handles page loads: with no network it shows `public/offline.html`.
On every app load, `PwaClient` (root layout) saves my own tickets for sessions that haven't
ended into Cache Storage (`bilheteira-tickets`), through the `offlineTickets` action: only new
or replaced tickets are downloaded and logged (`access_log` action `offline`), ended or lost
ones are dropped, and the cache is wiped when nobody is logged in. The offline page lists
those tickets on white. The ticket viewer and the offline page keep the screen on (Wake Lock).

**Storage** (private buckets): `originals/<session_id>/<file_id>.pdf` and
`tickets/<session_id>/<ticket_id>.pdf|png`, read through short-lived signed URLs.

## Deployment

- **Vercel** builds from GitHub. Set the variables from `.env.example` under
  Project → Settings → Environment Variables. Functions run in Paris (`cdg1` in
  `vercel.json`), next to the Supabase project (eu-west-3): every page makes several
  database round trips, so the two must be in the same region.
- **Keep-alive:** `vercel.json` schedules `GET /api/keep-alive` daily (06:00 UTC). It
  queries Supabase so the free project is never paused for inactivity. It needs
  `CRON_SECRET`, which Vercel sends as a Bearer token.
- **Push:** set `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT`
  (generate the keys with `npx web-push generate-vapid-keys`), and in Supabase Vault
  `app_url` (production URL) and `cron_secret` (same as `CRON_SECRET`).
- **Gmail import:** a separate Google Cloud project with the Gmail API enabled, OAuth
  consent screen in Testing with only the owner as test user, and an OAuth client of type
  "Web application" whose JavaScript origins are the production URL and
  `http://localhost:3000`. Its client ID goes in `NEXT_PUBLIC_GMAIL_CLIENT_ID` (public; no
  secret is used).
- **Posters:** a free TMDB account → Settings → API → "API Read Access Token" in
  `TMDB_READ_TOKEN`.
- **File cleanup:** `GET /api/cleanup` runs daily (04:30 UTC, same secret). It deletes the
  ticket and original PDFs of sessions that started more than 7 days ago, unless the session
  has "keep files" on (`src/lib/cleanup.ts`). The session, list and seats stay as history.
