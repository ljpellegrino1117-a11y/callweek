# Callweek

A shared on-call calendar for a small practice. Each person gets a sign-in, a calendar and a record of every change. Keep the real roster and accounts in your own private installation.

![Fictional call calendar showing a proposed weekend exchange](docs/demo.png)

## Try it locally

Use [Node.js](https://nodejs.org/) 24.12 or newer, with npm, on macOS or Linux. Run these commands from the project folder.

```sh
npm ci
npm run build
npm run demo
```

Open [the demo](http://127.0.0.1:4380). Choose Maya and open the pending weekend exchange. Compare the two Friday-to-Monday shifts and check the difference in hours. Accept the exchange, then open **History**. Select your initials to change demo doctors. Stop with Control-C. Restart for a fresh example.

All demo data is fictional and held in memory. The demo ignores private database and Google settings. After installing dependencies, it runs offline.

## Use the calendar

Open **How to use Callweek** from the sign-in page or your account for a [short guide](public/help.html). You can also visit `/help` on your team’s site.

- **See who has call.** The month begins on Monday. Solid bars show the roster. Select a date to see exact handoffs, including the early morning inherited from the previous call day. Use the names below the calendar to filter the view.
- **Request coverage.** Pick a day or use **New request**. Choose who is giving up call and who is taking it. Add a return now or leave it open. Each period must stay within a single original rotation week. Split longer trades using **Add shift**.
- **Approve the same dates.** Submitting counts as your approval. A dashed proposal takes effect only after all affected doctors accept in the app. This applies to urgent requests too. Call the other doctor directly for urgent changes. The app does not send alerts or replace an employer’s handoff process.
- **Check hours.** Approved coverage earns credit once the agreed period ends. The app counts elapsed minutes across nights and clock changes. For example, a 48-hour return against 60 hours leaves 12 owed. A future date does not settle the debt. **Hours** separates posted balances from coverage still to come.
- **Correct the record.** Open an agreement under **History** to propose a correction or cancellation. Existing assignments and credits stand until everyone affected approves. Original and replacement entries remain visible, including any reversals. Automatic credits reflect agreed call time. They do not attest to attendance.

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

Replace the example IDs above with your actual IDs. Initialization refuses to overwrite an existing database. An account stays inactive until you issue its password. Get each password to that person privately. Have them sign in and change it under **Account**, then remove the initial password file. The app has no public registration.

Open [the private app](http://127.0.0.1:4381) on this computer. The default address only works on the host. For phones and other devices, follow [private hosting and backups](docs/operations.md). Do not put patient information in requests, notes or exports.

### Google Calendar

Follow the [private Google Calendar setup](docs/google.md) for ongoing updates. With the dedicated service account, edits on your own call calendar appear under **History → Google changes**. Review the times and send a request. The confirmed schedule stays in place until everyone involved agrees. The optional .ics download is a one-time snapshot. Adding it alongside a Google calendar can produce duplicates.

## Development

Use `npm run check` for TypeScript and `node --test tests/domain.test.ts` for the scheduling rules. Run the other focused test files in [tests](tests) for affected features. `npm test` runs the unit and API checks in sequence. The optional browser walkthrough uses an installed Chromium browser and a free local port 49329.

```sh
npm run build
npx playwright install chromium
node scripts/browser.test.ts
```

To use an existing Chromium executable, point `CALLWEEK_BROWSER` at it and skip the install command. The walkthrough starts its own local server, blocks off-site requests, uses fictional accounts and closes the server on completion.

The React client and TypeScript service share [data types](shared/types.ts). The service uses [SQLite](https://nodejs.org/api/sqlite.html) for persistence. The [scheduling rules](server/domain.ts) are independent of the web server and the [Google integration](server/google.ts). Never commit real settings, messages, calendars, credentials, exports, logs or screenshots from a real team.

## License

[MIT](LICENSE)
