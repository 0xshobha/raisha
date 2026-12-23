# Raisha

Raisha tests a proposed fix overnight. In the morning, you get a [short report](runs/morning-report.md) showing what changed, which checks passed and what you still need to decide.

[Open the recorded review](https://raisha.onrender.com/review.html) · [Compare two checks](https://raisha.onrender.com/#decision) · [Bot screenshots](#private-bot-replies) · [How it works](#how-a-repair-works) · [Run locally](#run-locally)

You can [try your own examples](https://raisha.onrender.com/#workflows) without an account. Repair runs locally on [one trusted JavaScript module with a numerical contract](docs/trust.md). Raisha never merges a patch.

## Which commit passed?

A pull request can change while you're reading it. Raisha checks whether SonarQube analyzed the exact commit you're about to review. Here are two separate checks of the same [Tirion proposal](https://github.com/0xshobha/raisha/commit/1c40191fb9104808e12ff47b1235a6e89405e882). All seven local tests passed in both cases.

| SonarQube checked | Raisha's decision | Why |
|---|---|---|
| [Main at `adf15dd`](https://github.com/0xshobha/raisha/runs/156155682141) | [Hold](runs/receipts/different-commit.json) | The check passed on a different commit. |
| [Proposal `1c40191`](https://github.com/0xshobha/raisha/runs/155236232531) | [Human review](runs/receipts/same-commit.json) | The check covered the proposed change. |

![The same seven passing tests yield HOLD for adf15dd and HUMAN REVIEW for the matching commit 1c40191](docs/screenshots/commit-checks.png)

We found the same problem in Raisha's own interface. Two screens linked a passing check to a moving draft. A maintainer supplied the regression tests and scoped the repair. Omega called Tirion to pin both links to the analyzed commit. [Both tests failed before the edit and passed afterward.](runs/review-links.md)

## What the maintainer sees

In the delivery sample, a 30-minute trip showed up as **1,800 minutes**. The only existing test checked zero. Tirion changed the calculation to convert seconds to minutes and round up. The [new regression](runs/proposal/regression.test.mjs) caught the bug. The legacy client stayed untouched because its unit was undocumented.

> **Review `1c40191` by hand.** Ask the legacy owner which unit their client sends. [Read the report and inspect the change.](runs/morning-report.md)

![Recorded delivery review showing the original 1,800 minutes and the proposed 30 minutes](docs/raisha.jpg)

### What survived a restart?

In the [filmed restart at 1:54](runs/receipts/restart-filmed.jsonl), we stopped the worker at the review checkpoint. Process `409104` picked up where `408670` left off. The Omega workflow and patch hash stayed the same. The patch count stayed at one. This separate patch stayed on hold. The [earlier drill](runs/receipts/restart-dec20.jsonl) has different process IDs.

![Live restart at the review checkpoint. Workers 408670 and 409104 both show patch 038ee634036b4114 and a count of one](docs/screenshots/restart.png)

### What ran for seven hours?

On December 20, Omega reviewed **one saved proposal** in 29 batches of 300 synthetic inputs. The original calculation gave 8,698 wrong answers. The proposal gave zero. Each batch read the same SonarQube analysis. The [timestamped log](runs/verified/8b5fb3686288f6ed.jsonl) records the work and timing. It cannot prove who was present.

[![Morning handover generated from the saved run. Review 1c40191 by hand and ask the legacy owner which unit they send](docs/screenshots/handover.png)](runs/morning-report.md)

[Replay the night](https://raisha.onrender.com/#night) · [Replay the original restart](https://raisha.onrender.com/#recovery) · [Read the original hold decision](runs/review.md)

## Reproduce the decision

**Offline replay.** With Node 24, run these commands from the repository root. No dependencies or credentials are needed.

```sh
node runs/verify.mjs
node runs/verify-night.mjs
```

The first command checks the saved regression and restart record. The second replays December 20 and the [earlier December 18–19 run](runs/verified/8ac33d6dbd9cfda0.jsonl). Neither command starts a live repair.

**Restart drill with live GitHub checks.** Use Linux, Node 24, pnpm 10, Git, GNU diff, coreutils, FFmpeg and unprivileged Bubblewrap. See the [setup and coverage notes](docs/review.md).

```sh
git clone https://github.com/0xshobha/raisha.git
cd raisha
pnpm install --frozen-lockfile --ignore-scripts
pnpm judge
```

After the first run, `pnpm handover` regenerates the December 20 summary offline. It verifies the saved proposal and checks all 8,700 synthetic inputs. `pnpm judge` also compares that output with the published report.

`pnpm judge` interrupts a disposable Omega worker using a fixture model and saved patch. Expect a new process ID, one patch and 29 replayed reviews. It reads the two historical checks from GitHub and prints **HOLD** for `adf15dd` and **HUMAN REVIEW** for `1c40191`. It fetches the proposal if missing. An unavailable check stops verification. No model key is required.

[Run a live restart with your own provider](#interrupt-and-recover) · [Read the verification changes in PR #3](https://github.com/0xshobha/raisha/pull/3)

To share an offline copy of the sample, run `pnpm build:site` after installing dependencies. Open `showcase/dist/review.html` directly in a browser for the diff, measurements, audio and transcript.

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

Run `pnpm test:coverage` on Linux after installing dependencies. The command runs the Node tests with two workers, measures the release scripts as well as the application and writes `coverage/lcov.info` and an HTML report. Browser checks are separate.

[Raisha quality](.github/workflows/quality.yml) tests the pull request head or main commit and saves the LCOV file under that SHA. On this repository, a separate job can send that report to SonarQube Cloud. It uses a short-lived GitHub OIDC token and skips fork pull requests.

For maintainers, verify the test job first. Enable [secretless analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/ci-based-analysis/secretless-analysis/) in the Sonar organization, turn off automatic analysis for Raisha and set the GitHub Actions variable `RAISHA_SONAR_CI` to `true`. Confirm the same SHA and imported coverage in SonarQube. A local report alone cannot establish the cloud gate.

Set `SONAR_PROJECT_KEY` to the key of the project you are reviewing. For [this repository](https://sonarcloud.io/project/overview?id=0xshobha_raisha), use `0xshobha_raisha`. If authentication is required, supply `SONAR_TOKEN` outside the checkout. The base check compares the latest main analysis with the recorded source revision. A green base does not approve a patch. Use a direct child of the recorded base commit with exactly the proposed module and new regression test. Run `preflight` on that local commit to reproduce the results without contacting SonarQube. Once the branch has been analyzed, run `gate` with the same revision.

```sh
pnpm shift preflight <id> <40-character-commit-sha>
pnpm shift gate <id> <40-character-commit-sha> <branch>
```

Both commands check the parent, changed paths, regular file modes, every original and proposed file, and the patch hash. They rerun measurements and the regression in the sandbox. A successful preflight leaves the cloud decision unchanged. The CLI does not upload code or create a project.

## Optional workspace

[Personal planning, private connections, backups and report delivery](docs/personal.md) run separately from the public review.

### Private bot replies

These screenshots come from separate tests in paired chats. Each bot reported tasks from its own conversation. The [overnight release report](runs/morning-report.md) was generated locally. We left out chat lists and hid the Slack task ID.

**Telegram** · After saving one task, Raisha answered `!voice` with a four-second voice note. The text reply to `!brief` shows the same count.

![Telegram conversation with the voice note and text summary showing one open task, none due and none starred](docs/screenshots/telegram.png)

**Slack** · In response to `!voice plan`, Raisha suggested ten minutes for the oldest unscheduled task and attached the audio.

![Slack showing the command, Raisha’s ten-minute plan and the Raisha briefing audio file](docs/screenshots/slack.png)

**Discord** · Raisha recorded a confirmed DM reply. Discord displayed the briefing as an Ogg attachment.

![Discord connection in Raisha showing five-minute sync and a confirmed DM reply](docs/screenshots/discord-reply.jpg)

![Discord audio player for the 22.08 KB briefing.ogg attachment](docs/screenshots/discord-audio.png)

**Gmail** · The connection check reached the mailbox and starred list. That sync imported zero new tasks. Raisha reads recent starred subjects and skips bodies and attachments.

![Gmail access check with the last import count and sync controls](docs/screenshots/gmail-access.jpg)

[Set up private connections and choose which bots can reply](docs/personal.md#connect-private-sources)

## Credits

The [first repair implementation](https://github.com/0xshobha/raisha/commit/1c1aa98be56d3b4ca82206bd2649937ff13bcfa6) matches Tirion’s recorded file write byte for byte. That turn reached its request limit. Subsequent revisions changed the sandbox and checks.

Built by Shobha Vashishtha. [Tirion](https://www.tirioncode.com/) was the primary coding tool for the worker, gate checks, UI and adapters. Codex assisted with planning, integrations, corrections, tests, documentation and review, and implemented the command center, sample site and finding intake. [Future AGI Omega](https://github.com/future-agi/omega) coordinates the investigator and reviewer with a verification tool and runs the separate personal planner. Gemini powers the investigator and reviewer and was used with Tirion. FFmpeg and Flite synthesize local speech. Inter and JetBrains Mono are served locally through Fontsource under their respective Open Font Licenses. Lucide supplies the interface icons. This project is licensed under [MIT](LICENSE).
