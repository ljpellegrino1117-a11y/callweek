# Private Google calendars

Callweek publishes approved assignments to one shared Google calendar per doctor. Each team member can display any combination alongside their personal calendar. The app shows the agreed schedule even if Google or a phone has fallen behind.

## Connect an installation

1. Choose one team member to own **all** the call calendars. In that Google account, create a new secondary calendar for each doctor. Give each a clear name and use the team's time zone. Keep public, organization and group access off. [Share each calendar](https://support.google.com/calendar/answer/37082?hl=en) directly with every other team member as a reader who can see event details. Check the addresses before sharing. Google may email recipients when you share. Callweek never changes sharing rules.
2. In each calendar's settings, copy the ID under **Integrate calendar**. Use the ID ending in `@group.calendar.google.com`. In Google Cloud, enable the Calendar API and configure an [OAuth desktop client](https://developers.google.com/identity/protocols/oauth2/native-app) for the owner.
3. Create a private JSON file outside the checkout. Restrict it to the account running the server, for example with `chmod 600`. Replace the example values below. Use the same doctor IDs as the team configuration. Under `accounts`, supply the primary email of each Google account, including the owner. Under `calendars`, enter the calendar that displays that doctor's duties. Generate a unique, stable namespace once per installation, for example with `node -p "crypto.randomUUID()"`.
4. On a trusted computer with the initialized database, set `CALLWEEK_DB` to that database’s absolute path. Run `npm run admin -- authorize-google /absolute/path/to/config.json` and sign in as the owner. The command saves the refresh token and installation ID to the file. Repeat it with the same file to renew consent. Google settings from a different installation will be rejected. Keep the authorized file private. Set `CALLWEEK_GOOGLE` to its absolute path on the server and restart the app. Run one publisher per installation.
5. After the first successful sync, open **Calendars** in Callweek to see the Google links. Each member should accept each calendar share once, toggle the calendars separately and verify a handoff on their phone. [Apple Calendar can display a Google account](https://support.google.com/calendar/answer/99358?hl=en). Check that only the intended accounts have access before relying on the published roster.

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

## What gets published

- A normal week shows Monday through Sunday as an [available all-day event](https://developers.google.com/workspace/calendar/api/v3/reference/events). The description retains the real Monday handoff time, time zone and UTC offsets. Partial-day titles show both clock times. Adjacent assignments for the same person share a bar. Proposals, votes, reasons and hour balances stay in Callweek.
- Publication starts at a fixed Monday before setup and extends to a Monday about 18 months ahead. Keep the namespace, doctor IDs and calendar mapping stable. Each run checks [ownership](https://developers.google.com/workspace/calendar/api/v3/reference/calendarList) and [sharing](https://developers.google.com/workspace/calendar/api/v3/reference/acl) before writing. Readers see details through calendar permissions. No guests or publisher reminders are added.
- The publisher checks [private event markers](https://developers.google.com/workspace/calendar/api/guides/extended-properties) and IDs, uses [version checks](https://developers.google.com/workspace/calendar/api/guides/version-resources) for edits and removals, and reads changes back before removing superseded entries in the published range. Other events stay untouched. A handoff can appear on both calendars briefly during a transfer. If sync fails, check the app's schedule and last sync time, resolve any access issue and let the publisher retry. Google confirmation does not prove a phone refreshed.
- To pause publishing, unset `CALLWEEK_GOOGLE` and restart the server. Previously published entries remain. The signed-in [iCalendar](https://www.rfc-editor.org/rfc/rfc5545) download is a private snapshot. Imported copies do not receive future corrections. Avoid importing a snapshot alongside the shared calendars.
