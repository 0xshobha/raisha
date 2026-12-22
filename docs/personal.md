# Optional personal workspace

[Back to release review](../README.md) · Run commands from the repository root. These features are local and optional.

| Source | Opt-in input | Outbound limit |
| --- | --- | --- |
| Gmail | Recent starred subjects | No email sending |
| Telegram | Owner’s private bot messages | Paired chat only |
| Slack and Discord | Bounded private bot history | Paired conversation only |

Connection status separates saved credentials, verification and import time. A scheduled feed is marked stale after two missed intervals since its last successful import. A saved briefing or test receipt does not prove the next delivery.

## Plan your day

In [Today](http://127.0.0.1:4173/#today), add a task with a due date or paste up to 100 titles as lines, a Markdown checklist or a JSON array. Completed boxes and duplicate open titles are skipped. The agenda holds 2,000 open tasks. Archive or complete work to make room. For recurring tasks, completing an occurrence advances it to the next future slot.

**Listen to my day** reads a local English summary including up to three task titles. Due work comes first, then starred items, today's remaining deadlines and the oldest unscheduled work. **Save calendar** downloads the next occurrence of each dated open task as a 25-minute event with a five-minute alarm. The file contains task titles. It is a snapshot and won't update after import.

The planning agent has no tools. **Plan my day** sends workload counts to Gemini through Omega. Raisha checks the proposed first step and time limit against your workload. A task edit, a change in workload counts or inbox completeness, a disconnected account or a new day in India invalidates the recommendation. If that happens during planning, Raisha discards the late answer and waits for your next request or scheduled plan. It does not repeat the model call automatically. **Break down a goal** sends the goal you type and returns three to six proposed steps. Change or remove them before saving. The personal planner makes one attempt per request, including during temporary provider errors. When Gemini reports a daily quota limit with a retry time, both actions wait until that time, even across restarts. A failed plan waits for the next scheduled appointment or a manual request. Local briefings still work. Neither action passes the planner your inbox or task list. Model use can incur charges.

## Keep the worker running

The Node process checks for due work every ten seconds, even with the tab closed. [Routines](http://127.0.0.1:4173/#routines) starts with one local summary at 08:00 India time. Today and its local audio include the latest audit updated within 24 hours. Today distinguishes a manual briefing from a scheduled one or a later refresh. In Routines, expand **Last scheduled briefing** to see when it was due, when it was saved and whether delayed imports prompted an update. A manual run leaves those times intact. When the worker wakes, scheduled briefings and plans wait for inbox imports due in that cycle. The saved briefing flags failed imports, Slack backlogs and full Telegram or follow-up Discord pages until a shorter page arrives. If imports are incomplete, Raisha saves a partial briefing and refreshes it once when they catch up. An enabled scheduled plan waits for those imports before contacting Gemini. The wait ends after 30 minutes, at midnight in India or at the next appointment, whichever comes first. If it expires, the briefing stays partial and the plan is skipped. Running either routine manually uses the current counts and cancels its pending follow-up. Disconnecting an inbox cancels both pending follow-ups. It counts reviewed batches from one run and reports misses separately from the cloud gate. Audit results stay out of bot replies and the focus planner. Choose daily or Monday through Friday and save your own time. After an outage, Raisha catches up once if today’s appointment has passed in India. It skips past dates and never runs a missed Friday plan before Monday’s appointment. Scheduling the model plan, enabling the hourly contract check and enabling each inbox are separate decisions. The contract check pauses if its authorized input changes. A lost model step requires review before an immediate rerun.

Use the [systemd user service](../ops/raisha.service) on Linux for crash recovery and startup. Build first, then adapt its working directory and PATH for your checkout and Node 24. Stop any foreground server on the same port. Keep secrets out of the unit. It works without a model key.

```sh
systemd-analyze --user verify ops/raisha.service
systemctl --user enable --now "$PWD/ops/raisha.service"
systemctl --user is-active raisha.service
curl --fail http://127.0.0.1:4173/api/health
```

The host, Linux environment and user service manager must stay running. Sleep or shutdown stops execution. An overdue local reminder appears on the next tick. The health endpoint reports the scheduler heartbeat only. Use `ok` and `ageMs` for liveness. Both the endpoint and watchdog measure progress with a monotonic clock. The `beat` timestamp follows system time and can move backwards during clock corrections. The Linux unit uses `/usr/bin/systemd-notify` after successful scheduler cycles. If the worker stops reporting progress for 90 seconds, systemd kills and restarts it. A provider outage alone does not trigger a restart while the scheduler is still running. Check `systemctl --user show raisha.service -p WatchdogUSec -p WatchdogTimestamp -p NRestarts` to verify the watchdog. Foreground runs have no systemd watchdog. Use `systemctl --user disable --now raisha.service` to stop the service and remove its startup links.

## Back up the personal agenda

Run these commands from the checkout as the worker's Linux user. Use the same `RAISHA_HOME` for backup as the running service. Choose private directories outside the checkout. The example creates a separate recovery home and leaves the live service running.

```sh
mkdir -m 700 -p "$HOME/raisha-archives" "$HOME/raisha-keys"
pnpm shift backup "$HOME/raisha-archives/day1.raisha" "$HOME/raisha-keys/recovery.key"
pnpm shift verify-backup "$HOME/raisha-archives/day1.raisha" "$HOME/raisha-keys/recovery.key"
pnpm shift restore "$HOME/raisha-archives/day1.raisha" "$HOME/raisha-keys/recovery.key" "$HOME/raisha-archives/recovered"
```

Backup reads one SQLite snapshot while the worker can stay online. Before reporting success, it reopens the saved archive and key, then rebuilds the agenda in memory. Run `verify-backup` again after copying an archive to another disk. It checks that the key works and that SQLite can load the data without writing a recovery folder. It cannot tell whether newer tasks exist on the original device. It creates a random recovery key on first use and reuses that file on later runs. Choose a fresh archive name every time. Keep a secure copy of the key separate from the archives and keep both off the laptop for disk failure recovery. Anyone with both can read the agenda. A lost key cannot be recovered.

The AES-256-GCM archive contains task titles, notes, dates, recurrence, completion and archive status, daily schedule preferences and hashes used to skip duplicate imports. It excludes credentials, connection cursors, chat bindings, queued pages, delivery history, AI results and release reviews. Finish any pending sync first. A restored home must be new. All routines, alerts and replies start off. To use it, stop the old personal worker, set `RAISHA_HOME` to the recovered directory and configure a private `RAISHA_VAULT` for pairing. Review tasks, check connections and import before resuming schedules. Older restored tasks have no DM controls. Messages outside provider history limits may be unavailable.

## Connect private sources

Start the server with `RAISHA_VAULT` set to an absolute, owner-only directory outside the checkout. The example service uses `~/.local/state/raisha/connections`. Pair [Connections](http://127.0.0.1:4173/#connections) by selecting that directory's `pair` file or entering its key. Keep it private. After first pairing, the personal agenda requires a session. It expires in 24 hours, at restart, on lock or when another browser pairs. The worker keeps running while locked. The release workspace stays accessible on loopback.

| Source | Setup and import scope |
| --- | --- |
| Gmail | Enable Gmail API for a Google desktop OAuth client. Add yourself as a test user, enter the expected address and choose the downloaded Desktop JSON. Finish sign-in in the same paired browser. Google grants access to metadata across the mailbox. Automatic sync checks up to 12 recent starred messages and skips subjects already imported. **Import next 12 starred** reads one more page when available. Bodies and attachments stay out. |
| Telegram | Use a dedicated bot without a webhook or another polling client. Enter its token and send the setup code to the bot in a private message. You can send the code on its own or after `/start`. You can also enter your numeric chat ID instead. Finding the code reads pending updates without acknowledging them. Send a private task and import it once before scheduling sync. Raisha skips its pairing codes and `/start`. After verification, polling consumes the update queue, including ignored updates. |
| Discord | Enter your user ID and bot token. Paste a private chat link, a message link from that DM, or its channel ID. The browser extracts the channel ID without opening the link. The first import checks the latest 50 messages. Later polls request up to 50 messages at a time after the last one checked. |
| Slack | Use an installed bot with `im:read` and `im:history`. Enable messages in App Home and enter the `xoxb-` bot token. **Find my Slack DM** fills the IDs when the bot has one matching private conversation. Enter your own member ID first to narrow the search. Check both IDs before saving or enter them manually. The first import reads up to 15 recent messages. Later imports fetch one page per poll. During a backlog, Raisha saves pages in the private agenda until it reaches the oldest unread message, then applies commands in send order. After the last queued page, the briefing stays partial until one more sync checks for messages that arrived during catch-up. Disconnecting clears queued pages. |

Gmail checks recent messages on every scheduled sync. Paging through older stars is manual. If the recent list changes, the next manual page continues from the refreshed list. Otherwise scheduled checks preserve your place while you page through older stars. Raisha compares a local fingerprint of message IDs and skips previously imported subjects. A temporary failure on a manual page keeps your place and the regular schedule. Any provider wait still applies to both. If a saved page expires, choose **Import now** to restart from recent mail. Raisha keeps the [Gmail page token](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list) in the local database and clears it on disconnect.

Google shows new client secrets only during setup. If you want to retry an interrupted sign-in later, select the private vault option before leaving Raisha. **Resume Google sign-in** reuses the saved client and email. **Forget desktop client** clears a pending setup. After linking, **Renew Google access** keeps the current account available until a new grant for that same mailbox succeeds.

Use **Test connection** to check access without importing tasks. Gmail checks the mailbox address and access to the starred list. Discord and Slack verify the bot and the selected DM recipient. Telegram checks bot identity and webhook status without reading updates. Chat history and the Telegram sender are checked during **Import now**. Try that before enabling recurring imports.

These are limited recent views and can miss older messages. Only your own direct chat text becomes tasks. Text is limited to 280 characters. A saved credential alone does not verify access. Imports run in the background. Pause to stop the current read and its schedule. A network outage or rate limit triggers a delayed retry for scheduled imports. A provider's retry window applies to automatic and manual imports, connection checks and bot replies for that account, up to 24 hours. The wait survives a restart even when the limit arrives during a reply. Other accounts keep syncing. Access and configuration errors pause the source immediately. Four other consecutive failures also pause it. Disconnect removes its local credential and stops polling. Revoke provider access separately. Imported tasks remain.

After a successful import, choose **Enable DM replies and voice** for each bot you want to hear from. Slack also needs `chat:write` and `files:write`. Send a task for a confirmation, `!brief` for a summary, `!voice` for an Ogg Opus briefing or `!help` for usage. Telegram shows a voice note. Discord and Slack receive audio files. Send `!plan` for up to three focus blocks from this chat or `!voice plan` to hear the times and reasons. These commands run locally and keep task titles out of the reply. Replies use fixed commands. Other messages become tasks.

For a read-only engineering check, open **Local checks** on a paired bot with replies enabled. Review the file, case count and fingerprint before choosing **Allow checks for this DM**. Send `!check` or `!voice check` after approval. Raisha measures the approved snapshot once per imported batch in the local sandbox. The reply includes pass or failure counts without code, paths or case values. It makes no model or cloud analysis call. A request older than 15 minutes is skipped. Changed files require fresh approval. **Stop DM checks**, disabling replies or changing accounts removes access. No chat can select a path, repair code or publish a change.

Try **Remind me in 30 minutes to check the build**. Raisha measures the delay from the message timestamp, even if the worker catches up later. Use whole minutes, hours or days up to 30 days. The reminder appears locally. The bot returns a short reference and the due time in India. If the format is unsupported, check the saved task in Today.

For repeating tasks, send **Remind me every weekday at 09:00 to review the queue** or **Remind me every day at 18:30 to close the day**. Use 24-hour India time. The first occurrence is the next matching time after sending. If the worker was asleep, you get one overdue task. Completing it advances to the next future slot. Snoozing or moving a task to tomorrow changes just that occurrence. Edit the time or repetition in Today to change the schedule. Creating a reminder does not turn on outbound alerts.

Send `!tasks` for the five newest open references in this conversation, then `!tasks 2` for the next page. Filter with `!tasks due`, `!tasks starred` or `!tasks repeat`. Due and repeating lists start with the earliest deadline. Add a page number after a filter, for example `!tasks repeat 2`. Each request reads the current list. Use a current reference in place of `abcd1234` below.

| DM | Result |
| --- | --- |
| `!star abcd1234` or `!unstar abcd1234` | Change priority. |
| `!snooze abcd1234` | Set the deadline to one hour after processing. |
| `!tomorrow abcd1234` | Move the deadline to 8 am IST tomorrow. |
| `!once abcd1234` | Stop repeating and keep the current deadline, including any snooze. |
| `!done abcd1234` | Complete the task or advance its repeating deadline. |

A change invalidates the old reference. Use the replacement in the confirmation, or request `!tasks` again. If two tasks are hard to tell apart by time, use Today to check their titles before making changes.

The worker processes each page in message order and replies once per batch on the next import. A full Telegram or follow-up Discord page triggers a warning that counts may be partial. Older Slack pages are collected even if the first sync found no messages. It counts open, due and starred tasks linked to that same connection since tracking began. Replies may include references, priority and times. Older unlinked tasks and task titles stay out of replies. Audio is synthesized locally. Check Connections for delivery status. A lost response or restart after saving an import can leave delivery unconfirmed. Raisha skips automatic resends. Send a new command to request another briefing. **Stop DM replies** leaves imports on.

By default, reminders appear in the local agenda. To receive counts in Telegram, first import your own private message, then explicitly enable alerts. Only the count goes to that same chat. If a bot with replies enabled is importing commands, the worker counts due reminders after the current import settles. Commands still waiting on the provider or on later pages can arrive after that count. During a Telegram cooldown, unsent alerts wait until the next eligible tick. Only reminders still due then count. The worker records an attempt before sending. Check the chat if confirmation is missing. Raisha won't automatically resend that occurrence.

The agenda database under `.raisha/personal` and the separate credential files rely on local file permissions. They are unencrypted. Use a trusted single-user host with disk protection. Keep these files, downloads and backups private. Do not expose this service through a public tunnel.

## Optional private delivery

After explicit recipient approval, configure either `TELEGRAM_BOT_TOKEN` and positive `TELEGRAM_CHAT_ID`, or `SLACK_BOT_TOKEN` and a direct-message `SLACK_CHANNEL_ID`. The following commands send a release briefing, independently of personal reminder alerts.

```sh
pnpm shift deliver <id> telegram --send
pnpm shift deliver <id> slack --send
```

Telegram receives the recorded voice briefing and caption. Slack receives a text report. Both include the shift ID. A delivery intent is saved before transmission. Repeated commands return the confirmed receipt or require manual reconciliation if the result is uncertain. Receipts bind the original recipient and report. A changed recipient or report requires separate review. The tests exercise simulated provider responses. Release delivery is separate from the private agenda replies above.
