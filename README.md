# Raisha

**Seven tests passed. Raisha still held the patch.** When we stopped the worker, Omega resumed review with one saved Tirion patch. The passing SonarQube check covered the base. The proposal needed its own analysis.

[Read the morning report](runs/morning-report.md) · [Compare the two checks](runs/morning-report.md#which-green-check-can-we-use) · [Run the restart drill](#interrupt-and-recover)

**December 20 audit** · [Trace the candidate through 29 reviews](runs/morning-report.md#the-same-patch-seven-hours-later) · [Inspect the separate seven-hour log](runs/verified/8b5fb3686288f6ed.jsonl)

### Reproduce the decision

On Linux with Node 24, pnpm 10, Git, FFmpeg and working unprivileged Bubblewrap, run these commands from a full clone.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm judge
```

No model key or private worker is needed. If the proposal is missing from the clone, Raisha fetches the pinned public commit from GitHub without switching branches. The command verifies its parent, reproduces the regression, kills and resumes a disposable Omega worker with a fixture model and saved patch, then replays the [December 20 log](runs/verified/8b5fb3686288f6ed.jsonl). All 29 batches checked one saved proposal against one analysis. The log cannot establish who was present.

Finally, Raisha reads two public SonarQube check runs from GitHub. Expect **HOLD** on [main adf15dd](https://github.com/0xshobha/raisha/runs/156155682141) and **HUMAN REVIEW** on [candidate 1c40191](https://github.com/0xshobha/raisha/runs/155236232531). An unavailable check leaves verification incomplete and exits nonzero. No code is merged.

[Live restart record](runs/receipts/restart-dec20.jsonl) · [Supervised React repair in PR #2](runs/review-links.md) · [Sonar issue remediation](runs/issue-form.md) · [Verification tooling in PR #3](https://github.com/0xshobha/raisha/pull/3)

![Raisha delivery sample with the 1,800-minute estimate corrected to 30 minutes](docs/raisha.jpg)

Wake up to a tested patch you can review. Raisha checks one trusted numerical module overnight. You decide what ships.

**1,800 minutes observed → 30 minutes expected.** The sample delivery app displayed seconds as minutes. Its only test checked zero. The new regression failed on the original and passed on the proposal. All seven sample cases passed after the change. The legacy client stayed untouched because its unit was undocumented.

[Check your own issue](https://raisha.onrender.com/) · [Replay the night](https://raisha.onrender.com/#night) · [Read the December 20 log](runs/verified/8b5fb3686288f6ed.jsonl) · [Earlier run](runs/verified/8ac33d6dbd9cfda0.jsonl) · [Inspect the original decision](runs/review.md)

| Stage | What happened | Evidence |
|---|---|---|
| Investigate | Omega used the measured failure to review the delivery contract. | [Recorded review](https://raisha.onrender.com/review.html) |
| Repair | Tirion edited an isolated copy. The regression failed before and passed after. | [Proposed diff](https://github.com/0xshobha/raisha/commit/1c40191fb9104808e12ff47b1235a6e89405e882) |
| Recover | A new process resumed at review. One patch survived. The reviewer held it for analysis. | [Short restart](src/sample-restart.json#L64-L92) |
| Check | SonarQube passed the proposal separately on December 18. The owner decides whether to merge. | [Candidate 1c40191](https://github.com/0xshobha/raisha/runs/155236232531) · [Current main](https://sonarcloud.io/summary/overall?id=0xshobha_raisha&branch=main) |
| Audit | Omega reviewed 29 batches over seven hours. The original missed 8,698 of 8,700 inputs. The proposal missed zero. | [Full log](runs/verified/8b5fb3686288f6ed.jsonl) |

**Replay offline with Node 24** from the repository root, without credentials or an install.

```sh
node runs/verify.mjs
node runs/verify-night.mjs
```

The default replay covers December 20 from 12:11:10 to 19:11:15 UTC. Each of its 29 batches checked the same candidate analysis. The earlier audit ran from December 18 at 19:24:33 to December 19 at 02:24:36 UTC, 2026. The investigator retried once in batch 24. The audit tested the saved patch. It granted no cloud approval. The replay checks the log fingerprint, sequence and measurements. It cannot independently authenticate model calls or human absence.

With a copy of `review.html`, open it directly in a browser. The saved sample includes the diff, measurements, audio and transcript. No login or worker is needed. To create the file from the included record, run `pnpm build:site` after installing dependencies and open `showcase/dist/review.html`.

[How Omega and Tirion repaired two links that could show the wrong patch](runs/review-links.md)

## Two incidents from Raisha itself

[Follow a separate live SonarQube finding through Omega, Tirion and the form regression](runs/issue-form.md).

**A failed quality gate.** [The December 17 check on fb96b5c](https://github.com/0xshobha/raisha/runs/154481752578) failed. [The check on f61cbb6](https://github.com/0xshobha/raisha/runs/154487063292) passed after [two commits](https://github.com/0xshobha/raisha/compare/fb96b5c...f61cbb6). Select **CI failures → Compare live records** to read both checks directly from GitHub. They cover different code. This comparison neither diagnoses a flaky test nor approves current main.

**A missing explanation.** An interrupted audit stopped after 18 reviews. The parser returned a generic error when a 35.39-minute gap preceded the interruption marker. Both versions rejected the run. [The correction](src/sample-incident.json) explains why only 5,400 inputs counted. This failed run is separate from the completed seven-hour audit.

With full Git history, Node 24, Linux, Bubblewrap and dependencies installed, run `node runs/verify-incident.ts`. The command reads two pinned versions of the TypeScript parser from Git and runs each in an isolated, read-only directory. The public reproduction uses a two-event fixture with the recorded timestamps. The reported counts come from a separate local replay against the original private log. This is a historical comparison of an existing fix. No agent writes code during replay.

## Check your own bug report

Run `pnpm build:site` and `pnpm serve:site`, then open [the local website](http://127.0.0.1:47895/). Paste a public GitHub issue URL to check for steps, expected and actual results, and environment details. Download the checklist as JSON. A missing heading can mean the author described the behavior in prose.

Your browser reads the issue directly from GitHub without credentials. If GitHub is unavailable, choose **Paste text** to check a draft locally. Include one Markdown table with columns `Input`, `Expected` and `Actual` for a conversion check. The checker reserves the final row and offers a Node test only when a unique rule fits. It never runs repository code, posts a comment or starts an overnight job.

## Four ways to check a release

Open [hosted workflows](https://raisha.onrender.com/#workflows) or [run them locally](http://127.0.0.1:47895/#workflows).

| Question | What to try |
|---|---|
| Did the patch fix the bug? | Compare all seven delivery cases and inspect the recorded diff. |
| Did a rerun hide a failure? | Paste CI rows as `revision,test,attempt,pass` or `revision,test,attempt,fail`. A pass on another revision stays separate. Export the grouped report. |
| Was the patch written twice? | Inspect the recorded restart. Simulate an extra write to see why review would stop. The original trace stays intact. |
| Which revision passed SonarQube? | Check the latest analyzed main SHA, gate conditions and project metrics. Missing coverage stays unreported. A failed refresh clears the result. |

CI rows stay in the browser. The site caches the public SonarQube analysis for up to 30 seconds. Your browser checks the GitHub main commit separately. A mismatch or unavailable commit leaves the release on hold. These checks do not start a worker or approve a release.

## Check your own numbers

After `pnpm install --frozen-lockfile` and `pnpm build:site`, run `pnpm serve:site` with Node 24. Open [Your data](http://127.0.0.1:47895/#contract). Enter 3–50 rows of nonnegative integers in the order `input,expected,observed`. The last row tests the proposed rule. When several rules fit, try the suggested boundary input.

The service checks 16 conversion rules without a model or credentials. It processes up to 2 KB per request in memory. Use public examples only. Download the test and run `node conversion.test.mjs --original` to replay the observations, then `node conversion.test.mjs` to test the formula. It never runs uploaded code.

Try **API retries** to reproduce a two-millisecond delay where the scheduler needs two seconds. **Billing** asks for a rounding decision. **Pagination** rejects a formula that drops the first page for an empty list. These are synthetic checks. Only the delivery review has an associated Omega and Tirion recording of events.

In a private bot chat with replies enabled, send `!example retry`, `!example billing`, `!example pages` or `!example delivery` individually. The bot checks the selected example and attaches its prerecorded ElevenLabs briefing. Ordinary task summaries still use local speech. No private message goes to ElevenLabs. If several examples arrive in one poll, the last one wins. Other task commands in that poll take priority for audio.

For hosting, set `PORT` on the isolated service and start `node service/server.ts`. Only the built showcase and the numeric checker belong on the public host. Keep the personal server, its files and provider keys on your machine.

![Command center with the recorded sample and an idle, isolated worker](docs/command-center.jpg)

## How a repair works

```mermaid
flowchart TD
  A[Freeze the module and measure the baseline] --> B[Omega investigator]
  B --> C{Repair permitted and needed?}
  C -->|Yes| D[Tirion edits an isolated copy]
  D --> E[Check the diff and run the regression on both versions]
  E -->|Optional single correction| D
  E --> F[Omega reviewer]
  C -->|No| F
  F --> G{Local proof and exact patch gate passed?}
  G -->|Missing or failed| H[Hold the patch]
  G -->|Yes| I[Ready for human review]
  H --> J[Written and spoken briefing]
  I --> J
  F -.->|Read only| J
  classDef hold fill:#ffe6b8,color:#472907,stroke:#9b5f16
  class H hold
```

Omega checkpoints the workflow. In the [short restart test](runs/restart.md), the worker resumed at review with the same patch. The [earlier overnight audit](runs/verified/8ac33d6dbd9cfda0.jsonl) ran separately. The [historical main check](https://github.com/0xshobha/raisha/commit/03ad8998e44d9489efa24bd7fdb1f48e0702ca5c) covers only that revision. Check [SonarQube](https://sonarcloud.io/summary/overall?id=0xshobha_raisha&branch=main) against the exact main SHA you are reviewing.

## Run locally

Use Linux, Node 24 and pnpm 10. Raisha runs `git`, `diff`, `bwrap` and `ffmpeg` from `/usr/bin`. Use GNU diff, enable user namespaces for Bubblewrap and install FFmpeg with the `flite` filter and `libopus`. Run from the checkout root.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm check
pnpm test
pnpm build
pnpm start
```

Open [the local app](http://127.0.0.1:4173), choose **New shift**, keep **Sample checks · no AI** selected and start. The authored sample should show five failing cases and two passing cases. This path uses no model. The server binds to loopback and loads the built files into memory at startup. Restart it after rebuilding the UI. Use it on a trusted single-user machine.

For agent runs, supply a Gemini credential through your environment or secret manager. Install [Tirion](https://www.tirioncode.com/) for repair mode. Development used Tirion 0.5.0.983. The example configuration contains no credential.

```sh
tirion doctor --linux-sandbox
export TIRION_SETTINGS_PATH="$PWD/tirion.example.toml"
export TIRION_GOOGLE_KEY="${GEMINI_API_KEY:?Set GEMINI_API_KEY outside the checkout}"
export TIRION_BUILD_PROVIDER_PROFILE=google
export TIRION_BUILD_BASE_MODEL=gemini-2.5-flash
pnpm start
```

Choose **Investigate** for an Omega review or **Propose a fix** for a local proposal. Both send the question, contract and measurements to the configured model. Tirion runs in a temporary Linux environment. Its project directory contains only the candidate copy, with an empty home and the included Google configuration. The provider needs network access. Tests run separately without a network. Provider usage may incur charges. Use only small, trusted, authorized inputs without secrets.

## Check a SonarQube finding

Set `SONAR_PROJECT_KEY` for the repository that owns the tracked module. The local base must match the latest analysis on main. Run `pnpm shift findings` to rank open bugs and code smells in that file by severity and line. The first page covers up to 100 results. A changed analysis stops selection.

Use `pnpm shift finding <key> local` to measure the contract without a model. Replace `local` with `inspect` for Omega or `repair` to permit Tirion. Only the rule, line and finding identifier enter the question. A finding alone cannot authorize an edit. The original must fail a documented case. Confirm closure separately after a new analysis.

**Pause before verification** requests a stop at a safe boundary before the first edit. Resume continues from saved work. Use **Switch to read only** to withdraw edit permission before repair starts. For a different objective, start a follow-up with a new permission decision.

## Optional personal workspace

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

Use the [systemd user service](ops/raisha.service) on Linux for crash recovery and startup. Build first, then adapt its working directory and PATH for your checkout and Node 24. Stop any foreground server on the same port. Keep secrets out of the unit. It works without a model key.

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

## Repair boundaries

**Switch to read only** withdraws repair permission before Tirion starts. Each repair may touch the configured module and add one regression test. Raisha checks the file list and diff, runs the test against the original, runs all tests on the proposal and compares measured outputs with the contract. Test processes run inside a read-only Bubblewrap mount without inherited credentials or network access. This is for trusted modules, not arbitrary hostile code.

A failed, missing or stale SonarQube result keeps the proposal on hold. **Keep for review** and **Set aside** record a local owner decision. Nothing automatically edits the checkout, publishes a branch or merges a change. The spoken briefing uses measurements and gate records. Model notes are separate and fallible.

### Allow one corrective attempt

By default a repair requests one proposal. To authorize a second Tirion call if the first proposal fails local checks, put `--correct-once` immediately after `repair` in either CLI command.

```sh
pnpm shift run repair --correct-once 'Correct the documented travel time. Leave the legacy client alone.'
pnpm shift issue 42 repair --correct-once 'Correct the documented travel time.'
```

This can incur additional model charges. Each Tirion call has a 180-second timeout and a limit of ten model requests. The correction receives regression outcomes and up to five measured mismatches. It works in a new copy. A regression that already failed on the original must remain unchanged. Both proposals stay local. The activity log records their fingerprints. A second failure stays on hold. Missing provider confirmation, a scope violation or a crash during the correction requires inspection. Resuming cannot automatically repeat that call. Cloud failures do not authorize another repair.

## Start from a GitHub issue

On Linux, sign in to GitHub CLI as the owner of the target repository. Raisha uses `/usr/bin/gh` with its existing credential store. If you use a fine-grained token, limit it to the selected repository and read-only Issues access. Keep it outside the checkout. The target folder must belong to the Git checkout with that GitHub origin.

```sh
pnpm shift issues
pnpm shift issue 42 local 'Check the travel time against the documented units'
```

The first command reports the REST allowance and lists open issues from the first 30 results, excluding pull requests. Replace 42 with an open issue number. Read the issue yourself and supply a brief that the target contract can test. Raisha validates the owner, repository, number and open state, then saves the link and a label category with the shift. Issue text and comments stay out of the model prompt. The same command accepts `inspect` or `repair` instead of `local` with the model and permission requirements above. GitHub access is read-only. This does not post a comment, push a branch or open a pull request.

Use `pnpm shift triage` to check up to five pages of open issues within the reported REST allowance. A true `pageMayHaveMore` means the scan stopped on a full page. Pull requests count toward the page size but stay out of the queue.

The queue places blocked issues last. Within each group it sorts by priority label (P0 through P3, then unmarked), bugs first at equal priority, then issue number. Matching titles after Unicode, case and whitespace normalization flag possible duplicates for human review. No title or body is printed. Each issue includes the latest linked shift among the 30 most recent local runs and whether its contract still matches. Review the link before starting work. Triage never starts a repair or changes labels.

### Request a draft pull request

Only use this for a GitHub issue mission after an owner has chosen **Keep for review**. The candidate must already exist on an approved `raisha/<name>` branch. This command sends a draft to GitHub and requires an explicit repository and commit confirmation.

```sh
pnpm shift draft <shift-id> <full-sha> raisha/<name> --approve-draft=<owner>/<repo>@<full-sha>
```

Raisha checks the candidate files, regression, exact SonarQube analysis, GitHub owner, issue, open drafts and both branch tips. It never pushes a branch or merges a pull request. If the response is uncertain, inspect GitHub before retrying. This path has been tested with controlled GitHub responses only.

## Review a result

The overview compares the original with the proposal. Use **Changes** to search both files, hide context, copy the fingerprint or save a diff. **Checks** filters failures and repairs, sorts inputs and exports the full measurement table as CSV. **Activity** separates agent handoffs, recovery and owner decisions.

Play or download the local briefing, change playback speed and seek using the keyboard. Ask about a measured value, the gate, a restart or the legacy client to get a written and spoken answer. These answers use a small set of question types and saved facts. They cannot execute commands or grant permissions.

Use the sidebar to find a recent shift, pin it, archive it or restore it. The web history shows the 30 most recent runs. Use the CLI with a known ID for older records. Shift titles, issue references and private notes stay outside the Markdown export. An issue link is a reference only. Follow-ups start a new assignment and require a matching source snapshot. A changed input or proposal blocks an owner decision.

Open **Overnight audit** for completed inputs and misses by time range. The display reads the worker log independently and counts a batch after its review finishes. A malformed line after a valid start or extra data after the finish marks that run interrupted. If an agent step fails, the audit and morning briefing name the stage. A matching local checkpoint can supply the daily model quota retry time in India. This is a provider estimate. The private error stays out of the report. Completion describes the recorded workflow. Use the offline replay below to reproduce the measurements. **Workspace** lists local prerequisites without reading credential values back to the browser.

## Share a saved review

After building the web app, select a completed repair of the included sample with a confirmed regression. Save a new file outside the checkout.

```sh
pnpm shift export <shift-id> ../review.html
```

The command compares the saved patch with the files, repeats the measurements and reruns the regression. The HTML contains the full sample diff, audio, numeric results, decision and event times. Inspect the diff before sharing. The original request, issue link, owner notes, provider commentary, session identifiers and raw test logs stay local. The shift ID and Git revision remain visible.

Open the file in a browser to play the briefing, ask written questions, inspect changes and export the cases. The page has no worker access. Its cloud status is a snapshot from the shift. Regenerate it after a new review. Use a new filename each time.

## Interrupt and recover

With Node 24, Linux, Bubblewrap and the locked dependencies installed, run `pnpm demo:restart`. It uses the real Omega runner, a fixture model and a saved patch. No credentials are needed. It interrupts a disposable process at the review checkpoint and starts a second process. The command checks the two PIDs, shared workflow lineage, patch hash, one write, one resume and seven passes. It removes its temporary workspace when done.

For a separate live repair use `pnpm demo:restart --live` with Tirion and model access configured. Provider calls can incur charges. A checkpointed reviewer may retry a broken stream or a failed network read twice. This does not repeat verification or patch generation. [Inspect the live drill](runs/receipts/restart-dec20.jsonl).

### Recover an existing shift

On startup the server checks the 30 most recent shifts and handles at most one interrupted web assignment. It can finish a local check once within an hour of creation if the source and snapshot still match. It reuses saved measurements and leaves an unfinished cloud gate pending. It holds an uncertain edit for inspection without calling Tirion again. CLI runs, older records without a web marker and model calls need manual recovery.

```sh
node --import tsx src/cli.ts run repair "Correct the documented time estimate. Leave the legacy client alone."
```

The first output line includes the shift ID. In a second terminal inspect `.raisha/<id>/checkpoint.json`. Once verification is complete and `nextNodeIds` contains `review`, kill the worker process with `kill -KILL <node-pid>`. Then run the following with the original ID.

```sh
pnpm shift resume <id>
pnpm shift show <id>
```

Compare the patch SHA-256 and count the `intent`, `patch` and `after` events. Each should appear once. Omega resumes at the saved step. An interrupted model call may repeat. An uncertain write stays on hold for inspection. A process lock prevents two workers from starting the same shift. A failed provider step can be retried from its last safe checkpoint. See the [record of a real restart](runs/restart.md).

## Run six maintenance checks

`pnpm shift maintain plan.json ../review-01` runs six read-only tools through Omega. It writes a private morning report, one result per tool, the checkpoint and the journal. Open `../review-01/morning.md` first. Use a new output directory for each run. A failed check or missing evidence means HOLD (exit 2). An invalid plan or incomplete run exits 1. Exit 0 means the report is ready for a human. Nothing installs, posts, pushes or merges automatically.

Use a trusted Raisha checkout with its locked dependencies, Node 24 and Bubblewrap. Put the plan outside version control. For example, use an absolute path in place of `plan.json`. Review the candidate installation separately and point to its real `node_modules` directory. The runner reads the selected Git objects and mounts only the selected sources and dependencies read-only in network-isolated test processes. Use only trusted source revisions and package trees. Other repositories and arbitrary shell commands are unsupported.

Example plan for the December 20 merge, with one synthetic draft and a separately prepared Omega 1.8.3 installation.

```json
{
  "revision": "0ce88bb35b33695526c6e9fea9f6ccc2c434aa89",
  "previous": "adf15ddb423bf7f9ba00b6a29c74a623c5b1e5d5",
  "candidateModules": "../omega-trial/node_modules",
  "attempts": 3,
  "issues": [{"text":"Steps to reproduce: request a retry\nExpected: 2000 ms\nActual: 2 ms"}],
  "audit": "runs/verified/8ac33d6dbd9cfda0.jsonl"
}
```

The issue form regression and SonarQube main analysis must match the selected source. The dependency comparison runs the same recovery test against both installations. Repeated link tests flag inconsistent outcomes. The issue desk groups exact duplicate drafts and identifies missing details. You can give it a public issue URL in a `github` field instead of `text`. It keeps the question local. The audit reader checks recorded timing and counts. Use `verify-audit` for an independent replay. The documentation check compares added and removed package scripts against README commands.

The tests use controlled provider responses. Only the public SonarQube lookup and optional GitHub URLs require network access. No model runs here. The report applies to the recorded inputs only. Rerun after changes.

## Compare a candidate with SonarQube

Run `pnpm demo:gate` to reproduce the [two checks](runs/morning-report.md) without a model. It needs network access to public GitHub checks and the same Linux setup as the restart drill. The command fetches the exact candidate if missing. If that fails, use a full clone and run `git fetch --no-tags https://github.com/0xshobha/raisha.git 1c40191fb9104808e12ff47b1235a6e89405e882`. The command never checks out a branch. An unavailable check leaves the result on hold and exits with an error.

For your own completed repair, set `SONAR_PROJECT_KEY` and provide the exact candidate commit plus either an analyzed branch name or a public GitHub SonarCloud check URL. With Omega and model access configured, run

```sh
pnpm shift review-gate <id> <40-character-commit-sha> <branch-or-check-url>
```

The verification step repeats the regression, matches the saved patch and checks the revision. A branch lookup checks the latest analysis twice. A GitHub run must match the official SonarCloud app, project, check and full SHA. A historical pass only applies to that commit. The reviewer can withhold a recommendation. It cannot override a failed or missing check. The private `gate-*/report.json` next to the original shift contains the evidence and decision. This read-only review leaves the original hold, owner choice and branch unchanged. Use the separate `gate` command below to update a shift from a branch analysis.

## Overnight check

```sh
pnpm shift watch <completed-sample-repair-id>
```

To check the same candidate in every batch, append `<40-character-commit-sha> <branch-or-check-url>` to the watch command. Each review logs its own gate evidence. Without those arguments the isolated gate remains pending. The published December 18 log used the original untargeted mode.

Leave the host awake. A separate crew checks 29 disjoint batches of 300 integer inputs over seven hours. Every 15 minutes it checks the patch digest, measures the original, checks the candidate, requests the base gate if configured and records the review. The first batch runs immediately. If a model stream breaks mid-answer or a network request throws `TypeError: fetch failed`, Omega retries the affected audit agent at most twice with an eight-second backoff. This policy applies only to the investigator and reviewer. Older logs retain their one-retry limit. Extra calls can incur charges. A retry is logged and never repeats verification. A missing batch, unresolved provider failure or stopped process invalidates the run. Restart with a new log. The default workspace keeps raw audit logs in `runs/`. A custom `RAISHA_HOME` uses its own `runs/` subdirectory for new audits and reads only that location. Older logs remain in place. Raw JSON lines and private journals in `.raisha/` require review before sharing. A partial log proves only the elapsed work.

### Reproduce the measurements offline

From a Git checkout containing the logged base commit and its unchanged `sample/`, use a trusted copy of the proposed sample folder, including the regression test. Keep the original session filename.

```sh
pnpm shift verify-audit runs/<session>.jsonl .raisha/<shift-id>/candidate
```

This reads a snapshot of the log. It compares the sample tree and proposal fingerprint, repeats the regression in a sandbox and replays each reviewed range against both versions. It checks the miss counts and first mismatch examples. The output includes the log hash and elapsed time. When the log names a candidate, keep that commit and its parent in the local Git object store. Replay checks the parent, changed files, saved patch, contract results, check times and reviewer decisions. The optional `gateRecord` summarizes what the log says. A repeated read of one GitHub check is still one analysis. Replay makes no cloud requests and grants no release approval. No provider credentials or owner database are needed.

Exit 0 requires a completed seven-hour record and zero candidate misses. Exit 2 means the reviewed portion matched but the run is still incomplete. Exit 1 indicates a mismatch, interruption, remaining candidate misses or a failed check. A replay checks consistency. It cannot authenticate the timestamps, prove who ran the agents or confirm a cloud decision.

For a recording, save a standalone report to a fresh private file. Use silent mode to keep the command banner out of the HTML.

```sh
(umask 077; set -C; pnpm --silent shift verify-audit runs/<session>.jsonl .raisha/<shift-id>/candidate --html > ~/raisha-replay.html)
```

The same exit codes apply. An incomplete replay produces a labeled snapshot. The report shows UTC review times, input ranges, counts and fingerprints. It omits model replies and needs no network connection. Keep the original log for independent verification.

## Own inputs and cloud checks

Set `RAISHA_TARGET` to a flat directory with a `contract.md`, `cases.json`, a self-contained ES module and a Node test. Follow [the example](sample/cases.json). Each case takes one finite number and expects one finite number. Use regular files up to 64 KiB each and reserve `regression.test.mjs` for Raisha. This version supports one module per assignment. The extended range audit is specific to the included delivery contract. Candidate checks also work for other supported modules in a tracked subdirectory. Keep the same `RAISHA_TARGET` when checking the proposal.

To move a reviewed proposal into Git, choose a new private file outside the checkout.

```sh
pnpm shift patch <id> ../proposal.patch
```

Raisha replays the local checks and builds a repository-root patch in a temporary Git index. It verifies that applying the exported file reproduces exactly the proposed source and regression test. Your index, branch and working files stay untouched. The receipt lists the required base commit, the saved proposal hash and the exported file hash. The hashes differ because the web diff uses contract-relative paths. The patch contains source code. Inspect it before sharing.

In a separate clean checkout at the reported base, run `git apply --check /path/to/proposal.patch` from the repository root. Review the changes before applying or committing them. This export does not check SonarQube or change a held decision.

Run `pnpm test:coverage` on Linux after installing dependencies. The command runs the Node tests with two workers and writes `coverage/lcov.info` and an HTML report. Browser checks are separate.

[Raisha quality](.github/workflows/quality.yml) tests the pull request head or main commit and saves the LCOV file under that SHA. On this repository, a separate job can send that report to SonarQube Cloud. It uses a short-lived GitHub OIDC token and skips fork pull requests.

For maintainers, verify the test job first. Enable [secretless analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/ci-based-analysis/secretless-analysis/) in the Sonar organization, turn off automatic analysis for Raisha and set the GitHub Actions variable `RAISHA_SONAR_CI` to `true`. Confirm the same SHA and imported coverage in SonarQube. A local report alone cannot establish the cloud gate.

Set `SONAR_PROJECT_KEY` to the key of the project you are reviewing. For [this repository](https://sonarcloud.io/project/overview?id=0xshobha_raisha), use `0xshobha_raisha`. If authentication is required, supply `SONAR_TOKEN` outside the checkout. The base check compares the latest main analysis with the recorded source revision. A green base does not approve a patch. Use a direct child of the recorded base commit with exactly the proposed module and new regression test. Run `preflight` on that local commit to reproduce the results without contacting SonarQube. Once the branch has been analyzed, run `gate` with the same revision.

```sh
pnpm shift preflight <id> <40-character-commit-sha>
pnpm shift gate <id> <40-character-commit-sha> <branch>
```

Both commands check the parent, changed paths, regular file modes, every original and proposed file, and the patch hash. They rerun measurements and the regression in the sandbox. A successful preflight leaves the cloud decision unchanged. The CLI does not upload code or create a project.

## Optional private delivery

After explicit recipient approval, configure either `TELEGRAM_BOT_TOKEN` and positive `TELEGRAM_CHAT_ID`, or `SLACK_BOT_TOKEN` and a direct-message `SLACK_CHANNEL_ID`. The following commands send a release briefing, independently of personal reminder alerts.

```sh
pnpm shift deliver <id> telegram --send
pnpm shift deliver <id> slack --send
```

Telegram receives the recorded voice briefing and caption. Slack receives a text report. Both include the shift ID. A delivery intent is saved before transmission. Repeated commands return the confirmed receipt or require manual reconciliation if the result is uncertain. Receipts bind the original recipient and report. A changed recipient or report requires separate review. The tests exercise simulated provider responses. Release delivery is separate from the private agenda replies above.

## Credits

The [first repair implementation](https://github.com/0xshobha/raisha/commit/1c1aa98be56d3b4ca82206bd2649937ff13bcfa6) matches Tirion’s recorded file write byte for byte. That turn reached its request limit. Subsequent revisions changed the sandbox and checks.

Built by Shobha Vashishtha. [Tirion](https://www.tirioncode.com/) was the primary coding tool for the worker, gate checks, UI and adapters. Codex assisted with planning, integrations, corrections, tests, documentation and review, and implemented the command center, sample site and finding intake. [Future AGI Omega](https://github.com/future-agi/omega) coordinates the investigator and reviewer with a verification tool and runs the separate personal planner. Gemini powers the investigator and reviewer and was used with Tirion. FFmpeg and Flite synthesize local speech. Inter and JetBrains Mono are served locally through Fontsource under their respective Open Font Licenses. Lucide supplies the interface icons. This project is licensed under [MIT](LICENSE).
