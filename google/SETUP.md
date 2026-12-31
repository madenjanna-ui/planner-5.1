# MD·planner — Google + Telegram (test)

Use a **new private Google spreadsheet** exclusively for MD·planner. This is unrelated to MD·music and does not modify Render. The spreadsheet must not be shared publicly.

1. Open https://sheets.new and name the sheet MD·planner.
2. Extensions → Apps Script. Replace the default Code.gs with the contents of `google/Code.gs` from this repo.
3. Project settings → Script properties → Add script property: name `MDPLANNER_BOT_TOKEN`, value = API token from BotFather for @MDplanner_bot. Never paste the token into GitHub, client code, a chat, or a spreadsheet cell.
4. Select `setupMDPlanner` in the script editor, click Run, and authorize the requested scopes. This creates three private sheets, sets the bot menu button, disables any existing webhook for this dedicated bot so polling can work, and creates a one-minute trigger. Do not run this on a bot used by another service.
5. Deploy → New deployment → Web app. Execute as: Me. Who has access: Anyone. Publish. Copy the URL ending in `/exec`. The public web endpoint authenticates each private account with a validated Telegram signature or one-time pairing code; the Google spreadsheet stays private.
6. In @BotFather → Bot Settings → Configure Mini App / Main Mini App, use https://madenjanna-ui.github.io/planner-5.1/ as the Main Mini App URL. The script also sets the bot's menu button.
7. In MD·planner settings → Telegram, enter the deployed /exec URL (temporary test setting). Then open the bot, press Start, open the planner, and activate sync after reviewing the confirmation. The deployment URL can later be embedded in the site for everyone. Never use a /dev URL.
8. Create a task with a time and reminder. Sync. Test from a second device/profile and close the app. A test message may arrive after 1–2 minutes or later.

## Limitations
- Minute triggers are best effort and subject to Google quotas. No promise of exact timing or uninterrupted service. The bot needs permission to send messages; press Start in its chat.
- Data snapshot includes tasks and recurring task definitions only, not service/visits/settings. Each profile has explicit sync consent. Conflicting edits require choosing a version; export before replacing.
- On logout, local data remains on that device and scheduled Telegram reminders remain active unless explicitly stopped. Avoid sharing a browser profile; use separate device/browser profiles.
- Pending task changes made offline are not sent until the app reconnects. Local/Web Push can remain on independently and may duplicate Telegram reminders. The test does not affect existing Render code.
- Script is designed for a small test group. The trigger uses a bounded delivery batch. A crash after Telegram accepts a message but before recording delivery can cause a duplicate.
- Sessions expire after 30 days. Never share or export the browser session token.
