# Morning report · 20 December 2026

**One patch needs your review. Nothing was merged.**

A customer would have seen **1,800 minutes for a 30-minute trip**. The delivery app displayed seconds as minutes. Tirion’s [proposal](proposal/estimate.mjs) converts seconds to minutes and rounds up. We left the legacy client alone because nobody had documented its unit.

| What changed | Original | Proposal |
| --- | ---: | ---: |
| 300 seconds on the clock | 300 min | 5 min |
| Contract checks passed | 2 of 7 | 7 of 7 |
| Wrong answers across 8,700 synthetic inputs | 8,698 | 0 |

**Your next step** · [Inspect the exact change at `1c40191`](https://github.com/0xshobha/raisha/commit/1c40191fb9104808e12ff47b1235a6e89405e882). Confirm that even a fraction of a minute should round up. The [regression](proposal/regression.test.mjs) checks that 90 seconds becomes two minutes. If the commit changes, request a fresh analysis.

[Seven-hour run](#the-same-patch-seven-hours-later) · [Why the first decision was HOLD](#which-green-check-can-we-use) · [Recovery record](receipts/restart-dec20.jsonl) · [Reproduce locally](#check-the-record-locally)

## The same patch, seven hours later

On December 20, [Raisha 0ce88bb](https://github.com/0xshobha/raisha/commit/0ce88bb35b33695526c6e9fea9f6ccc2c434aa89) checked that saved patch from 12:11:10 to 19:11:15 UTC. This was a separate run from the restart drill and the earlier overnight audit.

The [first batch](verified/8b5fb3686288f6ed.jsonl#L1-L15) and [last batch](verified/8b5fb3686288f6ed.jsonl#L394-L408) show the same patch and check. All 29 base checks remained pending. All 29 candidate lookups matched [one SonarQube analysis](https://github.com/0xshobha/raisha/runs/155236232531) completed on December 18. Omega referred each batch for human review. No new patch was generated and nothing merged.

The original returned the wrong duration for 8,698 of 8,700 synthetic inputs. It got zero and one right. The proposal missed none. Those are repeated measurements of a single bug. The [second investigation](verified/8b5fb3686288f6ed.jsonl#L22-L23) guessed at rounding. The measurement showed that 300 seconds came back as 300 minutes.

Each group of 300 inputs exercised the same saved change. The timestamps show a continuous record, but cannot establish who was present.

## Which green check can we use?

On December 20 we gave Omega two SonarQube results in separate reviews of this saved proposal. Each review verified the Git parent, changed files, patch fingerprint and regression before reading the check. Times are UTC.

| Check supplied | Omega decision | Evidence |
|---|---|---|
| [Main adf15dd](https://github.com/0xshobha/raisha/runs/156155682141) | **HOLD**. The result belongs to a different commit. | [10:01 recheck](receipts/different-commit.json) |
| [Proposal 1c40191](https://github.com/0xshobha/raisha/runs/155236232531) | **Human review**. The commit matches. | [09:57 recheck](receipts/same-commit.json) |

The two rows are a comparison. They did not happen in the original run. The Dec 17 [restart](../src/sample-restart.json#L64-L92) ended on hold. The candidate check finished Dec 18 at 15:17:01, before the separate overnight run began.

## A second live restart on December 20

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
