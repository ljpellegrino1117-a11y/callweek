# Operating a private team calendar

## Starting roster review

The initial JSON file sets the team, fixed weekly rotation and optional list of `review` items. Callweek copies it into the new database once. Editing the file later has no effect. Check the rotation, names and handoff hour before creating accounts.

A review item describes a possible trade reconstructed from earlier records. A group using these drafts starts in review mode. The calendar shows striped suggestions separately from pending requests and the solid roster. The Google publisher and calendar downloads stay off. If you omit the list, the initial rotation starts immediately.

Add an array like this next to `team` in the private JSON. This example is compatible with the [sample practice](../examples/team.json). Times are Unix milliseconds, with no seconds. This shift runs from Thursday, January 10, 2030 at 7 AM Eastern to Friday at 7 AM Eastern.

```json
{
  "review": [
    {
      "id": "thursday",
      "title": "Thursday coverage",
      "detail": "Check the Friday handoff before submitting.",
      "draft": {
        "kind": "trade",
        "note": "Confirm the overnight shift.",
        "legs": [
          { "from": "a", "to": "b", "start": 1894276800000, "end": 1894363200000 }
        ]
      }
    }
  ]
}
```

1. Choose **Review starting roster**. Compare each period with the original agreement. Check the return separately.
2. An affected doctor can edit the times and propose the agreement. If a trade did not happen, choose **Leave off the starting roster** and record why. No credit is created for omitted or declined work. Leave unresolved items open.
3. Affected doctors respond to each request. The roster shows accepted changes. Approved periods that have already ended can post credits immediately. The app records the actual approval time.
4. Once all items and requests are resolved, every member reviews and signs the same starting version. A change to the proposed roster requires fresh signatures. Posting hours alone preserves signatures. Check the confirmed version at `/review`.

### Agreements made before setup

When every item in the starting list was already agreed, the operator can call `Store.importAgreements` once on an untouched installation. Back up the database first. Supply the installation ID, the exact original setup, the organizer’s ID and a source note for each agreement. Check every period and return before importing. Keep uncertain items in the normal review process.

The import records the actual import time and the organizer with no in-app votes, marks the starting roster as released, and posts credit for completed periods immediately. With a dedicated service account configured, organizer publishing to Google Calendar begins immediately without waiting for every teammate to join. Colleagues save their Google email when they activate their account, and the organizer verifies and shares calendar access incrementally (see [Google setup](google.md)). Corrections go through the same approval process as other changes.

## Private hosting and devices

Run one private process per practice with a distinct database, hostname and Google setup. Serve the app from the root of its hostname. Keep SQLite on a persistent local disk. Avoid network or cloud-synced folders. Keep the host clock accurate.

To prevent the app and calendar exports from showing shifts before the rotation began, set `CALLWEEK_FIRST_MONDAY=YYYY-MM-DD` before the first sync. Use a Monday whose handoff has already passed in the practice’s time zone. It must include every draft, pending shift and approved shift. Keep this setting on restart and restore. It leaves the rotation order and stored setup unchanged. Without it, the rotation extends backward as before.

The process listens on `127.0.0.1`. On a private host, put your existing HTTPS reverse proxy on the same machine, point it to `http://127.0.0.1:4381`, preserve the Host header and disable caching. Limit access to the intended users. Set the exact external origin with no trailing slash. The local development address will no longer work through that process.

```sh
export CALLWEEK_DB="$HOME/.callweek/roster.sqlite"
export CALLWEEK_ORIGIN="https://call.example.org"
export PORT=4381
npm start
```

Use your actual hostname. Keep the demo local. Give each person only their own login. Test on a phone and computer. A signed-out visit should show no names or shifts. Verify the practice time zone on both devices. Check a pending request, both decisions, a return, a correction and the resulting hours. Never use real credentials or calendars for automated tests.

Phones can install Callweek to the Home Screen as a standalone web app (iPhone Safari **Share → Add to Home Screen**; Android Chrome **Install app**). The service worker caches only static shell assets (icons, manifest, bundled JS/CSS, and the empty root shell) and never caches `/api/*`, `/account`, `/review`, `/help`, or non-GET requests so private roster data is never stored in Cache Storage.

For publishing, follow the [Google setup](google.md). Keep the process running while sharing is active. It refreshes credits and retries delayed updates while running, then catches up on restart. Subscribers may see older data. Check the app and communicate directly during a handoff.

## Accounts

Use the doctor ID as the username. Passwords are stored as salted [scrypt](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) verifiers. A session lasts 30 days and renews automatically for another 30 days whenever used within 15 days of expiry (a rolling 30-day session). Explicit sign-out ends the current session, and password changes end all of that doctor’s sessions immediately.

To reset a password, run the issue command again with the doctor’s ID and a fresh destination. Use `npm run admin -- issue-password a "$HOME/.callweek/reset-a.txt"` for the first sample doctor. Protect the output file and remove it after the doctor has set a personal password. Choose a trusted operator who can reset passwords and access the database.

## Backups and recovery

Back up to a new private file regularly and before upgrades. The backup includes logins, sessions, history, the starting configuration and the installation identity. Keep separate protected copies of Google settings, the software version and the backup. Keep a second copy on another device under your control.

```sh
export CALLWEEK_DB="$HOME/.callweek/roster.sqlite"
npm run admin -- backup "$HOME/.callweek/backup-$(date +%Y%m%d-%H%M%S).sqlite"
```

For a restore rehearsal, **unset** `CALLWEEK_GOOGLE` and `CALLWEEK_ORIGIN`. Copy the backup to a new private filename and set its permissions to 600. Point `CALLWEEK_DB` at the copy and run `PORT=4382 npm start`. Inspect the latest decisions and hours at [the recovery address](http://127.0.0.1:4382). Reset credentials on the restored copy to end any old sessions before a real cutover. Stop the old process, reconcile changes since the backup and check pending handoffs before enabling Google. Only one copy may publish.

The in-app history export helps the team compare records. It omits passwords and sessions. Keep it private. Database backups are needed for recovery. The app blocks ordinary edits to the audit and credit logs. Anyone with full access to the host or database could alter the underlying files.

If the app or publisher fails, return to the team’s agreed fallback handoff process. To pause publishing, unset `CALLWEEK_GOOGLE` and restart. Already published entries will remain in Google. Verify assignments with the doctors before resuming.
