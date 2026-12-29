# Private Google & Apple calendars

Callweek supports two live ways to see the agreed schedule in your calendar app:

1. **Apple Calendar live subscriptions (`webcal://`)** — built in with zero cloud setup; read-only live iCalendar feeds that update automatically as trades are approved.
2. **Google Calendar sync** — publishes approved assignments to one shared private Google calendar per doctor (and with a dedicated service account, detects edits made in Google for in-app review).

The app always shows the agreed schedule even if Google, Apple Calendar, or a phone has fallen behind.

## Apple Calendar live feeds (`webcal://`)

Every signed-in doctor on a released private installation gets a personal secret feed token under **Account → Google & Apple Calendars** (`GET /api/feed-token`). Live feeds stay locked until starting roster review is confirmed (`store.released()`).

- **Feed URL format:** `webcal://<host>/api/feed/<token>/<target>.ics` (also accessible over `https://` for calendar apps that subscribe by URL).
- **Available targets (`:target`):**
  - `<doctor-id>` — that individual doctor’s approved shifts (for example, **My shifts** or an individual teammate under **Individual teammate feeds**).
  - `all` — **All Team (Combined)**, containing every doctor’s approved shifts in one subscription.
- **Response & rate limiting:** Served as `text/calendar; charset=utf-8` using the same projected schedule window as Google publishing, rate-limited to 60 requests per minute per client, and never cached by the PWA service worker.
- **Revoking and rotating links:** Tap **Reset feed links** (`POST /api/feed-token/reset`) to generate a new secret token immediately. Every previous feed URL for that doctor starts returning HTTP `404` right away, and the updated links in the sheet begin returning `200`. Re-subscribe in Apple Calendar using the new links.
- **Read-only by design:** Apple Calendar subscriptions display approved shifts automatically; propose or approve changes inside Callweek.

## Google Calendar setup

Choose one Google connection per installation. Run a single publisher. Keep all private settings outside the project.

### Dedicated service account

1. Have one doctor create a separate private secondary Google calendar for each doctor. Name each one **Callweek · Firstname**, using the first word of that person's display name. These names must be distinct. Use the team's time zone. Keep public, group and organization access off. Copy each calendar ID ending in `@group.calendar.google.com` from **Integrate calendar**.
2. Enable the Calendar API in a dedicated Google Cloud project. Create a service account with no project roles or domain-wide delegation. Give it **Make changes to events** on these calendars alone. Leave sharing management with the owner. If using the [ACL API](https://developers.google.com/workspace/calendar/api/v3/reference/acl/insert), set `sendNotifications=false` to suppress invitations.
3. Save the UTF-8 JSON object below outside the project on a private persistent volume. Use mode `600` and set `CALLWEEK_GOOGLE` to its absolute path. Keep the file out of build uploads, logs and shell history. If file storage is unavailable, use a private server secret named `CALLWEEK_SERVICE_B64` containing the standard Base64 of the same JSON. Use only one setting. Base64 provides no confidentiality.

| Field | Value |
|---|---|
| `installationId` | UUID from `SELECT uuid FROM installation` in this installation's database |
| `namespace` | A unique stable ID generated once for these calendars |
| `calendars` | Object mapping every doctor ID to that doctor's secondary calendar ID |
| `ownerDoctor` and `ownerEmail` | The owning doctor's ID and primary Google email |
| `clientEmail` and `privateKey` | The service account email and its PEM private key, preserving line breaks |

Restart and check **Account → Google & Apple Calendars**.

#### Immediate organizer publishing and incremental team sharing

- **While starting roster review is open:** If the team starts with unresolved `review` drafts, the connection uses only `calendar.calendars.readonly` and `calendar.acls.readonly` to verify calendar names, time zones, and permissions. No events are read or written until the roster is live.
- **Once the roster is live:** Publishing starts immediately for the organizer (including right after initial setup with no `review` items, right after `Store.importAgreements`, or after starting roster review is signed off). The publisher requests `calendar.events` alongside the read-only verification scopes without waiting for every colleague to join or save an email address.
- **Incremental colleague onboarding:** The owner always uses `ownerEmail`. Each other doctor enters their own Google account email during account setup or later under **Account → Google & Apple Calendars**. The organizer can view saved team addresses in Callweek (via **Account → Google & Apple Calendars** or **Account → Team setup**, backed by `GET /api/calendar-addresses` and `GET /api/organizer/team`), verify each address out of band with that colleague, and share the calendars in Google: give each non-owner **Make changes to events** on their own call calendar and **See all event details** on the other doctors' call calendars. The owner controls all calendars; Callweek never grants access.
- **Incremental ACL verification:** On every sync, Callweek verifies the calendar owner, the service account writer, and every ACL entry on each calendar. Google's built-in owner entry for the calendar's own ID is allowed. Unknown accounts or unexpected roles fail the check so accidental sharing is caught. A colleague who has not yet entered an email—or whose email has not yet been shared in Google—does not block the organizer or already-shared colleagues from syncing. Once a colleague's saved address has the expected permissions on all configured calendars, Callweek adds them to `sharedDoctors` and unlocks their direct Google Calendar links automatically.

Check the first successful sync against the app before relying on it. Once shared, each person opens **Account → Google & Apple Calendars** in Callweek on a computer, chooses **My shifts** under Google Calendar, and [adds the calendar in Google](https://support.google.com/calendar/answer/37100?hl=en) using the verified account. An owner who already sees that calendar can simply turn it on. Check the handoff time on each device.

#### Changes from Google

After the first sync, the server checks the dedicated calendars about once a minute. A date or time change or deletion of a published shift goes to Callweek for review. Callweek restores the confirmed shift in Google while the team decides. A move of an all-day bar keeps any partial handoff times in the team's time zone. A timed edit uses the actual instants.

To request a new shift in Google, add a single event named exactly **On call** to your own call calendar. Leave guests and repeats off. All-day requests start and end at the team's handoff time. After the request appears in Callweek, you can remove this marker in Google. Callweek leaves the original marker untouched.

The inbox records the source calendar's doctor, times and detection date. When Web Push notifications are enabled, Callweek also sends that doctor a push alert pointing to **Trades → Google changes**. A calendar edit cannot identify the actual editor or approve changes. The team must still approve coverage changes in Callweek. If Google is unavailable, use Callweek and contact the covering doctor directly for an urgent change.

### Desktop OAuth

1. Choose one team member to own **all** the call calendars. In that Google account, create a new secondary calendar for each doctor. Give each a clear name and use the team's time zone. Keep public, organization and group access off. [Share each calendar](https://support.google.com/calendar/answer/37082?hl=en) directly with every other team member as a reader who can see event details. Check the addresses before sharing. Google may email recipients when you share. Callweek never changes sharing rules.
2. In each calendar's settings, copy the ID under **Integrate calendar**. Use the ID ending in `@group.calendar.google.com`. In Google Cloud, enable the Calendar API and configure an [OAuth desktop client](https://developers.google.com/identity/protocols/oauth2/native-app) for the owner.
3. Create a private JSON file outside the checkout. Restrict it to the account running the server, for example with `chmod 600`. Replace the example values below. Use the same doctor IDs as the team configuration. Under `accounts`, supply the primary email of each Google account, including the owner. Under `calendars`, enter the calendar that displays that doctor's duties. Generate a unique, stable namespace once per installation, for example with `node -p "crypto.randomUUID()"`.
4. On a trusted computer with the initialized database, set `CALLWEEK_DB` to that database’s absolute path. Run `npm run admin -- authorize-google /absolute/path/to/config.json` and sign in as the owner. The command saves the refresh token and installation ID to the file. Repeat it with the same file to renew consent. Google settings from a different installation will be rejected. Keep the authorized file private. Set `CALLWEEK_GOOGLE` to its absolute path on the server and restart the app. Run one publisher per installation.
5. After the first successful sync, open **Account → Google & Apple Calendars** in Callweek to see the Google links. Each member should accept each calendar share once, toggle the calendars separately and verify a handoff on their phone. [Apple Calendar can display a Google account](https://support.google.com/calendar/answer/99358?hl=en), or doctors can subscribe directly via the built-in **Apple Calendar (Live)** `webcal://` links above. Check that only the intended accounts have access before relying on the published roster.

```json
{
  "clientId": "replace-with-desktop-client-id",
  "clientSecret": "replace-with-desktop-client-secret",
  "namespace": "replace-with-a-unique-id",
  "accounts": {
    "a": "a@example.org",
    "b": "b@example.org",
    "c": "c@example.org"
  },
  "calendars": {
    "a": "example-a@group.calendar.google.com",
    "b": "example-b@group.calendar.google.com",
    "c": "example-c@group.calendar.google.com"
  }
}
```

The [three OAuth scopes](https://developers.google.com/workspace/calendar/api/auth) are `calendar.events.owned`, `calendar.calendarlist.readonly` and `calendar.acls.readonly`, all prefixed by `https://www.googleapis.com/auth/`. Google grants event access across calendars owned by the authorizing account. Callweek limits its requests to the configured secondary calendars. Treat the token as sensitive. For external OAuth apps in Testing, [Google expires these refresh tokens after seven days](https://developers.google.com/identity/protocols/oauth2). Use the appropriate long-term consent setup before rollout.

### Optional read-only viewers

To share one or more Callweek Google calendars read-only with someone outside the call roster (such as a spouse or partner), set `CALLWEEK_GOOGLE_READERS` to a comma-separated list of their Google account emails (or include a `readers` array in the Google JSON config). Allowlisted viewers may only hold **See all event details** (`reader`) access and are optional per calendar—a viewer may appear on one doctor's calendar without being shared on teammates' calendars. Callweek still rejects any unlisted account, public/domain/group ACL, or elevated (`writer`/`owner`) role on an allowlisted viewer before writing events.

## What gets published

- A normal week shows Monday through Sunday as an [available all-day event](https://developers.google.com/workspace/calendar/api/v3/reference/events). When a shift ends the next morning before noon, its bar stops on the previous day. An 8 AM to 8 AM shift fills one date. A 7 PM handoff shows both doctors on that date. The description keeps the exact times, time zone and UTC offsets. Adjacent assignments for the same person share a bar. Proposals, votes, reasons and hour balances stay in Callweek.
- Publication starts at a fixed Monday before setup and extends to a Monday about 18 months ahead. Keep the namespace, doctor IDs and calendar mapping stable. Each run checks [ownership](https://developers.google.com/workspace/calendar/api/v3/reference/calendarList) and [sharing](https://developers.google.com/workspace/calendar/api/v3/reference/acl) before writing. Readers see details through calendar permissions. No guests or publisher reminders are added.
- The publisher checks [private event markers](https://developers.google.com/workspace/calendar/api/guides/extended-properties) and IDs, uses [version checks](https://developers.google.com/workspace/calendar/api/guides/version-resources) for edits and removals, and reads changes back before removing superseded entries in the published range. Other events stay untouched. A handoff can appear on both calendars briefly during a transfer. If sync fails, check the app's schedule and last sync time, resolve any access issue and let the publisher retry. Google confirmation does not prove a phone refreshed.
- To pause Google publishing, unset `CALLWEEK_SERVICE_B64` or `CALLWEEK_GOOGLE` and restart the server. Previously published entries remain. The signed-in [iCalendar](https://www.rfc-editor.org/rfc/rfc5545) download under **Download a copy** is a private one-time snapshot. Imported copies do not receive future corrections; avoid importing a snapshot alongside live Google or Apple Calendar subscriptions.
