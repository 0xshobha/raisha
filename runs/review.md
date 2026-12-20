# Why a passing patch stayed on hold

This record describes the December 17 decision. On December 18 the [candidate check passed](https://github.com/0xshobha/raisha/runs/155236232531) on [commit 1c40191](https://github.com/0xshobha/raisha/commit/1c40191fb9104808e12ff47b1235a6e89405e882). The recorded run and audio remain unchanged.

**1,800 min observed → 30 min expected.** The delivery sample returned seconds unchanged. Its [only test](../sample/estimate.test.mjs) checked zero. The [new regression](proposal/regression.test.mjs) failed on the original and passed on the proposal.

```diff
 export function estimateMinutes(eta) {
-  return eta;
+  return Math.ceil(eta / 60);
 }
```

[Original](../sample/estimate.mjs) · [Proposal](proposal/estimate.mjs) · [Contract](../sample/contract.md) · [Saved review](../src/sample-review.json)

| Seconds | Original minutes | Proposed minutes | Expected |
|---:|---:|---:|---:|
| 0 | 0 | 0 | 0 |
| 1 | 1 | 1 | 1 |
| 59 | 59 | 1 | 1 |
| 60 | 60 | 1 | 1 |
| 61 | 61 | 2 | 2 |
| **1,800** | **1,800** | **30** | **30** |
| 3,601 | 3,601 | 61 | 61 |

**Left unchanged** · The [legacy client](../sample/legacy.mjs) has no documented unit.

## What survived the crash?

The [supervisor record](../src/sample-restart.json) and [application events](../src/sample-review.json) share run `6f1cbc38f8171bd4` on base `f61cbb6`. Times below are UTC on December 17, 2026.

| Time | Evidence |
|---|---|
| 16:47:35.783 | Worker 1578437 started. |
| 16:47:38.132 | Verification requested an isolated repair. |
| 16:47:46.771 | Raisha saved one patch. |
| 16:47:47.144 | The supervisor killed the worker at the Omega review checkpoint. |
| 16:47:49.556 | The application recorded a resume. |
| 16:47:51.900 | Worker 1578884 finished with one patch, one resume and the same digest. |

Patch SHA-256 · `4296a49bd39be8ba95d761a7a827193a7cd5328ad5756b804e396d659b66b3f2`

**Original hold** · Seven local checks passed. At that time, the patch had no verified SonarQube analysis. The [historical main check](https://github.com/0xshobha/raisha/commit/03ad8998e44d9489efa24bd7fdb1f48e0702ca5c) covers a different revision.

## Reproduce the result offline

From the checkout root with Node 24, run `node runs/verify.mjs`. No dependency install, credentials or running server needed. The [verifier](verify.mjs) compares both modules with the pinned diff, runs the same test on both, checks all seven readings and matches the restart records. It stops on disagreement.

This replays a short synthetic case. It cannot certify provider usage, a new cloud gate or [six unattended hours](../README.md#overnight-check).
