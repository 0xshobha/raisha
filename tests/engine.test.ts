import { repairMounts } from '../src/repair.ts';
import { execFileSync } from 'node:child_process';
import { restrict, applyRestriction } from '../src/permission.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { create } from '../src/assignment.ts';
import { work } from '../src/engine.ts';
import { lock, load, save, folder, record } from '../src/store.ts';
import { range } from '../src/watch.ts';

process.env.RAISHA_HOME = mkdtempSync(join(tmpdir(), 'raisha-tests-'));
delete process.env.SONAR_PROJECT_KEY;
delete process.env.RAISHA_TARGET;
test.after(() => rmSync(process.env.RAISHA_HOME!, { recursive: true, force: true }));

const question = 'Check the time conversion only';
test('rejects authority expansion and unsafe IDs', () => {
  assert.throws(() => create({ question, mode: 'repair', path: '/' }));
  assert.throws(() => folder('../sample'));
});
test('owner can check locally with no model credentials', async () => {
  const s = create({ question, mode: 'local' });
  const result = await work(s.id);
  assert.equal(result.state, 'held');
  assert.equal(result.gate?.state, 'pending');
  assert.equal(result.baseline?.length, 7);
  assert.equal(result.patch, undefined);
  assert.deepEqual(await work(s.id), result);
});
test('a second worker cannot run the same shift concurrently', async () => {
  const { id } = create({ question, mode: 'local' });
  const release = lock(id);
  try {
    await assert.rejects(work(id), /locked/);
    assert.equal(load(id).state, 'queued');
  } finally {
    release();
  }
  assert.equal((await work(id)).state, 'held');
});
test('crash after intent does not repeat an ambiguous external action', async () => {
  const s = create({ question, mode: 'repair' });
  s.intent = true;
  s.state = 'running';
  save(s);
  const result = await work(s.id);
  assert.equal(result.state, 'held');
  assert.match(result.decision!, /confirmed patch/);
  assert.ok(!result.events.some((e) => e.step === 'resume'));
  assert.equal(result.events.filter((e) => e.step === 'intent').length, 0);
});
test('recovery preserves an unacknowledged write without promoting or repeating it', async () => {
  const s = create({ question, mode: 'repair' });
  const root = folder(s.id);
  const dir = join(root, 'candidate');
  cpSync(join(root, 'original'), dir, { recursive: true });
  s.intent = true;
  s.state = 'running';
  record(s, 'intent', 'Requested one isolated Tirion proposal');
  const written = 'export const estimateMinutes = x => Math.ceil(x / 60);';
  writeFileSync(join(dir, s.source), written);
  writeFileSync(join(dir, 'regression.test.mjs'), "import './estimate.mjs';");
  // Simulate a worker loss before the provider acknowledgement and patch record.
  for (let restart = 0; restart < 2; restart++) {
    const result = await work(s.id);
    assert.equal(result.state, 'held');
    assert.equal(result.patch, undefined);
    assert.equal(result.events.filter((e) => e.step === 'intent').length, 1);
    assert.ok(!result.events.some((e) => e.step === 'patch' || e.step === 'resume'));
    assert.equal(readFileSync(join(dir, s.source), 'utf8'), written);
    assert.notEqual(readFileSync(join(root, 'original', s.source), 'utf8'), written);
  }
});

test('audit explores distinct inputs on each pass', () => {
  const inputs = Array.from({ length: 29 }, (_, i) => range(i))
    .flat()
    .map((x) => x.input);
  assert.equal(new Set(inputs).size, 8700);
  assert.equal(inputs.at(-1), 8699);
});

test('withdrawal survives a restart and cannot broaden authority', () => {
  const s = create({ question, mode: 'repair' });
  restrict(s.id);
  assert.equal(applyRestriction(load(s.id)), true);
  assert.equal(load(s.id).mode, 'inspect');
  assert.throws(() => restrict(s.id));
  const late = create({ question, mode: 'repair' });
  late.intent = true;
  save(late);
  assert.throws(() => restrict(late.id));
});

test('repair sees one writable workspace with no enclosing checkout, settings or sibling shifts', () => {
  const s = create({ question, mode: 'repair' });
  const dir = join(folder(s.id), 'original');
  const program = `import {existsSync as has,writeFileSync} from 'node:fs';
 if(process.cwd()!=='/work'||!has('contract.md')||has('../shift.json')||has('/work/.git')||has(process.argv[1])||has(process.argv[2])) process.exit(1);
 writeFileSync('example.mjs','ok');`;
  execFileSync(
    '/usr/bin/bwrap',
    [
      ...repairMounts(dir, process.execPath),
      '/tools/tirion',
      '--input-type=module',
      '-e',
      program,
      process.cwd(),
      folder(s.id),
    ],
    { env: {} },
  );
  assert.equal(load(s.id).id, s.id);
});

import { requestPause } from '../src/permission.ts';
import { resetFailure } from '../src/engine.ts';
test('owner pause persists the Omega investigation and resumes verification once without a second investigation', async (t) => {
  const s = create({ question, mode: 'inspect' });
  const old = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'offline-replay';
  t.after(() => {
    if (old === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = old;
  });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    if (calls === 1) requestPause(s.id, load(s.id).attempt!);
    const chunk = {
      choices: [
        { index: 0, delta: { content: calls === 1 ? 'Investigation' : 'Review' }, finish_reason: 'stop' },
      ],
    };
    return new Response('data: ' + JSON.stringify(chunk) + '\n\n', {
      headers: { 'Content-Type': 'text/event-stream' },
    });
  });
  const paused = await work(s.id);
  assert.equal(paused.state, 'paused');
  assert.equal(calls, 1);
  assert.ok(!paused.intent && !paused.patch);
  assert.equal((await work(s.id)).state, 'paused');
  resetFailure(s.id);
  const done = await work(s.id);
  assert.equal(done.state, 'held');
  assert.equal(done.assessment, 'Investigation');
  assert.equal(done.review, 'Review');
  assert.equal(calls, 2);
  assert.equal(done.events.filter((e) => e.step === 'assessment').length, 1);
  assert.throws(() => requestPause(s.id, paused.attempt!));
});
