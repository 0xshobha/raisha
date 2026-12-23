import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { preflight, replayLocal } from '../runs/judge.mjs';
import { handover, checkPublished } from '../runs/handover.mjs';

test('replay the checked-in restart receipts and both scheduled runs offline', async () => {
  await import('../runs/verify.mjs');
  await import('../runs/verify-night.mjs');
});

// A verifier result fixture exercises presentation without fetching Git objects or calling a provider.
// pnpm judge verifies these fields against the actual candidate and the saved log.
const fixture = {
  session: '8b5fb3686288f6ed',
  started: '2026-12-20T12:11:10.683Z',
  logSha256: 'da62ae1f097b581b9b38673c8567091d8dd438ef5d9875aca862af5c8243892f',
  complete: true,
  elapsedMs: 25205260,
  reviewed: 29,
  replayedInputs: 8700,
  originalMisses: 8698,
  candidateMisses: 0,
  gateRecord: {
    candidate: '1c40191fb9104808e12ff47b1235a6e89405e882',
    matched: 29,
    held: 0,
    humanReview: 29,
  },
};

test('handover reads the saved proposal, checks the published block and removes its scratch copy', () => {
  let scratch;
  const summary = handover((log, proposal) => {
    assert.equal(log, 'runs/verified/8b5fb3686288f6ed.jsonl');
    scratch = proposal;
    for (const name of ['estimate.mjs', 'regression.test.mjs'])
      assert.deepEqual(readFileSync(join(proposal, name)), readFileSync(join('runs/proposal', name)));
    return fixture;
  });
  assert.equal(existsSync(scratch), false);
  assert.match(summary, /Review 1c40191 by hand/);
  const markdown = readFileSync('runs/morning-report.md', 'utf8');
  checkPublished(summary, markdown);
  checkPublished(summary, markdown.replaceAll('\n', '\r\n'));
  for (const text of [
    '',
    markdown.replaceAll('1c40191', 'adf15dd'),
    markdown.replace('8,698 before', '0 before'),
  ])
    assert.throws(() => checkPublished(summary, text), /differs from verified replay/);
});

test('handover stops on partial runs, altered measurements, missing checks and held votes', () => {
  const gate = fixture.gateRecord;
  for (const delta of [
    { complete: false },
    { logSha256: 'changed' },
    { reviewed: 28 },
    { replayedInputs: 8699 },
    { originalMisses: 0 },
    { candidateMisses: 1 },
    { gateRecord: undefined },
    ...[{ candidate: 'adf15dd' }, { matched: 28 }, { held: 1 }, { humanReview: 28 }].map((values) => ({
      gateRecord: { ...gate, ...values },
    })),
  ])
    assert.throws(() => handover(() => ({ ...fixture, ...delta })), /incomplete or unexpected/);
  let scratch;
  assert.throws(
    () =>
      handover((_, dir) => {
        scratch = dir;
        throw Error('Missing evidence');
      }),
    /Missing evidence/,
  );
  assert.equal(existsSync(scratch), false);
});

test('the local walkthrough runs a disposable restart before comparing the handover fixture', () => {
  preflight();
  const summary = handover(() => fixture);
  assert.equal(
    replayLocal(() => summary),
    summary,
  );
});

test('both commands fail closed outside the project without claiming a result', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'raisha-empty-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const file of ['handover.mjs', 'judge.mjs']) {
    const result = spawnSync(
      process.execPath,
      ['--import', import.meta.resolve('tsx'), join(process.cwd(), 'runs', file)],
      {
        cwd,
        encoding: 'utf8',
        timeout: 30000,
        env: { PATH: process.env.PATH, NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE },
      },
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^HOLD ·/);
    assert.equal(result.stdout, '');
  }
});
