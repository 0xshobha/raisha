import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sample from '../src/sample-review.json' with { type: 'json' };
import trace from '../src/sample-restart.json' with { type: 'json' };

test('offline replay rejects changed measurements, repeated writes and mismatched restarts', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'raisha-sample-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of [
    'sample',
    'runs/verify.mjs',
    'runs/proposal',
    'runs/receipts/restart-filmed.jsonl',
    'src/sample-review.json',
    'src/sample-restart.json',
  ]) {
    cpSync(name, join(root, name), { recursive: true });
  }
  const run = () =>
    spawnSync(process.execPath, ['runs/verify.mjs'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 15000,
      env: {},
    });
  assert.equal(run().status, 0);
  const receipt = join(root, 'runs/receipts/restart-filmed.jsonl');
  const recorded = readFileSync(receipt, 'utf8');
  writeFileSync(receipt, recorded.replace('409104', '408670'));
  assert.equal(run().status, 1);
  writeFileSync(receipt, recorded);
  assert.equal(run().status, 0);
  const change = structuredClone(sample);
  change.shift.after[0].actual = 42;
  const write = (name: string, value: unknown) =>
    writeFileSync(join(root, 'src', name), JSON.stringify(value));
  write('sample-review.json', change);
  assert.equal(run().status, 1);
  write('sample-review.json', sample);
  write('sample-restart.json', [...trace, trace.find((e) => e.step === 'patch')]);
  assert.equal(run().status, 1);
  write(
    'sample-restart.json',
    trace.map((e) => (e.action === 'restart' ? { ...e, pid: trace[0].pid } : e)),
  );
  assert.equal(run().status, 1);
  write('sample-restart.json', trace);
  writeFileSync(join(root, 'runs/proposal/estimate.mjs'), 'export const estimateMinutes = () => 30;');
  assert.equal(run().status, 1);
});
