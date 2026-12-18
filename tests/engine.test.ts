import { repairMounts } from '../src/repair.ts';
import { execFileSync } from 'node:child_process';
import { restrict, applyRestriction } from '../src/permission.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { create } from '../src/assignment.ts';
import { work } from '../src/engine.ts';
import { lock, load, save, folder } from '../src/store.ts';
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
  assert.equal(result.events.filter((e) => e.step === 'intent').length, 0);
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
