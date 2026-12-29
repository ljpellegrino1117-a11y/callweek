# Callweek

A shared on-call calendar for a small practice. Each person gets a sign-in, a calendar, live phone sync, and an append-only record of every change. Keep the real roster and accounts in your own private installation.

![Fictional call calendar showing a proposed weekend exchange](docs/demo.png)

## Try it locally

Use [Node.js](https://nodejs.org/) 24.12 or newer, with npm, on macOS or Linux. Run these commands from the project folder.

```sh
npm ci
npm run build
npm run demo
```

Open [the demo](http://127.0.0.1:4380). Choose Maya and open the pending weekend exchange. Compare the two Friday-to-Monday shifts and check the difference in hours. Accept the exchange, open **Trades**, and try switching between **Month** and **Agenda** views. Select your initials (or **Account** on mobile) to switch demo doctors. Stop with Control-C and restart for a fresh example.

All demo data is fictional and held in memory. The demo ignores private database, Google, and push settings. After installing dependencies, it runs offline.

## Use the calendar

Open **How to use Callweek** from the sign-in page or **Account** for a [short guide](public/help.html). You can also visit `/help` on your team’s site.

- **See who has call.** The **Month** grid starts on Monday with full-fill tinted capsules, or switch to **Agenda** for a chronological week-by-week list. Tap any date to see exact handoffs, including early-morning coverage inherited from the previous call day. Filter by doctor below the calendar. On phones, use the 4 bottom tabs (**Calendar**, **Trades**, **Hours**, **Account**) and pull down to refresh.
- **Request coverage.** Pick a day or tap **New swap** (`+` on mobile). Choose who is giving up call and who is taking it. Add a return now or leave it open. Each period must stay within a single original rotation week; split longer trades with **Add shift**. Right after submitting, **Trade details** offers a one-tap **Share** button pointing straight to `/?request=<id>` so colleagues can review and accept in one tap.
- **Approve the same dates.** Submitting counts as your approval. A dashed proposal takes effect only after all affected doctors accept in the app — including urgent requests. Optional push notifications alert teammates when requests arrive or change, but never replace calling the covering doctor directly for urgent handoffs.
- **Check hours.** Approved coverage earns credit automatically once the agreed period ends, minute for minute across nights and clock changes. For example, a 48-hour return against 60 hours leaves 12 owed. **Hours** separates posted balances from future scheduled coverage.
- **Correct the record.** Open an approved agreement under **Trades** to propose a correction or cancellation. Existing assignments and credits stand until everyone affected approves. Original and replacement entries remain visible in the activity log, including reversals. Automatic credits reflect agreed call time and do not attest to attendance.
- **Install on your phone & get alerts.** Add Callweek to your Home Screen from iPhone Safari (**Share → Add to Home Screen**) or Android Chrome (**Install app**). Once installed, open **Account → Notifications** to turn on Web Push alerts when configured on the server.

## Set up a private practice

Complete the install and build steps above. Use a private directory outside the project on a computer you control. The example below uses the fictional doctors `a`, `b` and `c`.

```sh
umask 077
mkdir -p "$HOME/.callweek"
cp -n examples/team.json "$HOME/.callweek/team.json"
export CALLWEEK_DB="$HOME/.callweek/roster.sqlite"
```

Edit the private copy of [team.json](examples/team.json) **before** initializing. Use a unique lowercase ID and color for each doctor. Available colors are blue, teal, violet, rose, indigo and orange. Enter two to six people in rotation order. Choose the Monday the first person starts, the handoff time and the practice’s time zone. For prior agreements, see [Starting roster review](docs/operations.md#starting-roster-review).

```sh
npm run admin -- init "$HOME/.callweek/team.json"
npm run admin -- issue-password a "$HOME/.callweek/first-a.txt"
npm run admin -- issue-password b "$HOME/.callweek/first-b.txt"
npm run admin -- issue-password c "$HOME/.callweek/first-c.txt"
npm start
```

Replace the example IDs above with your actual IDs. Initialization refuses to overwrite an existing database. An account stays inactive until you activate it with a setup code or issue its password. Get each code or password to that person privately, have them set a personal 14+ character password, and remove any temporary password file. The app has no public registration.

Open [the private app](http://127.0.0.1:4381) on this computer. The default address only works on the host. For phones, HTTPS hosting, Web Push alerts (`CALLWEEK_VAPID_*`), organizer controls (`CALLWEEK_ORGANIZER`), and backups, follow [private hosting and operations](docs/operations.md). Do not put patient information in requests, notes or exports.

### Google & Apple Calendars

Open **Account → Google & Apple Calendars** for live calendar subscriptions:

- **Apple Calendar (Live):** Each doctor gets revocable `webcal://` subscription links for their own shifts, the combined team schedule (`all.ics`), or individual teammates. Approved trades update automatically in Apple Calendar on iPhone, iPad, and Mac. Use **Reset feed links** anytime to invalidate old URLs.
- **Google Calendar:** Follow the [private Google & Apple Calendar guide](docs/google.md) for ongoing two-way Google Calendar sync. With a dedicated service account, edits on your own call calendar appear under **Trades → Google changes** for in-app review before changing the confirmed roster.
- **One-time snapshot:** The signed-in `.ics` download is a static copy and won't receive future updates. Avoid importing it alongside a live Google or Apple subscription.

### Organizer Team setup

Set `CALLWEEK_ORGANIZER` to the organizer’s doctor ID (or let it default to the dedicated Google Calendar `ownerDoctor`) to unlock **Account → Team setup**. From there, the organizer can check onboarding, Google sync, and push-alert device status, issue 7-day setup codes (`/#join`) for unregistered teammates, and issue 24-hour one-time password reset codes (`/#reset`) for active teammates.

## Development

Use `npm run check` for TypeScript and `node --test tests/domain.test.ts` for the scheduling rules. Run the other focused test files in [tests](tests) for affected features. `npm test` runs the unit and API suites in sequence. The end-to-end Playwright suite (`scripts/browser.test.ts`) exercises desktop and mobile 4-tab navigation, Month/Agenda switching, post-submit `Trade details` sharing, private draft review, live `webcal://` feeds + reset, Notifications UI, and Organizer Team setup + `/#reset` redemption using an installed Chromium browser and local port 49329.

```sh
npm run build
npx playwright install chromium
node scripts/browser.test.ts
```

To use an existing Chromium executable, point `CALLWEEK_BROWSER` at it and skip the install command. The walkthrough starts its own local server, blocks off-site requests, uses strictly fictional accounts, and closes the server on completion.

The React client and TypeScript service share [data types](shared/types.ts). The service uses [SQLite](https://nodejs.org/api/sqlite.html) for persistence. The [scheduling rules](server/domain.ts) are independent of the web server, [Web Push notifier](server/push.ts), and [Google integration](server/google.ts). Never commit real settings, messages, calendars, credentials, exports, logs or screenshots from a real team.

## License

[MIT](LICENSE)
