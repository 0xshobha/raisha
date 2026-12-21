import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import {
  auditReview,
  debtReview,
  issueReview,
  planSchema,
  repetitions,
  runMaintenance,
  scriptChanges,
  upgradeReview,
} from '../src/maintenance.ts';
import { testOutcome } from '../src/maintenance-runner.ts';

const revision = 'a'.repeat(40);
const clean = { state: 'clear', summary: 'Verified' } as const;
const issue = { text: 'Steps to reproduce: private issue text\nActual: 2\nExpected: 2000' };
test('reject control fields, missing pins and unbounded repeats', () => {
  const data = {
    revision,
    previous: 'd'.repeat(40),
    issues: [issue],
    candidateModules: '/tmp/modules',
    audit: 'run.jsonl',
  };
  assert.equal(planSchema.parse(data).attempts, 3);
  for (const override of [
    { revision: 'main' },
    { attempts: 1 },
    { attempts: 11 },
    { cmd: 'echo' },
    { issues: Array(11).fill(issue) },
  ]) {
    assert.equal(planSchema.safeParse({ ...data, ...override }).success, false);
  }
});
test('script drift distinguishes missing entries, removed scripts and similar names', () => {
  const before = '{"scripts":{"old":"x"}}',
    after = '{"scripts":{"hello":"y"}}';
  assert.equal(scriptChanges(before, after, 'pnpm run hello').state, 'clear');
  assert.deepEqual(scriptChanges(before, after, 'pnpm old and pnpm hello:more').evidence, {
    added: ['hello'],
    removed: ['old'],
    missing: ['hello'],
    obsolete: ['old'],
  });
});
test('duplicate drafts stay private and variations are separate', async () => {
  const result = await issueReview([issue, issue, { text: issue.text + '0' }]);
  assert.equal(result.state, 'hold');
  assert.deepEqual(result.evidence, [
    { reports: [1, 2], missing: ['Environment'], mismatches: undefined, draft: 'Please add Environment.' },
    { reports: [3], missing: ['Environment'], mismatches: undefined, draft: 'Please add Environment.' },
  ]);
  assert.doesNotMatch(JSON.stringify(result), /private issue/);
});
test('duplicate public links are read once without user credentials', async () => {
  let reads = 0;
  const item = { github: 'https://github.com/abc/def/issues/9' };
  const result = await issueReview([item, item], async (_url, init) => {
    reads++;
    assert.equal(init?.credentials, 'omit');
    return Response.json({
      html_url: item.github,
      title: 'secret title',
      number: 9,
      state: 'open',
      body: issue.text,
    });
  });
  assert.equal(reads, 1);
  assert.doesNotMatch(JSON.stringify(result), /secret title|private issue/);
  await assert.rejects(issueReview([{ github: 'http://localhost/' }]));
});
test('the audit check rejects a truncated or unrelated receipt', () => {
  const file = 'runs/verified/8ac33d6dbd9cfda0.jsonl';
  const text = readFileSync(file, 'utf8');
  const now = Date.parse('2026-12-20T00:00:00Z');
  assert.equal(auditReview(text, file, now).state, 'clear');
  assert.equal(auditReview(text.slice(0, -1), file, now).state, 'unverified');
  assert.equal(auditReview(text, 'wrong.jsonl', now).state, 'unverified');
  assert.equal(auditReview(text.split('\n')[0] + '\n', file, now).state, 'hold');
});
test('base quality must match the inspected source and include actual measures', () => {
  const snap = {
    result: 'OK',
    revision,
    analysis: 'id',
    analyzed: 'time',
    checked: 'time',
    values: { open_issues: 0, security_hotspots: 0 },
  } as const;
  assert.equal(debtReview(revision, snap, true).state, 'clear');
  assert.equal(debtReview('b'.repeat(40), snap, true).state, 'unverified');
  assert.equal(debtReview(revision, snap, false).state, 'hold');
  assert.equal(debtReview(revision, { ...snap, values: {} }, true).state, 'unverified');
  assert.equal(debtReview(revision, { ...snap, result: 'ERROR' }, true).state, 'hold');
  assert.equal(debtReview(revision, { ...snap, values: { open_issues: 1 } }, true).state, 'hold');
});
test('keep separate evidence of inconsistent tests and version regressions', () => {
  const pass = [true, true],
    split = [true, false];
  assert.match(repetitions(revision, 'links', split).summary, /Inconsistent/);
  assert.equal(upgradeReview(revision, 'v1', 'v2', pass, pass).state, 'clear');
  assert.equal(upgradeReview(revision, 'v1', 'v2', pass, split).state, 'hold');
  assert.equal(upgradeReview(revision, 'v1', 'v2', split, pass).state, 'unverified');
  assert.equal(upgradeReview(revision, 'v1', 'v1', pass, pass).state, 'unverified');
  assert.equal(upgradeReview(revision, 'v1', 'v2', pass, [true]).state, 'unverified');
});
test('skips, process failures and ambiguous TAP cannot count as a pass', () => {
  const tap = '# tests 1\n# pass 1\n# fail 0\n# skipped 0\n# cancelled 0\n# todo 0\n';
  assert.equal(testOutcome(0, tap, 1), true);
  const failed = tap.replace('pass 1', 'pass 0').replace('fail 0', 'fail 1');
  assert.equal(testOutcome(1, failed + 'ERR_ASSERTION', 1), false);
  for (const text of [tap + tap, tap.replace('todo 0', 'todo 1'), failed, ''])
    assert.throws(() => testOutcome(0, text, 1));
  assert.throws(() => testOutcome(1, failed + 'ERR_MODULE_NOT_FOUND', 1));
  assert.throws(() => testOutcome(null, tap, 1));
});
test('Omega records all six checks even during a provider failure and preserves prior reports', async (t) => {
  const parent = mkdtempSync(join(tmpdir(), 'raisha-maintain-'));
  t.after(() => rmSync(parent, { force: true, recursive: true }));
  const dir = join(parent, 'trial');
  let count = 0;
  const ok = () => {
    count++;
    return clean;
  };
  const tasks = {
    debt: () => {
      throw Error('private token');
    },
    dependencies: ok,
    flakiness: ok,
    issues: ok,
    incident: ok,
    documentation: ok,
  };
  const report = await runMaintenance(dir, revision, tasks);
  assert.equal(count, 5);
  assert.equal(report.decision, 'HOLD');
  assert.match(readFileSync(join(dir, 'morning.md'), 'utf8'), /HOLD.*Raisha maintenance/);
  assert.equal(report.rows[0].state, 'unverified');
  assert.deepEqual(
    report.rows.map((r) => r.name),
    Object.keys(tasks),
  );
  assert.equal(statSync(join(dir, 'report.json')).mode & 0o777, 0o600);
  for (const path of ['report.json', 'journal.jsonl', 'checkpoint.json', 'debt.json'])
    assert.doesNotMatch(readFileSync(join(dir, path), 'utf8'), /private token/);
  await assert.rejects(runMaintenance(dir, revision, tasks), /EEXIST/);
  assert.equal(count, 5);
  const good = await runMaintenance(join(parent, 'ok'), revision, { ...tasks, debt: ok });
  assert.equal(good.decision, 'HUMAN REVIEW');
});

test('matching examples need no response, malformed input stays unverified', async () => {
  const message =
    'Steps to reproduce: enter values\nEnvironment: Linux\nExpected: same\nActual: same\n|input|expected|actual|\n|---|---|---|\n|1|1|1|\n|2|2|2|\n|3|3|3|';
  assert.equal((await issueReview([{ text: message }])).state, 'clear');
  assert.equal((await issueReview([])).state, 'unverified');
  assert.equal((await issueReview([{ text: message.replace('|1|1|1|', '|1|1|5|') }])).state, 'hold');
});
