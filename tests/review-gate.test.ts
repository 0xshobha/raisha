import test from 'node:test';
import assert from 'node:assert/strict';
import { candidateStatus, gateTarget, morningDecision } from '../src/review-gate.ts';
const sha = 'a'.repeat(40);
const target = gateTarget(sha, 'https://github.com/owner/project/runs/42');
const run = {
  id: 42,
  app: { id: 12526, slug: 'sonarqubecloud' },
  name: 'SonarCloud Code Analysis',
  head_sha: sha,
  status: 'completed',
  conclusion: 'success',
  output: { title: 'Quality Gate passed' },
  details_url: 'https://sonarcloud.io/dashboard?id=example&pullRequest=4',
  completed_at: '2026-12-19T04:04:04Z',
};

test('a pinned Sonar check is evidence only for its own project and commit', async () => {
  let sent: RequestInit | undefined;
  const status = async (change: object) =>
    candidateStatus(target, 'example', async (input, options) => {
      assert.equal(String(input), 'https://api.github.com/repos/owner/project/check-runs/42');
      sent = options;
      return Response.json({ ...run, ...change });
    });
  const passed = await status({});
  assert.equal(passed.state, 'passed');
  assert.equal(passed.checkedRevision, sha);
  assert.equal(sent?.headers, undefined);
  assert.equal(sent?.redirect, 'error');
  for (const change of [
    { id: 66 },
    { app: { ...run.app, id: 99 } },
    { head_sha: 'b'.repeat(40) },
    { status: 'queued' },
    { output: { title: 'Skipped' } },
    { conclusion: 'cancelled' },
    { details_url: 'https://example.com/dashboard?id=example' },
    { details_url: 'https://sonarcloud.io/dashboard?id=other' },
  ]) {
    assert.equal((await status(change)).state, 'pending');
  }
  assert.equal((await status({ conclusion: 'failure' })).state, 'failed');
  assert.equal(
    (
      await candidateStatus(target, 'example', async () => {
        throw Error('offline');
      })
    ).state,
    'pending',
  );
  assert.equal(
    (await candidateStatus(target, 'example', async () => new Response(null, { status: 429 }))).state,
    'pending',
  );
  assert.equal((await candidateStatus(target, undefined)).state, 'pending');
  assert.throws(() => gateTarget(sha, 'https://example.com/owner/project/runs/42'));
  assert.throws(() => gateTarget('abc', 'main'));
});

test('a branch gate requires the same analysis on both reads', async () => {
  let requests = 0;
  const status = await candidateStatus(gateTarget(sha, 'feature/x'), 'example', async (input) => {
    requests++;
    if (String(input).includes('project_status')) return Response.json({ projectStatus: { status: 'OK' } });
    return Response.json({ analyses: [{ key: String(requests), revision: sha }] });
  });
  assert.equal(requests, 3);
  assert.equal(status.state, 'pending');
});

test('only evidence can clear a hold and a reviewer can veto it', () => {
  const proof = {
    shift: 'A',
    base: 'b'.repeat(40),
    candidate: sha,
    patchSha256: 'c'.repeat(64),
    regression: 'red then green',
    beforeFailures: 5,
    passed: 7,
    source: target.source,
    gate: { state: 'passed' as const, reason: 'Passed' },
    decision: 'HUMAN REVIEW · exact commit only',
  };
  for (const vote of ['HOLD', 'REVIEW.', 'merge it', ''])
    assert.equal(morningDecision(proof, vote).decision, 'HOLD');
  assert.equal(morningDecision(proof, 'REVIEW').decision, proof.decision);
  for (const state of ['pending', 'failed'] as const) {
    const held = morningDecision({ ...proof, gate: { state, reason: 'Missing' } }, 'REVIEW');
    assert.equal(held.decision, 'HOLD');
    assert.match(held.report, /missed 5 of 7/);
  }
});

test('saved reviews compare two different Sonar checks against one unchanged proposal', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (name: string) => JSON.parse(readFileSync('runs/receipts/' + name + '.json', 'utf8'));
  const wrong = read('different-commit'),
    right = read('same-commit');
  const original = JSON.parse(readFileSync('src/sample-review.json', 'utf8')).shift;
  for (const result of [wrong, right]) {
    assert.equal(result.shift, original.id);
    assert.equal(result.patchSha256, original.hash);
    assert.equal(result.candidate, right.candidate);
    assert.equal(result.passed, original.after.length);
    assert.equal(result.source, result.gate.url);
    assert.equal(result.decision, morningDecision(result, result.reviewer).decision);
    assert.deepEqual(
      result.events
        .filter((e: { detail: string }) => e.detail.startsWith('workflow.step.finished'))
        .map((e: { step: string }) => e.step),
      ['input', 'inspect', 'verify', 'review', 'final'],
    );
  }
  assert.notEqual(wrong.gate.checkedRevision, wrong.candidate);
  assert.equal(wrong.decision, 'HOLD');
  assert.equal(right.gate.checkedRevision, right.candidate);
  assert.equal(right.gate.state, 'passed');
  assert.equal(right.reviewer, 'REVIEW');
});
