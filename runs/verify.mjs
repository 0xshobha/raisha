// Compare the two reviewed modules with the saved synthetic case. Never evaluate code from the JSON.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, mkdtempSync, copyFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { estimateMinutes as before } from '../sample/estimate.mjs';
import { estimateMinutes as after } from './proposal/estimate.mjs';
import contract from '../sample/cases.json' with { type: 'json' };
import sample from '../src/sample-review.json' with { type: 'json' };
import trace from '../src/sample-restart.json' with { type: 'json' };

const s = sample.shift;
const { cases } = contract;
const file = (name) => new URL(name, import.meta.url);
const hash = createHash('sha256').update(s.patch).digest('hex');
assert.equal(hash, s.hash);
assert.equal(hash, '4296a49bd39be8ba95d761a7a827193a7cd5328ad5756b804e396d659b66b3f2');
const lines = s.patch.split('\n');
assert.equal(lines[0], '--- a/estimate.mjs');
assert.equal(lines[8], '+++ b/regression.test.mjs');
const source = (rows, prefixes) =>
  rows
    .filter((line) => prefixes.includes(line[0]))
    .map((line) => line.slice(1) + '\n')
    .join('');
const moduleLines = lines.slice(3, 7);
assert.equal(source(moduleLines, ' -'), readFileSync(file('../sample/estimate.mjs'), 'utf8'));
assert.equal(source(moduleLines, ' +'), readFileSync(file('proposal/estimate.mjs'), 'utf8'));
assert.equal(source(lines.slice(10), '+'), readFileSync(file('proposal/regression.test.mjs'), 'utf8'));

const measure = (fn) => cases.map((row) => ({ ...row, actual: fn(row.input) }));
assert.deepEqual(measure(before), s.baseline);
assert.deepEqual(measure(after), s.after);
assert.equal(cases.length, 7);
assert.equal(s.baseline.filter((r) => r.expected !== r.actual).length, 5);
assert.ok(s.after.every((r) => r.expected === r.actual));

function regression(module) {
  const dir = mkdtempSync(join(tmpdir(), 'raisha-replay-'));
  try {
    copyFileSync(file(module), join(dir, 'estimate.mjs'));
    copyFileSync(file('proposal/regression.test.mjs'), join(dir, 'regression.test.mjs'));
    const run = spawnSync(process.execPath, ['--test-reporter=tap', 'regression.test.mjs'], {
      cwd: dir,
      encoding: 'utf8',
      env: {},
      timeout: 10000,
    });
    assert.ifError(run.error);
    assert.equal(run.signal, null);
    return run;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const red = regression('../sample/estimate.mjs');
assert.equal(red.status, 1);
assert.match(red.stdout, /ERR_ASSERTION/);
assert.match(red.stdout, /actual: 1800/);
assert.match(red.stdout, /expected: 30/);
const green = regression('proposal/estimate.mjs');
assert.equal(green.status, 0);
assert.match(green.stdout, /# pass 1\b/);
assert.ok(s.regression.red && s.regression.green);

const [start, stop, restart] = trace.filter((e) => e.action);
assert.deepEqual(
  trace.filter((e) => e.action).map((e) => e.action),
  ['start', 'SIGKILL', 'restart'],
);
assert.ok(
  trace.every((e, i) => e.id === s.id && (i === 0 || Date.parse(e.at) >= Date.parse(trace[i - 1].at))),
);
assert.ok(trace.some((e) => e.revision === s.revision && e.red && e.green && e.afterMisses === 0));
assert.deepEqual(stop.checkpoint, ['review']);
assert.equal(stop.return, -9);
assert.equal(stop.hash, hash);
assert.equal(restart.hash, hash);
assert.ok(restart.review && start.pid !== restart.pid && start.pid > 0 && restart.pid > 0);
assert.equal(restart.state, 'held');
assert.equal(s.state, 'held');
assert.equal(s.candidateGate, undefined);
for (const step of ['patch', 'intent', 'resume']) {
  assert.equal(restart.counts[step], 1);
  assert.equal(s.events.filter((e) => e.step === step).length, 1);
}
assert.equal(trace.filter((e) => e.step === 'patch').length, 1);
const patch = s.events.find((e) => e.step === 'patch');
const resume = s.events.find((e) => e.step === 'resume');
assert.equal(patch.detail, hash);
assert.ok(
  Date.parse(patch.at) < Date.parse(stop.at) &&
    Date.parse(stop.at) < Date.parse(resume.at) &&
    Date.parse(resume.at) < Date.parse(restart.at),
);
console.table(
  cases.map(({ input, expected }) => ({
    seconds: input,
    expected,
    original: before(input),
    proposal: after(input),
  })),
);
console.log('Regression failed on the original and passed on the proposal.');
console.log(s.id, 'review checkpoint', start.pid, '→', restart.pid, 'one patch', hash);
console.log('Held. No candidate analysis. Offline replay only.');

const filmed = readFileSync(file('receipts/restart-filmed.jsonl'));
assert.equal(
  createHash('sha256').update(filmed).digest('hex'),
  'b663e0ccd28ca4163a0aca4feec2899160150ca65285003ca34e2d8d8c2d2447',
);
const [session, stopped, resumed] = filmed
  .toString()
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
assert.equal(stopped.signal, 'SIGKILL');
assert.equal(stopped.checkpoint, 'review');
assert.equal(resumed.resumedAt, stopped.checkpoint);
assert.equal(resumed.lineage, stopped.lineage);
assert.equal(resumed.hash, stopped.hash);
assert.deepEqual([stopped.pid, resumed.pid], [408670, 409104]);
for (const row of [stopped, resumed]) {
  assert.equal(row.shift, session.shift);
  assert.equal(row.patches, 1);
  assert.equal(row.passed, 7);
}
assert.deepEqual([resumed.resumes, resumed.reviews, resumed.state], [1, 1, 'held']);
console.log('Filmed restart', session.shift, stopped.pid, '→', resumed.pid, '· one patch · HOLD');
