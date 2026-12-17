import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { create } from '../src/assignment.ts';
import { load, save, lock, folder } from '../src/store.ts';
import { startupAction } from '../src/recovery.ts';
import { work } from '../src/engine.ts';

const home = mkdtempSync(join(tmpdir(), 'raisha-startup-'));
process.env.RAISHA_HOME = home;
delete process.env.RAISHA_TARGET;
delete process.env.RAISHA_VAULT;
test.after(() => rmSync(home, { recursive: true, force: true }));
const question = 'Measure the sample contract';

test('startup skips old, repeated, terminal, CLI and provider work', () => {
  const s = create({ question, mode: 'local' });
  assert.equal(startupAction(s), undefined);
  assert.throws(() => create({ question, mode: 'local', webMode: 'local' }));
  s.webMode = 'local';
  assert.equal(startupAction(s), 'check');
  assert.equal(startupAction(s, Date.parse(s.createdAt) + 3600001), undefined);
  assert.equal(startupAction({ ...s, state: 'cancelled' }), undefined);
  assert.equal(
    startupAction({ ...s, events: [{ at: s.createdAt, step: 'restart', detail: '' }] }),
    undefined,
  );
  for (const mode of ['inspect', 'repair'] as const)
    assert.equal(startupAction({ ...s, mode, webMode: mode }), undefined);
});

test('automatic recovery respects the shift lock, holds uncertain edits and detects drift', async () => {
  const s = create({ question, mode: 'repair' }, false, 'web');
  s.state = 'running';
  s.intent = true;
  save(s);
  const interrupted = load(s.id);
  const release = lock(s.id);
  try {
    await assert.rejects(work(s.id, undefined, true), /locked/);
  } finally {
    release();
  }
  assert.deepEqual(load(s.id), interrupted);
  const held = await work(s.id, undefined, true);
  assert.equal(held.state, 'held');
  assert.equal(held.events.length, s.events.length + 1);
  assert.equal(held.events.at(-1)?.step, 'held');
  const other = create({ question, mode: 'local' }, false, 'web');
  writeFileSync(join(folder(other.id), 'original', 'contract.md'), 'changed');
  const invalid = await work(other.id, undefined, true);
  assert.equal(invalid.invalid, true);
  assert.equal(invalid.baseline, undefined);
});

test('a killed local worker recovers from its durable baseline on server startup exactly once', async (t) => {
  const s = create({ question, mode: 'local' }, false, 'web');
  const child = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      `
 import fs from 'node:fs';
 import {work} from './src/engine.ts';
 const rename=fs.renameSync;
 fs.renameSync=(from,to)=>{
   rename(from,to);
   if(to.endsWith('/shift.json') && JSON.parse(fs.readFileSync(to,'utf8')).baseline)
     process.kill(process.pid,'SIGKILL');
 };
 await work(process.argv[1]);
 `,
      s.id,
    ],
    { env: { PATH: process.env.PATH, RAISHA_HOME: home }, timeout: 15000 },
  );
  assert.equal(child.signal, 'SIGKILL');
  const interrupted = load(s.id);
  assert.equal(interrupted.state, 'running');
  assert.equal(interrupted.baseline?.length, 7);
  assert.equal(interrupted.gate, undefined);
  const { server } = await import('../src/server.ts');
  t.after(() => server.close());
  const boot = () => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  await boot();
  const done = load(s.id);
  assert.equal(done.state, 'held');
  assert.equal(done.gate?.state, 'pending');
  assert.match(done.gate!.reason, /restarted/);
  assert.deepEqual(done.baseline, interrupted.baseline);
  for (const step of ['baseline', 'restart', 'resume'])
    assert.equal(done.events.filter((e) => e.step === step).length, 1);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await boot();
  assert.deepEqual(load(s.id), done);
});
