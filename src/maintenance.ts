import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AgentWorkflowRunner,
  createOmega,
  defineWorkflow,
  FileOmegaDurableTaskJournalStore,
  inputStep,
  outputStep,
  tool,
  toolStep,
} from '@future-agi/omega-core';
import { z } from 'zod';
import { triage } from '../showcase/triage.ts';
import { inspectIssue, inspectText } from '../showcase/issue.ts';
import type { Snapshot } from '../service/quality.ts';
import { parseAudit } from './audit.ts';
import { atomic } from './store.ts';

const revision = z.string().regex(/^[0-9a-f]{40}$/);
const incoming = z.union([
  z.object({ text: z.string().trim().min(1).max(65536) }).strict(),
  z.object({ github: z.string().max(300) }).strict(),
]);
export const planSchema = z
  .object({
    revision,
    previous: revision,
    attempts: z.number().int().min(2).max(10).default(3),
    issues: z.array(incoming).min(1).max(10),
    audit: z.string().min(1),
    candidateModules: z.string().min(1),
  })
  .strict();
export type Plan = z.infer<typeof planSchema>;
type State = 'clear' | 'hold' | 'unverified';
type Finding = { state: State; summary: string; evidence?: unknown };
const result = (state: State, summary: string, evidence?: unknown): Finding => ({ state, summary, evidence });

export function scriptChanges(before: string, after: string, readme: string) {
  const manifest = z.object({ scripts: z.record(z.string()) });
  const scripts = (text: string) => manifest.parse(JSON.parse(text)).scripts;
  const old = scripts(before),
    current = scripts(after);
  const added = Object.keys(current).filter((key) => !Object.hasOwn(old, key));
  const removed = Object.keys(old).filter((key) => !Object.hasOwn(current, key));
  const references = new Set(
    Array.from(readme.matchAll(/\bpnpm\s+(?:run\s+)?([a-zA-Z0-9:_-]+)/g), ([, name]) => name),
  );
  const missing = added.filter((key) => !references.has(key));
  const obsolete = removed.filter((key) => references.has(key));
  const count = missing.length + obsolete.length;
  return result(
    count ? 'hold' : 'clear',
    count ? 'Update the README commands.' : 'No command drift found for added or removed scripts.',
    { added, removed, missing, obsolete },
  );
}

export async function issueReview(items: Plan['issues'], request = fetch) {
  const groups = new Map<
    string,
    { reports: number[]; missing: string[]; mismatches?: number; draft: string }
  >();
  for (const [index, item] of items.entries()) {
    // A similar title or a truncated excerpt cannot establish a duplicate.
    const key =
      'github' in item
        ? item.github
        : createHash('sha256').update(item.text.trim().replaceAll('\r\n', '\n')).digest('hex');
    const prior = groups.get(key);
    if (prior) {
      prior.reports.push(index + 1);
      continue;
    }
    const info = 'github' in item ? await inspectIssue(item.github, request) : inspectText(item.text);
    const mismatches =
      info.measurement && 'failures' in info.measurement ? info.measurement.failures : undefined;
    let draft = 'Please confirm the affected revision.';
    if (info.missing.length) draft = 'Please add ' + info.missing.join(', ') + '.';
    else if (mismatches === 0) draft = '';
    else if (mismatches) draft = 'Please confirm these examples on the affected revision.';
    groups.set(key, { reports: [index + 1], missing: info.missing, mismatches, draft });
  }
  const reports = [...groups.values()];
  if (!reports.length) return result('unverified', 'No reports supplied.');
  return reports.some((r) => r.draft)
    ? result('hold', 'Review the draft questions before sending.', reports)
    : result('clear', 'All supplied observations match. No reply drafted.', reports);
}
export function auditReview(raw: string, file: string, now = Date.now()) {
  const a = parseAudit(raw, file, now);
  if (!a || !raw.endsWith('\n')) return result('unverified', 'Read a complete audit snapshot.');
  const complete = a.status === 'complete' && !a.candidateMisses;
  return result(complete ? 'clear' : 'hold', 'Audit ' + a.status + '. Log structure only.', {
    reason: a.reason,
    session: a.session,
    started: a.started,
    last: a.last,
    status: a.status,
    reviews: a.passes,
    retries: a.retries,
    tested: a.tested,
    misses: a.candidateMisses,
    sha256: createHash('sha256').update(raw).digest('hex'),
  });
}
export function debtReview(rev: string, s: Snapshot, formPassed: boolean) {
  const evidence = {
    revision: s.revision,
    analysis: s.analysis,
    result: s.result,
    issues: s.values.open_issues,
    hotspots: s.values.security_hotspots,
    formPassed,
  };
  if (!formPassed) return result('hold', 'The issue form regression failed.', evidence);
  if (s.revision !== rev) return result('unverified', 'SonarQube analyzed another revision.', evidence);
  if (s.result !== 'OK' || evidence.issues || evidence.hotspots)
    return result('hold', 'Inspect the gate and unresolved findings.', evidence);
  if (evidence.issues === undefined || evidence.hotspots === undefined)
    return result('unverified', 'Missing SonarQube measures.', evidence);
  return result('clear', 'Form regression passed and SonarQube found no open issues or hotspots.', evidence);
}
export function repetitions(rev: string, name: string, passes: boolean[]) {
  const csv = passes.map((ok, i) => [rev, name, i + 1, ok ? 'pass' : 'fail'].join(',')).join('\n');
  const [counts] = triage(csv);
  return result(counts.failed ? 'hold' : 'clear', counts.decision, {
    revisionAndSuite: counts.key,
    passed: counts.passed,
    failed: counts.failed,
    csv,
  });
}
export function upgradeReview(
  rev: string,
  current: string,
  candidate: string,
  baseline: boolean[],
  trial: boolean[],
) {
  if (current === candidate || baseline.length !== trial.length)
    return result('unverified', 'Use different versions and equal trial counts.');
  const before = repetitions(rev, 'recovery', baseline),
    after = repetitions(rev, 'recovery', trial);
  const details = { current, candidate, before, after };
  if (before.state !== 'clear')
    return result('unverified', 'The baseline is unstable. Investigate before upgrading.', details);
  return after.state === 'clear'
    ? result(
        'clear',
        'Recovery checks passed. The upgrade still needs a full suite and its own gate.',
        details,
      )
    : result('hold', 'Keep the current Omega version. Recovery failed with the proposed packages.', details);
}
const help = {
  debt: 'Check SonarQube access and the issue form test.',
  dependencies: 'Check both Omega installations and the recovery test.',
  flakiness: 'Check the link test and its sandbox imports.',
  issues: 'Check the public issue links or supplied text.',
  incident: 'Check the audit file and its size.',
  documentation: 'Check the previous Git revision and README.',
};
const names = ['debt', 'dependencies', 'flakiness', 'issues', 'incident', 'documentation'] as const;
type Name = (typeof names)[number];
type Tasks = Record<Name, () => Finding | Promise<Finding>>;
export async function runMaintenance(dir: string, revision: string, tasks: Tasks) {
  const id = randomUUID(),
    started = new Date().toISOString();
  mkdirSync(dir, { mode: 0o700 });
  const rows: Array<Finding & { name: Name; at: string }> = [];
  const tools = names.map((name) =>
    tool({
      name,
      description: 'Collect read-only maintenance evidence for ' + name,
      annotations: { readOnly: true, idempotent: true },
      inputSchema: {},
      execute: async () => {
        let value: Finding;
        try {
          value = await tasks[name]();
        } catch {
          value = result('unverified', help[name]);
        }
        const row = { name, at: new Date().toISOString(), ...value };
        atomic(join(dir, name + '.json'), row);
        rows.push(row);
        return JSON.stringify({ name, state: value.state });
      },
    }),
  );
  const app = createOmega({ tools });
  const graph = defineWorkflow({
    name: 'maintenance',
    steps: [
      inputStep(),
      ...tools.map((t, i) => toolStep('check_' + names[i], t, { arguments: {} })),
      outputStep('done', { inputFrom: 'nodes.check_documentation.content' }),
    ],
  });
  const runner = new AgentWorkflowRunner({
    runtime: app.runtime,
    agents: [],
    durability: 'sync',
    journal: { store: new FileOmegaDurableTaskJournalStore(join(dir, 'journal.jsonl')), runId: id },
    onCheckpoint: (checkpoint) => atomic(join(dir, 'checkpoint.json'), checkpoint),
  });
  const run = await runner.run(graph.workflow, { sessionId: id, input: { revision } });
  if (
    run.status !== 'succeeded' ||
    rows.length !== names.length ||
    !names.every((n, i) => rows[i].name === n)
  )
    throw Error('Incomplete maintenance workflow');
  const report = {
    id,
    revision,
    started,
    finished: new Date().toISOString(),
    mode: 'Omega tools only',
    decision: rows.some((r) => r.state !== 'clear') ? 'HOLD' : 'HUMAN REVIEW',
    rows,
  };
  const lines = [
    '# ' + report.decision + ' · Raisha maintenance',
    '',
    'Source revision `' + revision + '`',
    '',
    'Omega ran six read-only tools. A maintainer decides what changes.',
    '',
    ...rows.map(
      (r) => '- **' + r.state.toUpperCase() + '** [' + r.name + '](' + r.name + '.json) · ' + r.summary,
    ),
    '',
    'Started ' + started + ' · Finished ' + report.finished,
    '',
    'Run `' + id + '` · [All measurements](report.json)',
    '',
  ];
  writeFileSync(join(dir, 'morning.md'), lines.join('\n'), { mode: 0o600, flag: 'wx', flush: true });
  atomic(join(dir, 'report.json'), report);
  return report;
}
