# Morning report · 20 December 2026

**Review [commit 1c40191](https://github.com/0xshobha/raisha/commit/1c40191fb9104808e12ff47b1235a6e89405e882) only.** If the code changed, run a fresh check. Raisha did not merge this patch.

The delivery app showed 1,800 minutes for a 30-minute trip. The original missed five of seven cases. Tirion’s isolated patch passed all seven. The regression failed before and passed after the change. We left the legacy client alone because its unit was undocumented.

## Which green check can we use?

On December 20 we gave Omega two SonarQube results in separate reviews of this saved proposal. Each review verified the Git parent, changed files, patch fingerprint and regression before reading the check. Times are UTC.

| Check supplied | Omega decision | Evidence |
|---|---|---|
| [Main adf15dd](https://github.com/0xshobha/raisha/runs/156155682141) | **HOLD**. The result belongs to a different commit. | [10:01 recheck](receipts/different-commit.json) |
| [Proposal 1c40191](https://github.com/0xshobha/raisha/runs/155236232531) | **Human review**. The commit matches. | [09:57 recheck](receipts/same-commit.json) |

The two rows are a comparison. They did not happen in the original run. The Dec 17 [restart](../src/sample-restart.json#L64-L92) ended on hold. The candidate check finished Dec 18 at 15:17:01, before the separate overnight run began.

## Seven hours on one patch

Dec 18 at 19:24:33 through Dec 19 at 02:24:36. The [record](verified/8ac33d6dbd9cfda0.jsonl) contains 29 reviews of 300 synthetic inputs each. The original got only zero and one right. The proposal missed zero of 8,700 inputs. The investigator retried once in batch 24.

All 29 candidate gates were pending by design. Of the base checks, 28 saw another revision and one could not reach SonarQube. The replay checks the numbers and timing. It cannot establish that nobody intervened.

## A second live restart on December 20

We interrupted the worker just before the reviewer request. Process 317413 resumed the same Omega workflow as process 313379. One Tirion patch survived with the same fingerprint and seven passing local checks. [Compare the three records](receipts/restart-dec20.jsonl). This new patch stayed on hold. Neither result in the table covers it. A separate earlier attempt failed during review and is excluded.

## Where this mattered in Raisha

Two React screens linked to a moving draft beside a fixed analysis. A maintainer supplied the failing tests and scoped the edits. Omega called Tirion to pin both links to the analyzed commit. Both tests passed. [Read the repair record](review-links.md), [inspect the separate PR check](https://github.com/0xshobha/raisha/runs/156154514080) or [review the merged change](https://github.com/0xshobha/raisha/pull/2).
