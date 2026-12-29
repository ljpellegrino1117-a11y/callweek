---
name: "Callweek"
description: "Apple HIG Operate-mode design system for a private physician on-call calendar and shift-trade ledger."
colors:
  accent-blue: "#0055b8"
  today-crimson: "#c91823"
  danger-crimson: "#b5121d"
  danger-wash: "rgba(255, 59, 48, 0.10)"
  live-green: "#34c759"
  confirmed-green: "#1b7e37"
  confirmed-wash: "rgba(52, 199, 89, 0.14)"
  grouped-canvas: "#f2f2f7"
  elevated-paper: "#ffffff"
  inspector-rail: "#f9f9fb"
  control-tint: "#e5e5ea"
  soft-tint: "#efeff4"
  hairline-separator: "rgba(60, 60, 67, 0.16)"
  ink-primary: "#1c1c1e"
  ink-secondary: "#6e6e73"
  ink-tertiary: "#8e8e93"
  status-pill-ink: "#2e2e31"
  code-panel-caption: "#162940"
  frosted-glass: "rgba(249, 249, 251, 0.82)"
  oled-canvas: "#000000"
  dark-elevated-paper: "#1c1c1e"
  dark-inspector-rail: "#141416"
  dark-control-tint: "#2c2c2e"
  dark-soft-tint: "#242426"
  dark-hairline-separator: "rgba(84, 84, 88, 0.45)"
  dark-ink-primary: "#ffffff"
  dark-ink-secondary: "#98989d"
  dark-ink-tertiary: "#636366"
  dark-accent-blue: "#0060cc"
  dark-link-blue: "#58aaff"
  dark-today-crimson: "#d92630"
  dark-danger-coral: "#ff6961"
  dark-live-green: "#30d158"
  dark-frosted-glass: "rgba(28, 28, 30, 0.80)"
  doctor-blue: "#007aff"
  doctor-teal: "#00a68c"
  doctor-violet: "#af52de"
  doctor-rose: "#ff2d55"
  doctor-orange: "#ff9500"
  doctor-indigo: "#5856d6"
typography:
  display:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 700
    lineHeight: 1.18
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', system-ui, sans-serif"
    fontSize: "1.85rem"
    fontWeight: 680
    lineHeight: 1.18
    letterSpacing: "-0.035em"
  mobile-title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', system-ui, sans-serif"
    fontSize: "1.45rem"
    fontWeight: 700
    lineHeight: 1.18
    letterSpacing: "-0.03em"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 680
    lineHeight: 1.18
    letterSpacing: "-0.028em"
  sheet-title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', system-ui, sans-serif"
    fontSize: "1.05rem"
    fontWeight: 660
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  section-title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', system-ui, sans-serif"
    fontSize: "0.94rem"
    fontWeight: 630
    lineHeight: 1.18
    letterSpacing: "-0.01em"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.42
    letterSpacing: "-0.01em"
  caption:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', system-ui, sans-serif"
    fontSize: "0.85rem"
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: "-0.004em"
  event-capsule:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', system-ui, sans-serif"
    fontSize: "0.82rem"
    fontWeight: 620
    lineHeight: 1
    letterSpacing: "-0.01em"
    fontFeature: '"tnum"'
  tab-label:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', system-ui, sans-serif"
    fontSize: "0.7rem"
    fontWeight: 560
    lineHeight: 1.1
    letterSpacing: "-0.01em"
  code-mono:
    fontFamily: "ui-monospace, monospace"
    fontSize: "1.05rem"
    fontWeight: 660
    lineHeight: 1.3
    letterSpacing: "0.08em"
    fontFeature: '"tnum"'
rounded:
  capsule-mobile: "5px"
  capsule: "6px"
  control-sm: "8px"
  preset: "9px"
  control: "10px"
  input: "11px"
  button: "12px"
  card: "14px"
  switch: "16px"
  window: "20px"
  sheet: "22px"
  pill: "999px"
  circle: "50%"
spacing:
  2xs: "2px"
  xs: "6px"
  sm: "8px"
  md: "12px"
  lg: "14px"
  xl: "16px"
  2xl: "20px"
  3xl: "24px"
  touch-min: "44px"
  button-height: "48px"
  row-height: "52px"
components:
  button-primary:
    backgroundColor: "{colors.accent-blue}"
    textColor: "{colors.elevated-paper}"
    rounded: "{rounded.button}"
    padding: "11px 18px"
    height: "{spacing.button-height}"
  button-secondary:
    backgroundColor: "{colors.control-tint}"
    textColor: "{colors.accent-blue}"
    rounded: "{rounded.button}"
    padding: "11px 18px"
    height: "{spacing.button-height}"
  button-secondary-danger:
    backgroundColor: "{colors.control-tint}"
    textColor: "{colors.danger-crimson}"
    rounded: "{rounded.button}"
    padding: "11px 18px"
    height: "{spacing.button-height}"
  toolbar-cta:
    backgroundColor: "{colors.accent-blue}"
    textColor: "{colors.elevated-paper}"
    rounded: "{rounded.pill}"
    padding: "0 13px"
    height: "36px"
  fab-plus:
    backgroundColor: "{colors.accent-blue}"
    textColor: "{colors.elevated-paper}"
    rounded: "{rounded.circle}"
    size: "34px"
  event-capsule:
    backgroundColor: "#dcebff"
    textColor: "#004999"
    typography: "{typography.event-capsule}"
    rounded: "{rounded.capsule}"
    padding: "0 7px"
    height: "23px"
  today-badge:
    backgroundColor: "{colors.today-crimson}"
    textColor: "{colors.elevated-paper}"
    rounded: "{rounded.circle}"
    size: "30px"
  unread-badge:
    backgroundColor: "{colors.today-crimson}"
    textColor: "{colors.elevated-paper}"
    rounded: "{rounded.pill}"
    padding: "0 5px"
    height: "18px"
  grouped-row:
    backgroundColor: "{colors.elevated-paper}"
    textColor: "{colors.ink-primary}"
    padding: "12px 15px"
    height: "{spacing.row-height}"
  input-field:
    backgroundColor: "{colors.elevated-paper}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.input}"
    padding: "9px 12px"
    height: "{spacing.touch-min}"
  segmented-tab-active:
    backgroundColor: "{colors.elevated-paper}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.control-sm}"
    height: "36px"
  status-pill-neutral:
    backgroundColor: "{colors.soft-tint}"
    textColor: "{colors.status-pill-ink}"
    rounded: "{rounded.pill}"
    padding: "3px 8px"
  status-pill-approved:
    backgroundColor: "{colors.confirmed-wash}"
    textColor: "{colors.confirmed-green}"
    rounded: "{rounded.pill}"
    padding: "3px 8px"
  code-panel:
    backgroundColor: "#ebf2fa"
    textColor: "{colors.code-panel-caption}"
    typography: "{typography.code-mono}"
    rounded: "{rounded.button}"
    padding: "12px 14px"
  notice-error:
    backgroundColor: "{colors.danger-wash}"
    textColor: "{colors.danger-crimson}"
    rounded: "{rounded.button}"
    padding: "12px 14px"
  notice-success:
    backgroundColor: "{colors.confirmed-wash}"
    textColor: "{colors.confirmed-green}"
    rounded: "{rounded.button}"
    padding: "12px 14px"
  sheet-dialog:
    backgroundColor: "{colors.grouped-canvas}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.window}"
    width: "500px"
  tab-bar:
    backgroundColor: "{colors.frosted-glass}"
    textColor: "{colors.ink-secondary}"
    padding: "4px 6px 6px"
  oncall-bar:
    backgroundColor: "{colors.elevated-paper}"
    textColor: "{colors.ink-primary}"
    padding: "10px 16px"
    height: "60px"
---

# Design System: Callweek

## Overview

**Creative North Star: "The Native Call Calendar"**

Callweek is designed as a calm, high-precision native calendar utility for small physician on-call teams. Built for quick glances in bright exam rooms and dark call rooms alike, the interface follows Apple Human Interface Guidelines for iOS and macOS: cool grouped neutral canvases, crisp single-pixel hairlines, translucent frosted navigation bars, inset grouped lists, and full-fill tinted event capsules. Every visual choice serves operational clarity so a doctor can answer "who is on call right now, when is my next handoff, and what needs my approval?" in a single second.

Agreement state is encoded directly into surface geometry rather than decorative chrome. Confirmed shifts occupy solid tinted capsules (or clean chronological Agenda rows); pending swap proposals stay visually provisional inside dashed outlines and dashed proposal badges; unverified starting-roster drafts carry diagonal hatching. By refusing bloated enterprise dashboard grids, marketing hero cards, and one-sided accent-stripe list rows, the interface keeps the agreed clinical schedule unmistakable and trustworthy across both standalone mobile PWA installations and desktop split-window sessions.

**Key Characteristics:**
- **Dual-mode Apple HIG surfaces:** Grouped cool-gray light canvas (`#f2f2f7`) with pure white cards (`#ffffff`) and true OLED black dark canvas (`#000000`) with elevated charcoal surfaces (`#1c1c1e`).
- **WCAG AA clinical legibility:** Deepened interactive blues (`#0055b8` light, `#58aaff` dark links), darkened crimson/green inks, and mixed neutral/tinted badge inks (`color-mix(in srgb, var(--text) 78%, var(--muted))` on `.status` and `color-mix(in srgb, var(--text) 78%, var(--accent))` on `.code-panel small`) ensure >= 4.5:1 text contrast on both light and dark surfaces.
- **Agreement-encoded calendar capsules & Agenda rows:** Full-fill rounded capsules and week-grouped Agenda rows differentiate confirmed coverage, dashed pending proposals, and diagonally hatched drafts without one-sided left border bars.
- **Native mobile and desktop shells:** Mobile (`<= 767px`) opens to a sticky frosted header, pull-to-refresh indicator, compact On Call Now bar, Month/Agenda segmented toggle, swipeable month grid, slide-up bottom sheets, and 4-tab frosted bottom navigation; desktop (`>= 768px`) frames a centered macOS Calendar split window with an inspector rail.
- **Touch, access & ledger precision:** Strict 44px minimum mobile touch targets, 16px input font floor to stop iOS Safari auto-zoom, safe-area inset awareness, tabular numerals with non-breaking AM/PM time formatting, and dedicated sheets for Apple/Google Calendars, Notifications, Organizer Team setup, and `/#reset` password recovery.

## Colors

A cool neutral Apple system palette anchors primary actions in deepened clinical blue, reserves crimson exclusively for Today, unread counts, and destructive alerts, and assigns up to six doctors distinct high-contrast categorical palettes.

### Primary

- **Accent Blue** (`#0055b8`, `--accent` / `--link`): Primary action buttons (`.primary`), desktop `+ New swap` pill (`.toolbar-cta`), mobile circular `+` FAB (`.fab-circle`), interactive text links (`.link`), active mobile tab icon/label, focus rings, and browser `accent-color`. In dark mode, button fill shifts to **Dark Accent Blue** (`#0060cc`) while text links and focus outlines brighten to **Dark Link Blue** (`#58aaff`).

### Semantic & Status

- **Today Crimson** (`#c91823`, `--red`; dark `#d92630`): Circular fill for the current date (`aria-current="date"`) and pill fill for unread trade/Google-change badges (`.badge`).
- **Danger Crimson** (`#b5121d`, `--danger`; dark `#ff6961`): Destructive button labels (`.secondary.danger`, `.link.danger`), error alert copy (`.notice`), urgent trade prefix, urgent Agenda proposal badge (`.agenda-proposal-badge.urgent`), and delayed Google sync warnings.
- **Danger Wash** (`rgba(255, 59, 48, 0.10)`, `--warn`; dark `rgba(255, 69, 58, 0.18)`): Tinted fill behind inline error alerts (`.notice`) and urgent Agenda proposal badges.
- **Live Green** (`#34c759`, `--green`; dark `#30d158`): Live on-call indicator dot (`.live-dot`), checked iOS switch track (`.toggle input:checked`), and desktop all-clear checkmark (`.all-clear svg`).
- **Confirmed Green** (`#1b7e37`, `--good`; dark `#30d158`): Success banner copy (`.success`), approved/connected/active status pill ink (`.status.approved`), mobile On Call tag ink (`.oncall-tag`), and zero-balance confirmation text (`.plan > strong:only-child`).
- **Confirmed Wash** (`rgba(52, 199, 89, 0.14)`, `--positive`; dark `rgba(48, 209, 88, 0.18)`): Soft green fill behind success banners, approved status pills, and the On Call pill.

### Neutral & Surfaces

- **Grouped Canvas** (`#f2f2f7`, `--page`; dark `#000000`): Root page backdrop, mobile shell background, dialog sheet canvas, and PWA `theme-color` / `background_color`.
- **Elevated Paper** (`#ffffff`, `--paper`; dark `#1c1c1e`): Desktop split window, month calendar canvas, inset grouped lists (`.list`, `.intervals`), On Call Now bar, sign-in card, form fields, shift cards, one-time code value box (`.code-value`), and active segmented tab.
- **Inspector Rail** (`#f9f9fb`, `--rail`; dark `#141416`): Desktop right inspector rail (`.rail`), Saturday/Sunday column backdrop inside `.week`, and desktop `.row:hover` highlight.
- **Control Tint** (`#e5e5ea`, `--tint`; dark `#2c2c2e`): Secondary button fill (`.secondary`), segmented control container (`.tabs`), unchecked switch track, and sheet close button circle.
- **Soft Tint** (`#efeff4`, `--tint-soft`; dark `#242426`): Month stepper container (`.steppers`), doctor filter chips (`.legend button`), neutral status pills (`.status`), Agenda duration pills (`.agenda-duration`), inline confirmation cards (`.inline-confirm`), copy pills (`.copy-pill`), shift preset chips (`.presets button`), and `.icon:hover` background.
- **Hairline Separator** (`rgba(60, 60, 67, 0.16)`, `--line`; dark `rgba(84, 84, 88, 0.45)`): All 1px borders, week top dividers, inset grouped row dividers, feed/team-member row dividers, and frosted navigation bar edges.
- **Ink Primary** (`#1c1c1e`, `--text`; dark `#ffffff`): Headings, doctor names, active dates, form values, code values, and primary list labels.
- **Ink Secondary** (`#6e6e73`, `--muted`; dark `#98989d`): Body paragraphs, captions (`.hint`, `small`), weekday labels, Agenda week headers, weekend day numbers, chevrons, inactive tab bar items, and desktop footer links.
- **Ink Tertiary** (`#8e8e93`, `--faint`; dark `#636366`): Out-of-month or pre-schedule disabled day numbers and the mobile sheet drag grabber (`0.45` opacity).
- **Status Pill Ink** (`#2e2e31`, CSS `color-mix(in srgb, var(--text) 78%, var(--muted))` in light mode; `--muted` `#98989d` in dark mode): Deepened neutral badge ink for `.status` pills (e.g., `Not invited`, `Alerts off`, `Withdrawn`) on `--tint-soft`, preserving high light-mode legibility.
- **Code Panel Caption Ink** (`#162940`, CSS `color-mix(in srgb, var(--text) 78%, var(--accent))`): Deepened expiry caption ink for `.code-panel small` on the 8% accent wash inside Organizer Team setup code panels.
- **Frosted Glass** (`rgba(249, 249, 251, 0.82)`, `--glass`; dark `rgba(28, 28, 30, 0.80)`): Sticky mobile top bar (`.mobile-bar`), fixed mobile 4-tab bar (`.tab-bar`), and sticky sheet header (`.sheet-head`), paired with `backdrop-filter: saturate(180%) blur(20px)`.

### Provider Categorical Palette

Up to six rotating physicians receive a CSS class (`.blue`, `.teal`, `.violet`, `.rose`, `.orange`, `.indigo`) supplying three scoped custom properties: `--marker` (dots and dashed proposal borders), `--wash` (full-fill event capsules and avatar circles), and `--ink` (capsule and avatar text, tuned for contrast on `--wash`).

| Class | Light `--marker` | Light `--wash` | Light `--ink` | Dark `--marker` | Dark `--wash` | Dark `--ink` |
| --- | --- | --- | --- | --- | --- | --- |
| `.blue` | `#007aff` | `#dcebff` | `#004999` | `#0a84ff` | `rgba(10, 132, 255, 0.24)` | `#8cc5ff` |
| `.teal` | `#00a68c` | `#d6f4ec` | `#005848` | `#30d5c8` | `rgba(48, 213, 200, 0.22)` | `#8ceee5` |
| `.violet` | `#af52de` | `#efe0fa` | `#64218c` | `#bf5af2` | `rgba(191, 90, 242, 0.24)` | `#e2b8ff` |
| `.rose` | `#ff2d55` | `#ffe0e7` | `#a30e2f` | `#ff375f` | `rgba(255, 55, 95, 0.24)` | `#ffa8ba` |
| `.orange` | `#ff9500` | `#ffecd1` | `#8c4a00` | `#ff9f0a` | `rgba(255, 159, 10, 0.24)` | `#ffd18a` |
| `.indigo` | `#5856d6` | `#e4e4fa` | `#302e99` | `#7d7aff` | `rgba(125, 122, 255, 0.25)` | `#c4c2ff` |

The brand icon (`public/callweek.svg`) uses pure Apple system red (`#FF3B30`) on white (`#FFFFFF`) with a 10% `#1C1C1E` outer stroke for Home Screen recognition; in-app UI text and badges use the deeper WCAG-verified crimson tokens (`#c91823` and `#b5121d`).

### Named Rules

**The Earned Crimson Rule.** Crimson (`#c91823` / `#b5121d`) is strictly reserved for Today's date circle, unread action badges, urgent flags, and error or destructive states. Never spend red on routine navigation, marketing banners, or neutral highlights; if something is red in Callweek, it means either "right now" or "act carefully."

**The Full-Fill Capsule Rule.** Doctor coverage on the month grid is always rendered as a full-fill rounded capsule (`--wash` background, `--ink` text, 6px solid `--marker` dot) rather than a white card with a thick left accent border. Pending proposals switch to a `42%` wash mix with a `1.25px dashed var(--marker)` perimeter so unapproved ideas never visually masquerade as confirmed call.

**The Dual-Mode Contrast Rule.** Every interactive foreground, badge ink, and tinted-surface caption must maintain >= 4.5:1 WCAG AA contrast in both light and dark modes. That is why Callweek separates `--accent` (`#0055b8` light / `#0060cc` dark) from `--link` (`#0055b8` light / `#58aaff` dark), uses deepened `--good` (`#1b7e37`) and `--danger` (`#b5121d`) inks in light mode, and deepens neutral `.status` pills (`color-mix(in srgb, var(--text) 78%, var(--muted))`) and `.code-panel small` captions (`color-mix(in srgb, var(--text) 78%, var(--accent))`) over tinted surfaces.

## Typography

**System UI Stack:** `-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', system-ui, sans-serif` (base `15px` / `1.42`, `-webkit-font-smoothing: antialiased`, `-webkit-text-size-adjust: 100%`), paired with `ui-monospace, monospace` exclusively for 16-character one-time setup and reset codes (`.code-value`). Relying on the platform's native San Francisco / system typeface eliminates webfont flash, matches iOS and macOS Calendar proportions, and keeps letterforms crisp at small capsule sizes. Headings apply `text-wrap: balance` and tight optical tracking (`-0.028em` to `-0.035em`), while body copy uses `-0.01em` tracking and `1.46` paragraph line-height (`max-width: 68ch` in expanded help answers).

### Hierarchy

- **Display** (`700`, `2rem` / `30px`, line-height `1.18`, tracking `-0.035em`): Desktop month heading (`.month-bar h1 button`); the year suffix steps down to weight `350` for classic macOS Calendar contrast.
- **Headline** (`680`, `1.85rem`, line-height `1.18`, tracking `-0.035em`): Sign-in, onboarding (`/#join`), and password-reset (`/#reset`) card title (`.entry h1`).
- **Mobile Title** (`700`, `1.45rem`, line-height `1.18`, tracking `-0.03em`; `1.32rem` at `<= 390px`): Sticky mobile navigation bar heading (`.mobile-bar h1`), with weight `380` on the year suffix.
- **Title** (`680`, `1.25rem`, line-height `1.18`, tracking `-0.028em`): In-sheet view headings (`h3`, `.day-heading h3` at `1.15rem`).
- **Sheet & Rail Title** (`660`, `1.05rem`, line-height `1.25`, tracking `-0.02em`): Centered modal/bottom sheet titles (`.sheet-head h2`) and desktop inspector rail headings (`.rail h2`).
- **Section Title** (`630`, `0.94rem`, line-height `1.18`, tracking `-0.01em`): Grouped subsection headers inside sheets and stacked tab views (`h4`, with `22px` top rhythm).
- **Body** (`400`, `15px`, line-height `1.42` / `1.46` on `<p>`, tracking `-0.01em`): Default copy, list rows, notes, and buttons (`600` weight on `.primary`/`.secondary`, `620` on `strong`). Form inputs enforce `font-size: max(16px, 1rem)` so iOS Safari never auto-zooms on focus.
- **Caption & Hint** (`400`, `0.85rem`, line-height `1.45`, tracking `-0.004em`): Timestamps, explanatory hints (`small`, `.hint`), Agenda week titles (`.agenda-week-title`, `620`), legend labels (`0.84rem`), and footer links.
- **Event Capsule** (`620`, `0.82rem` desktop / `0.74rem` mobile / `0.71rem` `<= 390px`, line-height `1`, `font-variant-numeric: tabular-nums`): Month-grid coverage strips (`.strip-label`).
- **Tab Label & Micro-Metadata** (`560`, `0.7rem`, line-height `1.1`; `640` when active): Mobile bottom tab labels (`.tab-bar button`), paired with `0.8rem` / `0.75rem` weekday headers (`.weekdays`) and `0.72rem` / `0.66rem` unread numeric badges (`.badge`).
- **Code Mono** (`660`, `1.05rem`, `ui-monospace, monospace`, tracking `0.08em`, `font-variant-numeric: tabular-nums`, `user-select: all`): Grouped 16-character hexadecimal setup and password-reset codes (`.code-value`, e.g., `XXXX XXXX XXXX XXXX`).

### Named Rules

**The Tabular Ledger Rule.** Every numeric date, handoff timestamp, elapsed duration, hour balance, code value, and unread count (`.day`, `.strip-label`, `.agenda-week-title`, `.agenda-range`, `.agenda-duration`, `.owes`, `.upcoming small`, `.feature-leg small`, `.oncall-copy small`, `.request-row small`, `.interval`, `.timeline li small`, `.duration`, `.code-value`, `.badge`) sets `font-variant-numeric: tabular-nums`. Agenda handoff ranges additionally bind `AM`/`PM` with a non-breaking space (`\u00a0AM` / `\u00a0PM`) so time meridians never orphan onto a wrapped line.

## Layout

Callweek adapts between two native shells at the `768px` breakpoint, using a shared CSS grid/Agenda calendar and shared `<dialog>` sheet architecture.

- **Desktop Split Window (`>= 981px`):** Centered container `.shell` (`width: min(1200px, 94%)`, padding `28px 0 18px`) framing a single rounded `.window` (`20px` radius). Below the `14px 24px` `.window-header`, `.columns` splits into a fluid calendar (`minmax(0, 1fr)`) and a fixed `332px` right inspector `.rail` (`padding: 24px 22px`). `.month-bar-controls` aligns the `Month | Agenda` segmented toggle (`min-width: 156px`) beside `.steppers`.
- **Tablet Stacked Window (`768px–980px`):** `.shell` narrows to `min(96%, 820px)` with `18px` top padding. `.columns` collapses to a single column (`100%`), and `.rail` moves beneath the calendar with a top hairline divider in a balanced 2-column grid (`1fr 1fr`, `24px` gap).
- **Mobile iOS 4-Tab Shell (`<= 767px`):** Full-bleed `.mobile-shell` (`min-height: 100dvh`, flex column) with a sticky frosted `.mobile-bar` (`padding: calc(10px + env(safe-area-inset-top)) 16px 10px`), a scrollable `.mobile-main` (`padding-bottom: calc(74px + env(safe-area-inset-bottom))`) starting with a collapsible `.pull-indicator` (triggered at `dy >= 64px` with `dy > |dx| * 1.5`), `.oncall-bar`, full-width `.calendar-mode-bar` (`Month | Agenda`), and a fixed 4-column frosted `.tab-bar` (`Calendar`, `Trades`, `Hours`, `Account`, `padding: 4px 6px calc(6px + env(safe-area-inset-bottom))`). Secondary tab views center inside `.tab-body` (`max-width: 600px`, `padding: 16px 16px 24px`).
- **Compact Phones (`<= 390px` and `<= 375px`):** At `<= 390px`, horizontal bar padding tightens to `12px` and week row minimum height trims from `68px` to `62px`. At `<= 375px`, `.sheet-body` trims horizontal padding to `12px`, `.fields` and `.inline-confirm-actions` stack to `1fr`, and `.date-field` stacks label above input so datetime pickers never clip.
- **Month Grid Mechanics:** `.weekdays` and `.week` share `grid-template-columns: repeat(7, minmax(0, 1fr))` starting Monday. Saturday and Sunday columns receive a subtle continuous `--rail` background band via `linear-gradient(to right, transparent calc(500% / 7), var(--rail) calc(500% / 7))`. Row heights are driven by `--day-height` (`40px` desktop, `34px` mobile) and `--lane-height` (`27px` desktop, `23px` mobile), with minimum week heights of `92px` desktop, `82px` tablet, `68px` mobile, and `62px` compact mobile. On touch devices, `.grid` enables `touch-action: pan-y` and horizontal swipe month navigation.
- **Responsive Capsule Container Queries:** Each `.strip` declares `container-type: inline-size` so multi-day and single-day capsules degrade cleanly without overflowing:
  - `@container (max-width: 96px)`: hides `.draft-label` text and `.strip-time` suffix; reveals the compact draft pencil icon.
  - `@container (max-width: 68px)`: trims horizontal padding to `4px`, hides `.strip-dot` and icons, and centers the doctor's name.
  - `@container (max-width: 2.5rem)`: swaps full first name (`.strip-name`) for initials (`.strip-short`).
- **Spacing Rhythm & Touch Targets:** Vertical stacks inside sheets and tabs step by `14px` (`> * + *`), tightening to `6px` between headings and immediate explanatory paragraphs and opening to `22px` before new `h4` subsections. Interactive mobile controls maintain a `44px` minimum hit target (`48px` for primary/secondary buttons, tab buttons, accordion summaries, and toggle rows; `52px` for inset grouped `.row` and `.feed-row` items).

## Elevation & Depth

Callweek relies primarily on tonal contrast (`--page` vs. `--paper` vs. `--rail`) and `1px solid var(--line)` hairlines rather than drop shadows on inner cards. Elevation shadows are reserved for outer app windows, floating modal sheets, and tactile physical controls (segmented thumb, toggle knob, app icon). Navigation bars and sticky sheet headers float over scrolled content using frosted glass translucency (`var(--glass)` with `-webkit-backdrop-filter: saturate(180%) blur(20px)` and `backdrop-filter: saturate(180%) blur(20px)`).

**Shadow Vocabulary:**
- **Window & Entry Card (`--shadow` light):** `0 12px 36px rgba(0, 0, 0, 0.06), 0 1px 2px rgba(0, 0, 0, 0.04)` — lifts the desktop `.window` and centered `.entry section` off `#f2f2f7`.
- **Window & Entry Card (`--shadow` dark):** `0 18px 48px rgba(0, 0, 0, 0.45)` — grounds floating surfaces against true black (`#000000`) in dark mode.
- **Modal & Bottom Sheet (`dialog`):** `0 24px 72px rgba(0, 0, 0, 0.24)` paired with `dialog::backdrop { background: rgba(0, 0, 0, 0.38); }` — establishes clear modal hierarchy above the calendar shell.
- **App Icon (`.app-icon`):** `0 1px 3px rgba(0, 0, 0, 0.08)` — gives the 38px/64px squircle icon subtle edge lift.
- **Active Segmented Control (`.tabs button[aria-pressed=true]`):** `0 1px 3px rgba(0, 0, 0, 0.12)` — elevates the active filter or Month/Agenda segment inside its tinted track.
- **Switch Knob (`.toggle input::before`):** `0 1px 3px rgba(0, 0, 0, 0.22)` — provides tactile depth on the sliding iOS switch thumb.

**Motion Grammar:** Interactive links and buttons transition color, background, opacity, and border smoothly (`160ms ease`, opacity `150ms ease`). Switches animate track fill and thumb translation (`180ms ease`). Desktop dialogs enter with `sheet-in` (`180ms cubic-bezier(0.16, 1, 0.3, 1)`, translating `14px` upward from `0.4` opacity); mobile bottom sheets rise with `sheet-up` (`200ms cubic-bezier(0.16, 1, 0.3, 1)`, translating `32px` upward from `0.7` opacity). Mobile pull-to-refresh animates height (`180ms ease`), opacity (`160ms ease`), and the refresh icon with `cw-spin` (`700ms linear infinite`). `@media (prefers-reduced-motion: reduce)` globally disables all animations and transitions (`animation: none !important; transition: none !important;`).

### Named Rules

**The Flat-Inside-Frosted Rule.** Cards, grouped lists, shift forms, code panels, and rail panels inside the application never cast drop shadows — they separate from the grouped canvas through surface tone (`--paper` on `--page`) and a `1px solid var(--line)` border. Depth is expressed only at window, modal, and frosted-bar boundaries.

## Shapes

Callweek uses a tight concentric corner-radius ladder aligned with Apple's continuous-curve geometry:

- **Outer Shells:** `22px` on `.entry section` and top corners of mobile bottom sheets (`22px 22px 0 0`); `20px` on desktop `.window` and desktop `dialog`; `22%` squircle radius on `.app-icon`.
- **Grouped Containers:** `14px` (`--radius`) uniformly across `.list`, `.intervals`, `.now`, `.upcoming`, `.featured`, `.profile-row`, `.note`, `.plan`, `.waiting`, `.shift-form`, `.toggle`, `.share-box.prominent`, and `.install-steps`.
- **Interactive Controls & Inline Panels:** `12px` on `.primary`, `.secondary`, `.notice`, `.success`, `.inline-confirm`, and `.code-panel`; `11px` on inputs, selects, and textareas; `10px` on `.steppers`, `.tabs`, `.today-pill`, `.step-icon`, `.tab-bar button`, `.code-value`, and header nav links; `9px` on `.presets button`; `8px` on `.day`, `.steppers button`, and `.tabs button`.
- **Event Capsules:** `6px` on desktop `.strip`, tightening to `5px` on mobile (`<= 767px`), keeping stacked shift lanes legible without resembling pill buttons.
- **Pills & Circles:** `999px` on `.badge`, `.toolbar-cta`, `.legend button`, `.copy-pill`, `.status`, `.agenda-duration`, `.agenda-proposal-badge`, `.oncall-tag`, and `.sheet-grab span`; `50%` on `.icon`, `.avatar`, `.dot`, `.strip-dot`, `.live-dot`, `.day span`, `.fab-circle`, and switch thumbs.
- **Semantic Perimeter Treatments:** Solid `1px solid var(--line)` borders denote confirmed containers; `1.25px dashed var(--marker)` (or `--link` / `--danger` on `.agenda-proposal-badge`) outlines mark pending swap proposals; `1px dotted` perimeters with `repeating-linear-gradient(130deg, ...)` hatching denote unverified starting-roster drafts.

## Components

### Buttons & Action Controls

Crisp, touch-friendly controls with restrained hover darkening and tactile press fade (`opacity: 0.62` on `:active`).

- **Primary Button (`.primary`):** Solid `var(--accent)` background, `#ffffff` ink, `600` weight, `12px` radius, `min-height: 48px`, `padding: 11px 18px`, `8px` icon gap; `.wide` spans `100%`. Hover (`@media (hover: hover)`): `filter: brightness(0.94)`. Focus: `2.5px solid var(--link)` with `2px` offset. Disabled: `opacity: 0.42`.
- **Secondary & Destructive Secondary (`.secondary`, `.secondary.danger`):** `var(--tint)` background, `var(--link)` ink (or `var(--danger)` for `.danger`), `12px` radius, `min-height: 48px`, `padding: 11px 18px`. Hover: `filter: brightness(0.96)`.
- **Desktop Toolbar CTA (`.toolbar-cta`):** Full pill (`999px`), `var(--accent)` fill, `#ffffff` ink, `min-height: 36px`, `padding: 0 13px`, `0.9rem` `600` weight. Hover: `filter: brightness(0.93)`.
- **Mobile Circular `+` FAB (`.fab-plus` / `.fab-circle`):** Invisible `44px x 44px` hit target wrapping a `34px x 34px` circular `var(--accent)` button with a `19px` white plus icon.
- **Text Links & Icon Buttons (`.link`, `.icon`):** `var(--link)` ink, `500` weight, `min-height: 44px` (`.icon` is `44px x 44px` circular). Hover: `opacity: 0.72` on `.link`, `var(--tint-soft)` fill on `.icon`.

### Calendar Event Capsules & Chronological Agenda View (Signature Components)

Full-fill tinted horizontal spans (`.strip`) for Month mode paired with week-grouped inset rows (`.agenda`) for linear scanning.

- **Confirmed Coverage (`.strip.<color>.coverage`):** `var(--wash)` fill, `var(--ink)` label, `6px` radius (`5px` mobile), `height: calc(var(--lane-height) - 4px)` (`23px` desktop, `19px` mobile), `3px` horizontal margin (`2px` mobile), `padding-inline: 7px` (`5px` mobile), leading `6px` (`5px` mobile) `--marker` dot, first name + optional handoff time suffix.
- **Proposed Swap (`.strip.<color>.proposed`):** `color-mix(in srgb, var(--wash) 42%, var(--paper))` translucent fill with `1.25px dashed var(--marker)` border and a `12px` swap-arrows icon replacing the solid dot.
- **Starting Draft (`.strip.<color>.draft`):** `130deg` diagonal hatched background (`4px` paper / `3px` 14% marker tint) with `1px dotted` border and `Draft · ` prefix (collapsing to a `11px` pencil icon at `<= 96px`).
- **Chronological Agenda View (`.agenda`):** Toggled via `.tabs.view-toggle` (`Month` / `Agenda`). Groups confirmed runs and pending proposals under `.agenda-week-title` week headers inside `.list` containers. Each `.agenda-row` pairs doctor name (or `<Route />`), non-breaking `.agenda-range` handoff span, pill `.agenda-duration` (`--tint-soft` / `--text`), and trailing chevron. Pending items highlight subtly (`color-mix(in srgb, var(--accent) 5%, var(--paper))`) with a dashed `.agenda-proposal-badge` (`--link` border/ink, switching to `--danger` on `--warn` when `.urgent`).
- **Doctor Filter Chips (`.legend button`):** `999px` pill, `var(--tint-soft)` fill, `min-height: 36px` desktop / `44px` mobile, `padding: 0 10px` (`11px` mobile). Inactive (`aria-pressed="false"`): `opacity: 0.52`, `line-through`, hollow `1.5px solid var(--marker)` dot. Filters both Month and Agenda views seamlessly.

### Navigation, Bars & Pull-to-Refresh

Native iOS and macOS chrome that stays lightweight and unobstructed.

- **Desktop Window Header (`.window-header`):** `var(--paper)` bar with `1px` bottom `--line`, `padding: 14px 24px`, brand squircle (`38px`) + practice title on the left, `+ New swap` pill + `Trades` (with unread `.badge`) + `Hours` + `36px` circular doctor avatar button on the right.
- **Month Stepper Group (`.steppers`):** Grouped `var(--tint-soft)` pill track (`10px` radius, `2px` padding) containing `36px` Previous/Next chevron buttons and a `var(--link)` `Today` center button; hovered buttons lift to `var(--paper)`.
- **Mobile Sticky Top Bar (`.mobile-bar`):** Sticky `var(--glass)` frosted bar with safe-area top padding, tappable month/year picker trigger (`.month-trigger`, `min-height: 44px`), `Today` pill (`min-height: 44px`), and circular `+` FAB.
- **Mobile Pull-to-Refresh Indicator (`.pull-indicator`):** Collapsible status row at the top of `.mobile-main` expanding up to `72px` while dragging down (`Pull to refresh` -> `Release to refresh` -> `Refreshing…` at `44px` with spinning `15px` refresh icon).
- **Mobile 4-Tab Bottom Bar (`.tab-bar`):** Fixed 4-column `var(--glass)` frosted bar with top `--line` and safe-area bottom padding. Each tab button is `min-height: 48px`, `22px` icon stacked over `0.7rem` label (`var(--muted)` inactive, `var(--link)` `640` weight when `aria-current="page"`). The `Trades` icon anchors an absolute unread `.badge` (`17px` tall, `0.66rem`) at `top: -5px; right: -11px`.

### On Call Now Bar & Inspector Rail

Immediate situational awareness of live coverage and pending approvals.

- **Mobile On Call Now Bar (`.oncall-bar`):** Full-width tappable `var(--paper)` strip (`min-height: 60px`, `padding: 10px 16px`, bottom `--line`) displaying the on-call doctor's `36px` tinted `.avatar`, `8px` `--green` `.live-dot`, bold full name, `.oncall-tag` pill (`--positive` / `--good`), next handoff subtitle in tabular numerals, and a trailing muted chevron.
- **Desktop Inspector Rail (`.rail`):** `332px` `--rail` sidebar containing the clickable `.now` card (`40px` avatar, `1.15rem` bold name, `14px` radius, `--paper` fill, `1px` `--line`), `.upcoming` stacked handoff buttons, and the `Trades` section with either a `.featured` pending trade card (tinted `.feature-action` footer using `8%` accent mix) or an `.all-clear` green checkmark status.

### Inset Grouped Lists, Live Calendar Feeds & Organizer Team Setup

iOS Settings-style containers that keep dense clinical schedules, calendar subscriptions, notifications, and access codes scannable.

- **Inset Grouped List (`.list`, `.intervals`):** `var(--paper)` background, `1px solid var(--line)`, `14px` radius, `overflow: hidden`, separating sibling `.row`, `.interval`, `.feed-row`, `.team-sync-row`, `.team-member-row`, and `.help-item` blocks with `1px solid var(--line)` top borders.
- **List Row (`.row`):** `min-height: 52px`, `padding: 12px 15px`, `10px` gap, leading `19px` `--link` icons, trailing muted chevrons, and `--rail` hover tint on pointer devices.
- **Live Apple Calendar Feed Row (`.feed-row` / `.feed-link`):** Split `min-height: 52px` grouped row pairing a `44px`-tall `webcal://` anchor (`My shifts`, `All Team (Combined)`, or collapsible `.teammate-feeds`) with a trailing `.copy-pill` copying the `https://` feed URL. Destructive **Reset feed links** confirmation uses `.inline-confirm` (`--tint-soft`, `12px` radius, `1fr 1fr` action buttons stacking at `<= 375px`).
- **Notifications Sheet:** Displays a `.plan` device status card (`This device`, `Alerts on` / `Alerts off` `.status` pill, subscribed device count), primary `Turn on notifications` (or `Send test alert` + destructive `Turn off on this device`), iPhone Home Screen prerequisite card when opened outside standalone mode, and an inset grouped `.list` detailing the three alert triggers.
- **Organizer Team Setup & One-Time Code Panel (`.team-member-row`, `.code-panel`, `.code-value`):** Per-doctor card displaying avatar, username, active/invited `.status` pill, Google sharing/address copy pill, push-device count, and actions to issue a **7-day setup code** (`/#join`) or confirmed **24-hour password reset code** (`/#reset`). Issued codes render inside `.code-panel` (`8%` accent mix, `12px` radius, `.code-panel small` expiry in `color-mix(in srgb, var(--text) 78%, var(--accent))`) with a centered monospace `.code-value` block (`user-select: all`) and a full-width primary **Share / Copy** button.
- **Interval Card (`.interval`):** `padding: 13px 15px` block presenting doctor-to-doctor `<Route />` with right-aligned tabular duration, exact start/end timestamps, and optional `Show on calendar` link (`min-height: 38px` desktop / `44px` mobile).

### Native Modal & Bottom Sheets

Accessible HTML `<dialog>` overlays (`.sheet-frame`) adapting between macOS modal dialogs and iOS bottom sheets.

- **Desktop Modal Sheet (`>= 768px`):** Centered `min(500px, 94vw)`, `max-height: min(88dvh, 860px)`, `20px` radius, `--page` canvas, sticky frosted `.sheet-head` (`44px 1fr 44px` grid with centered `1.05rem` title and `32px` tinted close circle inside a `44px` hit target).
- **Mobile Bottom Sheet (`<= 767px`):** Docked to viewport bottom (`margin: auto 0 0`, `width: 100%`, `max-height: 92dvh`, `border-radius: 22px 22px 0 0`), revealing a `36px x 5px` rounded `.sheet-grab` handle above the header and safe-area bottom padding in `.sheet-body`.

### Form Controls, Auth Flows & Composer Primitives

iOS-native inputs built for fast, error-free shift swaps and frictionless account setup/recovery on phones.

- **Text, Search, Select & Textarea Inputs:** `min-height: 44px`, `padding: 9px 12px`, `font-size: max(16px, 1rem)`, `11px` radius, `1px solid var(--line)`, `var(--paper)` fill, `2.5px solid var(--link)` focus ring. Supports sign-in, `/#join` account activation, and `/#reset` 24-hour password reset flows inside `.entry section`.
- **Segmented Control (`.tabs`):** `var(--tint)` track (`10px` radius, `2px` padding) with equal-width buttons (`min-height: 36px` desktop / `44px` mobile, `8px` radius); active button (`aria-pressed="true"`) uses `var(--paper)` with subtle `0 1px 3px rgba(0, 0, 0, 0.12)` shadow. Used for both `Month | Agenda` and `All | Pending | Approved` trade filters.
- **Shift Preset Chips (`.presets button`):** Equal-row shortcut buttons (`Call day`, `Fri 7 PM – Mon` at `flex: 1.4`, `Full week`) with `var(--tint-soft)` fill, `var(--link)` text, `9px` radius, `min-height: 38px` desktop / `44px` mobile.
- **iOS Switch Toggle (`.toggle`):** `min-height: 48px` `--paper` row (`14px` radius, `1px` `--line`) pairing label text with a `50px x 30px` pill switch (`16px` radius, `--tint` unchecked / `--green` checked) and `26px` white sliding thumb (`translateX(20px)`).
- **Shift Form Card (`.shift-form`):** Fieldset card (`14px` radius, `padding: 14px 15px 15px`) containing shift index + live tabular duration, two-column doctor pickers (`.fields`), labeled `datetime-local` inputs (`.date-field`), and quick duration presets.

### Status, Feedback & Share Primitives

Calm, plain-language status feedback without alarming chrome.

- **Status Pills (`.status`):** `999px` pill, `0.76rem` `600` weight, `padding: 3px 8px`; default neutral uses `--tint-soft` fill with deepened light-mode ink `color-mix(in srgb, var(--text) 78%, var(--muted))` (and `--muted` in dark mode), `.approved` (`--positive` / `--good`), `.pending` (`color-mix(in srgb, var(--accent) 12%, var(--paper))` / `--link`).
- **Inline Notices (`.notice`, `.success`):** `12px` radius, `padding: 12px 14px`, `8px` icon gap, `0.92rem` copy; `.notice` pairs `--warn` fill with `--danger` ink, `.success` pairs `--positive` fill with `--good` ink.
- **One-Tap Prominent Share Box (`.share-box.prominent`):** `14px` radius card using `8%` accent tint and `26%` accent border mix around a full-width primary Share/Copy button immediately after submitting a trade in `Trade details`.
- **Activity Timeline (`.timeline`):** Append-only vertical audit list with a `1px solid var(--line)` spine and `7px` circular `--muted` node markers for every approval, credit, and reversal timestamp.

## Do's and Don'ts

### Do:
- **Do** use full-fill tinted rounded capsules (`6px` desktop / `5px` mobile radius, `--wash` fill, `--ink` text, leading `--marker` dot) for confirmed shifts, and reserve `1.25px dashed` perimeters for pending proposals (including `.agenda-proposal-badge`) and `130deg` hatched fills for unverified drafts.
- **Do** preserve `44px` minimum touch targets on every mobile interactive control and `font-size: max(16px, 1rem)` on every `<input>`, `<select>`, and `<textarea>` so iOS Safari never auto-zooms.
- **Do** apply `font-variant-numeric: tabular-nums` on every calendar day, handoff timestamp, Agenda range, shift duration, hour balance, one-time code value, and unread badge, and keep Agenda `AM`/`PM` suffixes non-breaking (`\u00a0`).
- **Do** deepen neutral and tinted-surface badge/caption inks in light mode (`color-mix(in srgb, var(--text) 78%, var(--muted))` on `.status`, `color-mix(in srgb, var(--text) 78%, var(--accent))` on `.code-panel small`) so every pill and caption clears WCAG AA >= 4.5:1.
- **Do** pair frosted navigation and sheet bars (`--glass`) with `backdrop-filter: saturate(180%) blur(20px)`, a `1px solid var(--line)` divider, and `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)` padding for iOS standalone PWA mode.
- **Do** respect both `@media (prefers-color-scheme: dark)` (true `#000000` OLED canvas with `#1c1c1e` surfaces and `#58aaff` links) and `@media (prefers-reduced-motion: reduce)` across every new component.
- **Do** keep in-app copy in plain, calm 7th-grade English and keep all repository examples, demos, and documentation strictly fictional.

### Don't:
- **Don't** add one-sided thick left-border accent stripes (`border-left: 3px solid ...`) to calendar strips, Agenda rows, inset grouped list rows, or cards.
- **Don't** use crimson (`#c91823` / `#b5121d`) for primary buttons, neutral navigation, or decorative highlights; reserve it strictly for Today's date, unread badges, urgent indicators, and destructive/error states.
- **Don't** use raw `#007aff`, `#34c759`, or low-contrast `--muted` on tinted light-mode pill/panel backgrounds where contrast drops below WCAG AA 4.5:1; use `--link` (`#0055b8`), `--good` (`#1b7e37`), or the deepened mixed inks instead.
- **Don't** add drop shadows to inner grouped cards, list rows, code panels, or form fieldsets; rely on `--paper` over `--page` tonal contrast and `1px solid var(--line)` hairlines.
- **Don't** introduce third-party web fonts, marketing hero sections, or enterprise dashboard KPI grids into the Operate-mode calendar shell.
- **Don't** break mutual-consent visual boundaries by styling pending proposals or unreviewed Google edits identically to confirmed coverage.
