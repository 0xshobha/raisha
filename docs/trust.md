# What Raisha trusts

Use one authorized, flat numerical JavaScript module on a trusted single-user Linux host. The owner supplies the contract, test cases and expected results. A wrong contract can produce a convincing wrong answer. Have a maintainer review those expectations first.

| Stage | Access and limits |
| --- | --- |
| [Investigation](../src/workflow.ts) | Omega interprets the question and measured evidence. Treat prompts, repository text and model output as untrusted. Provider calls can transmit source and incident details. Keep secrets out of these inputs. |
| [Repair](../src/repair.ts) | Explicit permission allows Tirion to write an isolated copy at `/work`. Temporary home and `/tmp` are disposable. System files, tool and settings are mounted read-only. The repair process shares the host network and receives selected provider settings, including a configured Google key. This does not enforce an outbound domain allowlist. |
| Tool budget | The CLI permits file reads, directory listing, writes and patch application. No shell tool is requested. Each attempt allows ten model requests, a 180-second tool deadline and a 195-second parent timeout. One additional correction needs prior opt-in. |
| [Verification](../src/probe.ts) | Bubblewrap isolates the network and clears the test environment. The test runner sees read-only code at `/work`, a writable temporary directory, a 128 MiB Node old-space limit and a 12-second timeout per invocation. These are not total system resource quotas. |
| [Decision](../src/review-gate.ts) | The candidate needs its own matching analysis. Missing or stale evidence, a failed gate or a reviewer hold prevents clearance. A maintainer controls merging. |

## What happens if an answer disappears?

Raisha records intent before requesting a patch. An acknowledged patch has a saved diff and fingerprint. Omega can resume from a saved checkpoint. If the response disappears after a write, Raisha keeps the isolated files and holds the task. The owner must inspect those files before deciding what to do. The worker neither promotes an unacknowledged write nor retries it automatically.

The [initial write test](../tests/engine.test.ts) reconstructs the persisted state after a write. The [correction test](../tests/correction.test.ts) writes a corrected module and then throws before acknowledgement. Neither proves exactly-once behavior for an external provider.

## What can still go wrong?

Raisha checks allowed file changes, regression behavior on both versions and pre-existing expected values. This gives a model-independent check even if the generated regression repeats a mistaken assumption. Model notes cannot override the measurements. A missing case can still hide a defect. There is no validated false-positive or false-negative rate across real repositories.

The repair worker has network access and processes provider credentials. Do not give it arbitrary hostile projects or files containing secrets. The public demo serves recorded evidence and limited checks. The private worker, personal agenda and credentials belong on the owner's machine.
