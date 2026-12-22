import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, writeFileSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { create } from '../src/assignment.ts';
import { folder, load, record } from '../src/store.ts';
import { checkProposal } from '../src/correction.ts';
import { patchDiff } from '../src/repair.ts';
import { measure } from '../src/probe.ts';
import { intact } from '../src/integrity.ts';
import { work } from '../src/engine.ts';
import { briefing } from '../src/briefing.ts';
import { reviewCopy } from '../src/replay.ts';
import { answer, report } from '../src/evidence.ts';

const home = mkdtempSync(join(tmpdir(), 'correct-once-'));
process.env.RAISHA_HOME = home;
delete process.env.RAISHA_TARGET;
test.after(() => rmSync(home, { recursive: true, force: true }));

const implementation = (round: string) => 'export const estimateMinutes = x=>Math.' + round + '(x/60);\n';
const regression =
  "import {estimateMinutes} from './estimate.mjs';import assert from 'node:assert/strict';assert.equal(estimateMinutes(61),2);\n";
function attempt(enabled = true, round = 'floor', testText = regression) {
  const s = create({ mode: 'repair', question: 'Private request' }, enabled);
  const base = join(folder(s.id), 'original'),
    dir = join(folder(s.id), 'candidate');
  cpSync(base, dir, { recursive: true });
  writeFileSync(join(dir, s.source), implementation(round));
  writeFileSync(join(dir, 'regression.test.mjs'), testText);
  s.patch = patchDiff(dir, base, s.source, 'regression.test.mjs');
  s.hash = createHash('sha256').update(s.patch).digest('hex');
  s.state = 'running';
  s.intent = true;
  record(s, 'intent', 'Repair authorized');
  s.baseline = measure(base);
  record(s, 'patch', s.hash);
  return s;
}
test('a correction only follows explicit repair permission and a failed check', async () => {
  assert.throws(() => create({ mode: 'inspect', question: 'Check the units' }, true));
  assert.throws(() => create({ mode: 'repair', question: 'Check the units', correctOnce: true }));
  for (const s of [attempt(false), attempt(true, 'ceil')]) {
    await checkProposal(s, undefined, async () => assert.fail('Unexpected correction'));
    assert.equal(s.correction, undefined);
  }
});
test('one correction preserves the first patch and proven regression, then survives a repeated tool step', async () => {
  const s = attempt(),
    first = s.hash;
  await checkProposal(s, undefined, async (dir, feedback, source, _test, _signal, policy) => {
    assert.equal(load(s.id).correction?.state, 'requested');
    assert.equal(policy, 'preserve');
    assert.doesNotMatch(feedback, /Private request|ERR_ASSERTION/);
    const facts = JSON.parse(feedback);
    assert.equal(facts.mismatches, 4);
    assert.equal(facts.failedOnOriginal, true);
    assert.equal(facts.passedOnProposal, false);
    assert.ok(facts.examples.length <= 5);
    writeFileSync(join(dir, source), implementation('ceil'));
  });
  const resumed = load(s.id);
  assert.equal(resumed.correction?.firstHash, first);
  assert.notEqual(resumed.hash, first);
  assert.ok(resumed.regression?.red && resumed.regression.green);
  assert.equal(resumed.after?.filter((r) => r.actual === r.expected).length, 7);
  assert.ok(intact(resumed));
  assert.match(
    answer(resumed, 'What happened during correction?').message,
    /1 repair intent and 1 correction intent. It saved 2 patches/,
  );
  assert.match(briefing(resumed), /one correction/);
  assert.ok(report(resumed).includes(first!));
  await checkProposal(resumed, undefined, async () => assert.fail('Duplicate call'));
  assert.equal(resumed.events.filter((e) => e.step === 'patch').length, 2);
  const copy = reviewCopy({
    ...resumed,
    state: 'held',
    review: 'Private notes',
    decision: 'Needs analysis',
  });
  assert.deepEqual(
    copy.events.filter((e) => e.step === 'patch').map((e) => e.detail),
    [first, resumed.hash],
  );
  assert.doesNotMatch(JSON.stringify(copy), /Private notes|Private request/);
  const old = join(folder(s.id), 'first-proposal', s.source);
  assert.equal(readFileSync(old, 'utf8'), implementation('floor'));
  writeFileSync(old, 'changed');
  assert.equal(intact(resumed), false);
});
test('a second failing repair never triggers a third proposal', async () => {
  const s = attempt();
  await checkProposal(s, undefined, async (dir, _feedback, source) => {
    writeFileSync(join(dir, source), implementation('round'));
  });
  assert.ok(s.after?.some((r) => r.actual !== r.expected));
  assert.equal(s.correction?.state, 'checked');
  assert.match(briefing(s), /Local checks are incomplete or failing/);
  assert.doesNotMatch(briefing(s), /until its SonarQube/);
  await checkProposal(load(s.id), undefined, async () => assert.fail('Third call'));
});
test('a written correction survives a lost response without another write or approval', async () => {
  const s = attempt();
  await assert.rejects(
    checkProposal(s, undefined, async (dir, _facts, source) => {
      writeFileSync(join(dir, source), implementation('ceil'));
      throw Error('Lost response');
    }),
    /Lost response/,
  );
  const resumed = await work(s.id);
  assert.equal(resumed.state, 'held');
  assert.match(resumed.decision!, /Correction unconfirmed/);
  assert.equal(readFileSync(join(folder(s.id), 'correction', s.source), 'utf8'), implementation('ceil'));
  assert.equal(readFileSync(join(folder(s.id), 'candidate', s.source), 'utf8'), implementation('floor'));
  assert.equal(resumed.events.filter((e) => e.step === 'patch').length, 1);
  assert.equal(resumed.hash, s.hash);
  assert.equal(resumed.events.filter((e) => e.step === 'correction-intent').length, 1);
  assert.deepEqual(await work(s.id), resumed);
});
test('a correction cannot replace a proven regression or write a protected file', async () => {
  for (const file of ['regression.test.mjs', 'legacy.mjs']) {
    const s = attempt();
    await assert.rejects(
      checkProposal(s, undefined, async (dir) => {
        writeFileSync(join(dir, file), 'unexpected');
      }),
      /changed/,
    );
    assert.ok(intact(load(s.id)));
    assert.equal((await work(s.id)).state, 'held');
  }
});
test('an ineffective regression may be replaced, but cancellation prevents promotion', async () => {
  const s = attempt(true, 'ceil', regression.replace('61),2', '0),0'));
  const controller = new AbortController();
  await assert.rejects(
    checkProposal(s, controller.signal, async (dir, _f, _s, testFile, _signal, policy) => {
      assert.equal(policy, 'replace');
      writeFileSync(join(dir, testFile), regression);
      controller.abort();
    }),
    { name: 'AbortError' },
  );
  assert.equal(load(s.id).correction?.state, 'requested');
  assert.ok(intact(s));
});
