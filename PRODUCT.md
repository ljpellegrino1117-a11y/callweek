# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users are physicians on a small rotating 24/7 on-call team (typically a 3-doctor weekly rotation; supports 2 to 6 providers per practice). They check who is on call right now, verify upcoming handoff times, propose or approve shift trades and emergency coverage swaps, and audit fair hour balances from their iPhone, Android phone, or desktop computer between clinical duties.

A secondary role within the same team is the team organizer (one of the physicians or a designated operator), who initializes the private installation, issues private onboarding codes, owns the practice's secondary Google Calendars, and shares calendar access with colleagues as each joins.

## Product Purpose

Callweek is a private, self-hosted on-call calendar and shift-trade ledger for small medical practices. It replaces error-prone text threads, spreadsheets, and ad-hoc calendar edits with a single agreed schedule, minute-accurate hour accounting, an append-only approval log, and automatic two-way Google Calendar sync.

Success means any doctor on the team can glance at their phone Home Screen to know who has call right now, propose a swap in seconds and text a direct link to their colleague, approve changes with full clarity on the exact hour balance, and trust that their phone's Google Calendar reflects only mutually agreed shifts.

## Positioning

Unlike enterprise hospital scheduling suites or informal shared calendars, Callweek is a private, single-practice ledger built around mutual consent and exact fairness:

- Every schedule change — including urgent or emergency coverage — requires explicit in-app approval from every affected physician before altering the confirmed roster or Google Calendar.
- Hours accrue by elapsed minutes across nights and daylight-saving transitions only after an agreed shift finishes, separating posted balances from future scheduled coverage.
- Automatic two-way Google Calendar publishing works immediately for the organizer while colleagues join and receive calendar sharing incrementally, without blocking team publishing or exposing personal calendar events.

## Operating Context

- **Devices and cadence:** Primarily checked on personal iPhones and Android phones installed to the Home Screen as a standalone PWA, with occasional desktop review for longer planning, Google Calendar subscription setup, and JSON/audit exports.
- **Clinical communication:** Callweek does not send push notifications, SMS alerts, or replace a practice's urgent handoff protocol. After submitting a trade request, physicians share a direct request link (`/?request=<id>`) via iOS/Android Messages or their normal team channel and call directly for urgent changes.
- **Google Calendar integration:** Each physician gets a dedicated private secondary Google Calendar (`Callweek · Firstname`). Approved shifts publish automatically; edits or new `On call` events made in Google flow into an in-app review inbox rather than silently overwriting the roster.
- **Privacy boundary:** Each practice runs its own isolated private server and SQLite database outside the repository. No patient information belongs in requests, notes, or exports.

## Capabilities and Constraints

- **Weekly rotation & handoffs:** Configurable Monday start, handoff hour, practice time zone, and 2–6 providers. Overnight shifts ending before noon display on the start day; selecting a date reveals exact handoff times including early-morning coverage inherited from the prior day.
- **Mutual-consent shift trades & corrections:** Proposals support one-way coverage, multi-leg trades, and return shifts within original rotation weeks. Pending proposals appear dashed and never alter confirmed assignments until all affected doctors accept. Corrections and cancellations preserve original and replacement entries in an append-only history and credit ledger.
- **Minute-accurate hour accounting:** Elapsed minutes post automatically once an agreed period ends, handling DST transitions accurately and separating posted credits from pending/future coverage.
- **Incremental two-way Google Calendar sync:** Supports a dedicated service account (preferred, two-way with ~1-minute polling) or desktop OAuth. Organizer publishing starts as soon as the roster is live; non-owner colleagues add their Google email and are verified/shared incrementally via ACL checks without blocking others.
- **Authentication & rolling sessions:** Private invitation codes and salted `scrypt` passwords (14+ characters), no public registration. Rolling 30-day sessions renew automatically when used within 15 days of expiration; password changes revoke all active sessions immediately.
- **Installable PWA with strict cache isolation:** Installable on iPhone Safari and Android Chrome in standalone mode. The service worker caches only public static shell assets and never caches `/api/*`, `/account`, `/review`, `/help`, or non-GET requests so private roster data is never persisted in Cache Storage.
- **One-tap trade sharing:** Submitting a request opens the request detail view with a one-tap Share action (Web Share API with clipboard fallback) pointing directly to `/?request=<id>`.
- **Open-source licensing & data hygiene:** MIT-licensed open-source repository. All in-repo examples, tests, docs, and demo mode use strictly fictional doctors and schedules — never real physician names, emails, credentials, or private practice data.

## Brand Commitments

- **Name:** Callweek.
- **Voice:** Plain, calm, factual 7th-grade English. Short sentences, direct labels, zero clinical jargon or marketing hype.
- **Binding aesthetic reference:** User-pinned Apple HIG clarity and restraint — native iOS/macOS Calendar calm, legibility, and precision (`"make the UI look like something that apple would have created"`).
- **Existing assets:** Brand icon at `public/callweek.svg` (crimson calendar grid motif on white), PWA icons at `public/apple-touch-icon.png`, `public/icon-192.png`, and `public/icon-512.png`, and 7th-grade guide at `public/help.html`.

## Evidence on Hand

- Fictional in-memory demo mode (`npm run demo`, `server/demo.ts`) and sample configuration (`examples/team.json`) with fictional doctors.
- Live scheduling, hour-accounting, Google sync, and API test suites under `tests/`.
- Documentation in `README.md`, `public/help.html`, `docs/google.md`, and `docs/operations.md`.
- **Absences not to fabricate:** No customer testimonials, clinical outcome claims, pricing tiers, or real practice names/rosters exist in this repository and none may be invented.

## Product Principles

1. **Agreed truth first:** The confirmed schedule is sacred; pending ideas, Google edits, and drafts stay visibly distinct until every affected physician approves in-app.
2. **Instant glanceability on mobile:** Opening the app answers "who is on call right now and when is my next handoff?" immediately without navigation friction.
3. **Incremental onboarding without bottlenecks:** One teammate waiting to configure Google Calendar never blocks the rest of the team from syncing or trading shifts.
4. **Private by architecture:** Private practice data stays on the practice's own server, never in public repos, third-party trackers, or browser Cache Storage.
5. **Exact, auditable fairness:** Every minute of call credit and every approval timestamp is verifiable after the fact, with zero silent mutations.

## Accessibility & Inclusion

- High-contrast light and dark modes (WCAG AA >= 4.5:1 text contrast) suitable for bright clinics and dark call rooms.
- Minimum 44px touch targets on mobile controls and >= 16px input font sizes to prevent iOS Safari auto-zoom.
- Full keyboard navigation, visible focus rings, tabular numerals for dates/hours, and strict respect for `prefers-reduced-motion`.
- Plain 7th-grade reading level across in-app labels and `public/help.html`.
