# A passing check pointed readers to a moving patch

The [SonarQube result](https://github.com/0xshobha/raisha/runs/155236232531) covers [one commit](https://github.com/0xshobha/raisha/commit/1c40191fb9104808e12ff47b1235a6e89405e882). Our two review screens linked to the current pull request. When the branch changed, readers could see a different diff beside the old pass.

## Repair record · December 20, 2026 UTC

We reproduced this on the [submitted React source](https://github.com/0xshobha/raisha/tree/0f0f476a87ce26f0b4733ab78a1b80d0dc988ced). A maintainer specified the two allowed replacements and supplied the regression. A supervised local runner called [Raisha's Omega workflow](../src/workflow.ts) and its [Tirion adapter](../src/repair.ts). No live application was modified during the run.

| Time | Observation |
|---|---|
| 09:03:37 | SonarQube was unreachable. The preflight stopped before any write. |
| 09:05:22 | Analysis a44bb1fc-68a9-4ec2-bbef-1668ffdc0d0d passed for the base. Both rendered link assertions failed. Omega received the mismatch. |
| 09:05:23–42 | The verification step called Tirion separately on each isolated component. Only the two expected edits were accepted. |
| 09:05:43 | Both rendered components linked to the checked commit. Neither linked to the moving draft. |
| 09:05:45 | Omega finished review and called for a separate analysis. Its unrelated comment about units did not inform this decision. |

Omega run `workflow_run_35c25ffa-2719-46a5-ad98-963ab8aeb31f`. The reviewer had no write or merge tool. In regular shifts, [first edits](../src/engine.ts) and [bounded corrections](../src/correction.ts) both use Tirion. Repository protection is a separate control. Inspect [current main rules](https://github.com/0xshobha/raisha/rules?ref=refs%2Fheads%2Fmain) before relying on them.

## Check the result

Run these commands on the repaired checkout with Node 24 and the locked dependencies. To reproduce the two failures, run the same test file on a separate copy of the source at 0f0f476. This replays the assertions without invoking a model.

```sh
pnpm exec tsx --test tests/evidence-links.test.ts
git show 8b4c3d64dd3fd3207c8d718eceda9f471bda2350:showcase/Night.tsx | sha256sum
git show 8b4c3d64dd3fd3207c8d718eceda9f471bda2350:src/SampleGate.tsx | sha256sum
```

These fingerprints cover [PR #2](https://github.com/0xshobha/raisha/pull/2) at the repaired revision. [PR #3](https://github.com/0xshobha/raisha/pull/3) added the separate verification tools. Later changes to the replay screen have different bytes.

```text
df5070fee475fe51458d881829fb9b259cefdf75509e6279d510ce9117a86580
8f55e780e5f5b31754fc02520559a73cbeb9d6e3c49e94412ea56e405c5c8cc6
```
