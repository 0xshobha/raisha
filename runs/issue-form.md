# Why the issue checker waited for a new analysis

On December 19, [SonarQube failed the main check](https://github.com/0xshobha/raisha/runs/155700001628) on [15bfaf9](https://github.com/0xshobha/raisha/blob/15bfaf97e083bdb6546d6da300fb04090d83e639/showcase/IssueForm.tsx#L83). The **Check issue** button relied on the browser’s default submit behavior. The form could still submit. The missing explicit type failed rule `typescript:S9011`.

A one-off local runner used Raisha’s [finding reader](../src/findings.ts), [Omega workflow](../src/workflow.ts) and [Tirion adapter](../src/repair.ts). The runner used a predefined scope and a separately written [regression](../tests/issue-submit.test.ts). The hosted site only reads public records.

| UTC | Recorded action |
|---|---|
| 07:40:40 | The reader matched finding `AaKNPXzREQk7E0BsBzde` to analysis `284c44dd-35de-429a-aed9-447a06e90405`. |
| 07:40:41 | Omega finished investigation. Verification invoked Tirion on a disposable copy of IssueForm.tsx. |
| 07:40:46 | Tirion added `type="submit"`. A byte comparison rejected any other edit. The DOM assertion that failed on the original now passed. |
| 07:40:48 | Omega completed review. The cloud decision was still pending. |

The review included an irrelevant warning about units and missed the focused test result. Use the test output and the revision-specific cloud check to decide what passed. This was a separate maintenance task from the seven-hour delivery audit.

- Omega workflow ID `workflow_run_b3f713a5-a463-4b46-9ef3-d478fbfc8470`
- Edited file SHA-256 `50b79ca956f2eb297991235428a2dc66f9bd04caa1045dd36f37541d120cf5e3`
- Recheck with `pnpm exec tsx --test tests/issue-submit.test.ts` and `sha256sum showcase/IssueForm.tsx`.
