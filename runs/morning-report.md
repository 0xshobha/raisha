# Morning report · 20 December 2026

**[Review the change at `1c40191`](https://github.com/0xshobha/raisha/commit/1c40191fb9104808e12ff47b1235a6e89405e882). Leave the legacy client alone.**

In the delivery sample, the screen showed **300 minutes for a five-minute trip**. Tirion’s [change](proposal/estimate.mjs) converts seconds to minutes and rounds up, as the [contract](../sample/contract.md) requires. The [regression](proposal/regression.test.mjs) checks that 90 seconds displays as two minutes. The original passed two of seven checks. The proposal passed all seven.

**Send this question to the legacy owner** · “When your client sends 300, does it mean seconds or minutes? Could you share one example and the display you expect?” Wait for that answer before adapting the conversion.

### From the saved run

`pnpm handover` generates the following summary locally from the [December 20 record](verified/8b5fb3686288f6ed.jsonl) and saved patch. The last line comes from the sample contract. The replay uses the recorded checks and makes no cloud requests.

```text
Delivery review    2026-12-20 UTC    Run 8b5fb3686288f6ed
Review 1c40191 by hand. Nothing merged.

Wrong answers     8,698 before     0 after
8,700 synthetic inputs in 29 batches over 07:00:05
29 reads of one recorded SonarQube pass.
If the commit changes, request a new check.

Legacy client unchanged. Ask its owner which unit it sends.
```

[Seven-hour run](#the-same-patch-seven-hours-later) · [Compare decisions](#which-green-check-can-we-use) · [Filmed restart](receipts/restart-filmed.jsonl) · [Reproduce locally](#check-the-record-locally)

## The same patch, seven hours later

On December 20, [Raisha 0ce88bb](https://github.com/0xshobha/raisha/commit/0ce88bb35b33695526c6e9fea9f6ccc2c434aa89) checked that saved patch from 12:11:10 to 19:11:15 UTC. This was a separate run from the restart drill and the earlier overnight audit.

The [first batch](verified/8b5fb3686288f6ed.jsonl#L1-L15) and [last batch](verified/8b5fb3686288f6ed.jsonl#L394-L408) show the same patch and check. All 29 base checks remained pending. All 29 candidate lookups matched [one SonarQube analysis](https://github.com/0xshobha/raisha/runs/155236232531) completed on December 18. Omega referred each batch for human review. No new patch was generated and nothing merged.

The original returned the wrong duration for 8,698 of 8,700 synthetic inputs. It got zero and one right. The proposal missed none. Those are repeated measurements of a single bug. The [second investigation](verified/8b5fb3686288f6ed.jsonl#L22-L23) guessed at rounding. The measurement showed that 300 seconds came back as 300 minutes.

The scheduler woke roughly every 15 minutes to test the next 300 inputs, read the gate and ask Omega for a decision. Most of the seven hours was waiting between batches. The 29 intervals from Omega’s input start to the recorded review sum to about 173 seconds by the log’s elapsed clock. That excludes the baseline and scheduled waits. The record cannot establish who was present.

## Which green check can we use?

On December 20 we gave Omega two SonarQube results in separate reviews of this saved proposal. Each review verified the Git parent, changed files, patch fingerprint and regression before reading the check. Times are UTC.

| Check supplied | Omega decision | Evidence |
|---|---|---|
| [Main adf15dd](https://github.com/0xshobha/raisha/runs/156155682141) | **HOLD**. The result belongs to a different commit. | [10:01 recheck](receipts/different-commit.json) |
| [Proposal 1c40191](https://github.com/0xshobha/raisha/runs/155236232531) | **Human review**. The commit matches. | [09:57 recheck](receipts/same-commit.json) |

The two rows are a comparison. They did not happen in the original run. The Dec 17 [restart](../src/sample-restart.json#L64-L92) ended on hold. The candidate check finished Dec 18 at 15:17:01, before the separate overnight run began.

## Which restart is in the video?

At **1:54**, the [filmed run](receipts/restart-filmed.jsonl) shows worker `408670` killed at the review checkpoint at 11:34:13 UTC on December 20. Worker `409104` resumed the same workflow, `3c36d9c05d93087b`. Compare the two hash fields starting with `038ee634`. One patch, seven passing checks and one completed review. **HOLD** remained in effect. This patch has no matching cloud check.

The first checkpoint sequence and original voice brief are from the [December 17 example](../src/sample-restart.json). The seven-hour log covers a separate saved proposal.

### Earlier drill on December 20

We interrupted the worker just before the reviewer request. Process 317413 resumed the same Omega workflow as process 313379. One Tirion patch survived with the same fingerprint and seven passing local checks. [Compare the three records](receipts/restart-dec20.jsonl). This new patch stayed on hold. Neither result in the table covers it. A separate earlier attempt failed during review and is excluded.

## Where this mattered in Raisha

Two React screens showed a passing check beside a link to a moving draft. A maintainer scoped the edit and supplied the tests. Omega called Tirion to pin both links to the analyzed commit. Both tests failed before the edit and passed after it.

[PR #2](https://github.com/0xshobha/raisha/pull/2) carried the [repair](review-links.md) and [its own check](https://github.com/0xshobha/raisha/runs/156154514080). [PR #3](https://github.com/0xshobha/raisha/pull/3) added verification tools. Its green result in the film covers that later revision.

<details>
<summary>Earlier experiment · December 18–19</summary>

Dec 18 at 19:24:33 through Dec 19 at 02:24:36. The [record](verified/8ac33d6dbd9cfda0.jsonl) contains 29 reviews of 300 synthetic inputs each. The original got only zero and one right. The proposal missed zero of 8,700 inputs. The investigator retried once in batch 24.

All 29 candidate gates were pending by design. Of the base checks, 28 saw another revision and one could not reach SonarQube. The replay checks the numbers and timing. It cannot establish that nobody intervened.

</details>

### Check the record locally

Start with `pnpm judge` after installing dependencies. It fetches the pinned proposal when missing and checks live GitHub results at the end. The manual replay below is offline and needs the Git objects first.

Use the [Linux setup](../README.md) and a full Git checkout containing the proposal and its parent. This reads the two saved proposal files from this repository. It runs the regression and both functions in the test sandbox. It also checks each recorded decision against the saved Git objects. The replay cannot establish who was present or authenticate the clock.

```sh
(
  set -eu
  scratch=$(mktemp -d)
  trap 'rm -rf -- "$scratch"' EXIT
  cp -R sample "$scratch/proposal"
  cp runs/proposal/estimate.mjs runs/proposal/regression.test.mjs "$scratch/proposal/"
  pnpm --silent shift verify-audit runs/verified/8b5fb3686288f6ed.jsonl "$scratch/proposal"
)
```

The log SHA-256 is `da62ae1f097b581b9b38673c8567091d8dd438ef5d9875aca862af5c8243892f`. The offline result reports recorded decisions under `gateRecord`. Use `pnpm demo:gate` separately for a live GitHub lookup.
