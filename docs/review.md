# Five minutes with Raisha

**First minute.** Open the [recorded decision](../runs/review.md). A 1,800-second estimate displayed as 1,800 minutes. Seven checks passed after Tirion changed it to 30 minutes. The legacy client stayed untouched because its unit was unknown.

**Second minute.** Read the [restart record](../runs/restart.md). Compare the two worker IDs, review checkpoint and patch hash. One saved patch survived. The December 17 decision was HOLD because the candidate lacked its own analysis.

**Third minute.** Compare [the base check](https://github.com/0xshobha/raisha/runs/156155682141) and [the candidate check](https://github.com/0xshobha/raisha/runs/155236232531). The later comparison demonstrates the matching rule. Only the second check covers proposal `1c40191`. The maintainer decides whether to merge.

**Fourth minute.** Open [the overnight replay](https://raisha.onrender.com/#night). The December 20 run checked one saved patch against 8,700 synthetic inputs. The original missed 8,698. The proposal missed zero. Each of 29 reviews read the same candidate analysis. The retry in batch 24 belongs to the earlier December 18–19 experiment. These logs cannot prove human absence.

**Fifth minute.** Compare `sha` in [GitHub’s latest main commit](https://api.github.com/repos/0xshobha/raisha/commits/main) with `revision` in the [live quality API](https://raisha.onrender.com/api/quality). If they differ, the latest analysis cannot clear main. The snapshots below describe only the commits named in each section.

## Release on December 22, 2026

At [`58a3629`](https://github.com/0xshobha/raisha/commit/58a362960f585fb937c76dfc0f2d5a9b11ca9be9), [GitHub Actions](https://github.com/0xshobha/raisha/actions/runs/51094413854) passed 273 tests. The [SonarQube analysis for this commit](https://sonarcloud.io/api/qualitygates/project_status?analysisId=634241dd-d94e-4277-b903-a799c354ea6c) passed with 86.1% coverage on new code. The project measured 84.2% overall. The [delivery proposal](../runs/morning-report.md#which-green-check-can-we-use) has its own independent check.

## Coverage on December 21, 2026

This earlier snapshot covers [`aeeb36d`](https://github.com/0xshobha/raisha/commit/aeeb36dd9b1b1c13d5a596016846bbe480eb22ef).

| Source | Measure | Scope |
| --- | --- | --- |
| [GitHub Actions test job](https://github.com/0xshobha/raisha/actions/runs/50789162831/job/156734745197) | 85.08% | c8 counted 12,851 of 15,104 lines. 272 tests passed. GitHub may require sign-in for logs. |
| [SonarQube overall](https://sonarcloud.io/summary/overall?id=0xshobha_raisha&branch=main) | 84.2% | Project coverage combines line and condition coverage. This dashboard moves with main. |
| [Pinned SonarQube analysis](https://sonarcloud.io/api/qualitygates/project_status?analysisId=7941174d-30fa-44ae-8450-3efcff09612c) | 86.1% | The gate compared new code with its 80% threshold. Find `new_coverage` in the response. |

## Reproduce on Linux

Use a full clone, Node 24 and pnpm 10. The CI runner uses Ubuntu 22.04. On Debian or Ubuntu install Git, GNU diff, Bubblewrap, coreutils and FFmpeg with Flite and Opus. Run as an ordinary user on a host permitting unprivileged Bubblewrap.

```sh
git clone https://github.com/0xshobha/raisha.git
cd raisha
pnpm install --frozen-lockfile --ignore-scripts
pnpm judge
```

The drill uses a disposable worker, fixture model and saved patch. It requires public GitHub access to fetch the candidate and read both checks. Look for a new PID with the same shift and hash, one patch, 29 matched reviews, HOLD on `adf15dd` and HUMAN REVIEW on `1c40191`. A missing dependency, blocked namespace, unavailable check or mismatched record stops verification. Use a compatible host if the namespace probe fails. Keep the isolation checks enabled.

For the separate lost-response fixtures, run `node --import tsx --test tests/engine.test.ts tests/correction.test.ts`. See [what these tests establish](trust.md).
