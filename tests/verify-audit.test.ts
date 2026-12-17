import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { gitEnv } from '../src/executable.ts';
import { filesAt, patchDiff } from '../src/repair.ts';
import { digestOf } from '../src/assignment.ts';
import { auditReport } from '../src/audit-report.tsx';
import { replayEvidence, verifyAudit } from '../src/verify-audit.ts';

test('offline replay requires matching Git files, regression, measurements, elapsed time and clean termination', (t) => {
  const repo = mkdtempSync(join(tmpdir(), 'audit-fixture-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const base = join(repo, 'sample'),
    candidate = join(repo, 'candidate');
  cpSync('sample', base, { recursive: true });
  const git = (...args: string[]) =>
    execFileSync('/usr/bin/git', args, { cwd: repo, env: gitEnv, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('add', 'sample');
  const baseRevision = git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit-tree',
    git('write-tree'),
    '-m',
    'Test fixture',
  );
  cpSync(base, candidate, { recursive: true });
  writeFileSync(join(candidate, 'estimate.mjs'), 'export const estimateMinutes=n=>Math.ceil(n/60);\n');
  writeFileSync(
    join(candidate, 'regression.test.mjs'),
    "import {estimateMinutes} from './estimate.mjs';import assert from 'node:assert/strict';assert.equal(estimateMinutes(60),1);\n",
  );
  const hash = createHash('sha256')
    .update(patchDiff(candidate, base, 'estimate.mjs', 'regression.test.mjs'))
    .digest('hex');
  const session = 'a'.repeat(16),
    path = join(repo, session + '.jsonl');
  const rows: string[] = [];
  const row = (pass: number, event: string, data: object = {}) => {
    const elapsedMs = pass * 900000;
    rows.push(
      JSON.stringify({
        session,
        id: 'b'.repeat(16),
        pass,
        event,
        elapsedMs,
        at: new Date(Date.UTC(2025, 0, 1) + elapsedMs).toISOString(),
        ...data,
      }),
    );
  };
  row(0, 'start', { intervalMs: 900000, baseRevision, hash, digest: digestOf(filesAt(base)) });
  for (let pass = 0; pass < 29; pass++) {
    const fromSeconds = 300 * pass,
      input = fromSeconds || 2;
    const facts = {
      fromSeconds,
      toSeconds: fromSeconds + 299,
      baseline: {
        misses: pass ? 300 : 298,
        example: { input, expected: Math.ceil(input / 60), actual: input },
      },
    };
    const step = (step: string, state: string) =>
      row(pass, 'omega', {
        step,
        detail: 'workflow.step.' + state + ' · workflow_run_' + pass + ' · fixture',
      });
    const pair = (name: string) => {
      step(name, 'started');
      step(name, 'finished');
    };
    row(pass, 'baseline', facts);
    pair('input');
    pair('inspect');
    step('verify', 'started');
    row(pass, 'investigation', { assessment: 'fixture' });
    row(pass, 'verification', { ...facts, candidate: { misses: 0 } });
    step('verify', 'finished');
    pair('review');
    pair('final');
    row(pass, 'review', { review: '<script>private-note</script>' });
  }
  row(29, 'finished', { passes: 29, inputs: 8700 });
  const text = rows.join('\n') + '\n';
  const replay = (data: string) => {
    writeFileSync(path, data);
    return verifyAudit(path, candidate, repo);
  };
  writeFileSync(path, text);
  const evidence = replayEvidence(path, candidate, repo);
  const good = evidence.report;
  const html = auditReport(evidence);
  assert.ok(html.includes('<title>Raisha · Complete · Delivery replay</title>'));
  assert.match(html, /Complete · 29\/29/);
  assert.match(html, /8400–8699/);
  assert.ok(html.includes(good.logSha256));
  assert.doesNotMatch(html, /private-note|<script|fixture|workflow_run_|https?:/);
  assert.match(html, /Cloud gate not checked/);
  assert.equal(good.complete, true);
  assert.equal(good.replayedInputs, 8700);
  assert.equal(good.originalMisses, 8698);
  assert.equal(good.cloud, 'not checked');
  const partial = replay(rows.slice(0, 15).join('\n') + '\n');
  assert.equal(partial.complete, false);
  const preview = auditReport(replayEvidence(path, candidate, repo));
  assert.match(preview, /Incomplete · stalled · 1\/29/);
  assert.doesNotMatch(preview, /300–599/);
  assert.equal(partial.replayedInputs, 300);
  assert.throws(() => replay(text + '{'), /Unfinished/);
  assert.throws(() => replay(text.replace('"actual":2', '"actual":3')), /Measurement/);
  assert.throws(
    () => replay(text.replace('"candidate":{"misses":0', '"candidate":{"misses":1')),
    /Measurement/,
  );
  assert.throws(() => replay(text.replace(baseRevision, '0'.repeat(40))));
  writeFileSync(join(candidate, 'estimate.mjs'), 'export const estimateMinutes=n=>n;\n');
  assert.throws(() => replay(text), /Proposal/);
});
