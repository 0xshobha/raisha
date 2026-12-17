import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { create } from '../src/assignment.ts';
import { preflight, verifyCandidate } from '../src/candidate.ts';
import { patchDiff } from '../src/repair.ts';
import { measure, regression } from '../src/probe.ts';
import { folder, load, save } from '../src/store.ts';
import { gitEnv } from '../src/executable.ts';

test('a second contract binds its complete Git trees and reproduces the saved evidence before cloud review', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'review-revision-'));
  const repo = join(home, 'checkout');
  const dir = join(repo, 'packages', 'boxes');
  mkdirSync(dir, { recursive: true });
  process.env.RAISHA_HOME = join(home, 'state');
  process.env.RAISHA_TARGET = dir;
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync('/usr/bin/git', args, { cwd: repo, env: gitEnv, encoding: 'utf8' }).trim();
  git('init', '-q');
  // Temporary test repository only. No global config, credentials or remote.
  const revision = (parent?: string) => {
    git('add', '--all');
    return git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit-tree',
      git('write-tree'),
      ...(parent ? ['-p', parent] : []),
      '-m',
      'Test fixture',
    );
  };
  writeFileSync(join(dir, 'contract.md'), 'One carton per twelve units. Round up.');
  writeFileSync(
    join(dir, 'cases.json'),
    JSON.stringify({
      source: 'units.mjs',
      fn: 'boxes',
      cases: [
        { input: 0, expected: 0 },
        { input: 13, expected: 2 },
      ],
    }),
  );
  writeFileSync(join(dir, 'units.mjs'), 'export const boxes = n => n;\n');
  const check = (n: number, m: number) =>
    "import {boxes} from './units.mjs';import assert from 'node:assert/strict';assert.equal(boxes(" +
    n +
    '),' +
    m +
    ');\n';
  writeFileSync(join(dir, 'units.test.mjs'), check(0, 0));
  const parent = revision();
  git('update-ref', 'HEAD', parent);
  const s = create({ mode: 'repair', question: 'Count cartons' });
  assert.equal(s.contractPath, 'packages/boxes/');
  assert.equal(s.revision, parent);
  const base = join(folder(s.id), 'original'),
    candidate = join(folder(s.id), 'candidate');
  cpSync(base, candidate, { recursive: true });
  writeFileSync(join(candidate, 'units.mjs'), 'export const boxes = n => Math.ceil(n/12);\n');
  writeFileSync(join(candidate, 'regression.test.mjs'), check(13, 2));
  s.patch = patchDiff(candidate, base, s.source, 'regression.test.mjs');
  s.hash = createHash('sha256').update(s.patch).digest('hex');
  s.baseline = measure(base);
  s.after = measure(candidate);
  s.regression = regression(base, candidate);
  s.state = 'held';
  s.review = 'Fixture review';
  save(s);
  cpSync(candidate, dir, { recursive: true });
  const sha = revision(parent);
  const saved = load(s.id);
  assert.equal(preflight(s.id, sha).beforeFailures, 1);
  const cli = execFileSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'preflight', s.id, sha], {
    env: { PATH: gitEnv.PATH, RAISHA_HOME: process.env.RAISHA_HOME, RAISHA_TARGET: dir },
    encoding: 'utf8',
  });
  const report = JSON.parse(cli);
  assert.equal(report.cloud, 'not checked');
  assert.equal(report.candidate, sha);
  assert.equal(report.patchSha256, s.hash);
  assert.doesNotMatch(cli, /Count cartons|Fixture review|packages|checkout/);
  assert.deepEqual(load(s.id), saved);
  writeFileSync(join(repo, 'unrelated.txt'), 'outside the target');
  const extra = revision(parent);
  assert.throws(() => preflight(s.id, extra), /verification failed/);
  save({ ...s, contractPath: 'elsewhere/' });
  assert.throws(() => preflight(s.id, sha), /verification failed/);
  save({ ...s, baseline: s.baseline.map((row) => ({ ...row, actual: 99 })) });
  let checks = 0;
  const cloud = async () => {
    checks++;
    return { state: 'passed' as const, reason: 'Simulated pass' };
  };
  await assert.rejects(verifyCandidate(s.id, sha, 'feature', undefined, cloud), /could not be reproduced/);
  assert.equal(checks, 0);
  save(s);
  const checked = await verifyCandidate(s.id, sha, 'feature', undefined, cloud);
  assert.equal(checks, 1);
  assert.equal(checked.candidateGate?.revision, sha);
  assert.equal(checked.state, 'review');
  const stale = await verifyCandidate(s.id, sha, 'feature', undefined, async () => ({
    state: 'pending',
    reason: 'No matching analysis',
  }));
  assert.equal(stale.state, 'held');
  assert.equal(stale.candidateGate?.state, 'pending');
});
