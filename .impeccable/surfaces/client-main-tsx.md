---
version: 1
slug: "client-main-tsx"
primary_target: "client/main.tsx"
related_targets: ["client/home.tsx","client/calendar.tsx","client/requests.tsx","client/compose.tsx","client/style.css","client/calendar.css","client/sheets.css"]
---

# Surface Brief: Callweek App (`client/main.tsx`)

- **Scope:** Core authenticated Callweek web application (`client/main.tsx`, `client/home.tsx`, `client/calendar.tsx`, `client/requests.tsx`, `client/compose.tsx`, `client/style.css`, `client/calendar.css`, `client/sheets.css`) across installable iPhone/Android PWA mobile (`< 768px`) and desktop (`>= 768px`) viewports.
- **Mode:** Operate
- **Audience & Job:** Physicians on a small rotating 24/7 call team checking who is on call right now, scanning monthly coverage, proposing or approving shift trades, sharing trade links to Messages, auditing minute-accurate hour balances, and managing Google Calendar sync or Home Screen installation.
- **Proof & Constraints:** Real live schedule spans, pending vs. approved trade state, minute-accurate posted vs. upcoming balances, incremental Google Calendar sync status, 30-day rolling sessions, safe-area inset support for iOS standalone mode, zero cached private data in the service worker, and strictly fictional demo data in-repo.

## Direction contract

- **THESIS:** Callweek owns a calm, native Apple Calendar work surface built specifically for small physician call teams, refusing bloated enterprise shift-scheduling dashboards, decorative chrome cards, and one-sided accent-stripe list rows.
- **OWN-WORLD:** True Apple HIG light (`#F2F2F7` grouped canvas, `#FFFFFF` elevated surfaces, `#1C1C1E` ink, `#007AFF` system blue, `#FF3B30` crimson Today badge) and OLED dark (`#000000` canvas, `#1C1C1E` surfaces) using system typography, translucent frosted navigation bars, grouped inset lists, full-fill tinted event capsules, and slide-up iOS bottom sheets.
- **STORY:** On launch, a doctor immediately sees who is on call right now, scans the month grid, taps a date or `+` to propose a swap, shares the resulting trade link in one tap, and trusts posted hours and Google sync status without leaving the app.
- **FIRST VIEWPORT:** Mobile opens directly to a sticky frosted Month/Year + `Today` + circular `+` header, a compact tappable On Call Now bar, the edge-to-edge swipeable Apple-style month grid, and a 4-tab frosted bottom bar (`Calendar`, `Trades` with unread badge, `Hours`, `Account`); desktop opens to a refined 2-column macOS Calendar split view with the month grid and right inspector rail.
- **FORM:** `seed: none (pinned)` — `"make the UI look like something that apple would have created"` and `"Calendar-first: opens to the Apple-style month grid with a compact On Call Now bar, 4 bottom tabs (Calendar, Trades, Hours, Account), and a quick + swap button"`.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

## Open decisions

- None blocking; desktop and mobile surfaces share the same Apple HIG token set and in-app bottom/modal sheets.
