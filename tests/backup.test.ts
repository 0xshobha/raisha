import { spawnSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Agenda } from '../src/agenda.ts';
import { Connections } from '../src/connections.ts';
import { backup, restore, verifyBackup } from '../src/backup.ts';

function setup(t: test.TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'raisha-recovery-'));
  const path = (name: string) => join(dir, name);
  const v = new Connections('');
  const app = new Agenda(path('original'), v);
  t.after(() => {
    app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { path, v, app, file: path('saved.raisha'), key: path('recovery.key'), home: path('restored') };
}

test('encrypted backup of an open agenda restores tasks, schedules and deduplication without permissions', async (t) => {
  const { path, v, app, file, key, home } = setup(t);
  v.status = () => ({ gmail: false, slack: false, discord: true, telegram: false });
  v.poll = async () => ({
    items: [{ id: 'a'.repeat(64), text: 'private message' }],
    bound: 'private-chat',
    cursor: '1',
  });
  await app.apply({ action: 'routine', job: 'discord', op: 'run' });
  await app.apply({ action: 'routine', job: 'discord', op: 'enable' });
  await app.apply({ action: 'replies', feed: 'discord', enable: true });
  await app.apply({ action: 'schedule', job: 'brief', time: '09:35', weekdays: true });
  await app.apply({
    action: 'add',
    title: 'private task',
    starred: true,
    note: 'private note',
    due: Date.now() + 100000,
    repeat: 'weekdays',
  });
  const recurring = app.view().tasks[0];
  await app.apply({ action: 'task', id: recurring.id, version: 0, op: 'snooze' });
  assert.equal(app.view().tasks[0].scheduledDue, recurring.due);
  await app.apply({ action: 'add', title: 'archived' });
  const first = app.view().tasks[0];
  await app.apply({ action: 'task', id: first.id, version: first.version, op: 'archive' });
  const before = app.view();
  assert.equal(backup(file, key, path('original')), 3);
  assert.equal(statSync(key).mode & 0o777, 0o600);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.doesNotMatch(
    readFileSync(file).toString(),
    /private task|private note|private message|private-chat/,
  );
  assert.throws(() => backup(file, key, path('original')));
  await app.apply({ action: 'add', title: 'after snapshot' });
  assert.equal(restore(file, key, home), 3);
  const restored = new Agenda(home, new Connections(''));
  t.after(() => restored.close());
  assert.ok(restored.needsPair());
  assert.deepEqual(restored.view().tasks, before.tasks);
  assert.deepEqual(restored.view().jobs.brief.schedule, before.jobs.brief.schedule);
  for (const job of Object.values(restored.view().jobs)) {
    assert.equal(job.enabled, false);
    assert.equal(job.lease, undefined);
    assert.equal(job.repliesSince, undefined);
  }
  assert.equal(restored.view().alerts.enabled, false);
  assert.equal(restored.view().history.length, 0);
  assert.throws(() => restore(file, key, home));
  assert.throws(() => restore(file, key, path('original')));
  assert.equal(app.view().tasks.length, 4);
  const db = new DatabaseSync(join(home, 'personal', 'agenda.sqlite'), { readOnly: true });
  try {
    assert.equal(db.prepare('SELECT count(*) AS n FROM dmTasks').get()?.n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM seen').get()?.n, 1);
    assert.doesNotMatch(String(db.prepare('SELECT state FROM agenda').get()?.state), /private-chat/);
  } finally {
    db.close();
  }
  const reconnect = new Agenda(home, v);
  t.after(() => reconnect.close());
  await reconnect.apply({ action: 'routine', job: 'discord', op: 'run' });
  assert.equal(reconnect.view().tasks.length, 3);
});

test('wrong keys, corruption, symlinks and unsafe permissions fail before creating the recovery home', (t) => {
  const { path, file, key, home } = setup(t);
  const save = (name: string, k = key) => backup(name, k, path('original'));
  save(file);
  save(path('next.raisha'));
  assert.equal(restore(path('next.raisha'), key, path('next')), 0);
  save(path('another.raisha'), path('another.key'));
  assert.throws(() => restore(file, path('another.key'), home));
  symlinkSync(key, path('alias'));
  assert.throws(() => restore(file, path('alias'), home));
  chmodSync(key, 0o644);
  assert.throws(() => restore(file, key, home));
  chmodSync(key, 0o600);
  const bytes = readFileSync(file);
  bytes[bytes.length - 18] ^= 1;
  writeFileSync(file, bytes);
  assert.throws(() => restore(file, key, home));
  assert.equal(existsSync(home), false);
  assert.throws(() => backup(path('blank.raisha'), key, path('missing')));
  assert.equal(existsSync(path('missing')), false);
});

test('a copied backup can be checked offline without creating a recovery home or changing files', async (t) => {
  const { app, file, key, path } = setup(t);
  await app.apply({ action: 'add', title: 'private appointment', note: 'private note' });
  backup(file, key, path('original'));
  await app.apply({ action: 'add', title: 'added later' });
  const copy = path('copy.raisha');
  const bytes = readFileSync(file);
  writeFileSync(copy, bytes, { mode: 0o600 });
  const before = readdirSync(path('.'));
  assert.equal(verifyBackup(copy, key), 1);
  assert.deepEqual(readFileSync(copy), bytes);
  assert.deepEqual(readdirSync(path('.')), before);
  assert.equal(app.view().tasks.length, 2);
  assert.throws(() => verifyBackup(copy, path('missing.key')));
  assert.ok(!existsSync(path('missing.key')));
  writeFileSync(copy, bytes.subarray(0, -1));
  assert.throws(() => verifyBackup(copy, key));
});

test('backup verification CLI reports only counts and fails closed on damaged input', async (t) => {
  const { app, path, file, key } = setup(t);
  await app.apply({ action: 'add', title: 'sensitive test title' });
  backup(file, key, path('original'));
  const verify = () =>
    spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'verify-backup', file, key], {
      env: { PATH: process.env.PATH, HOME: path('.'), RAISHA_HOME: path('unused') },
      encoding: 'utf8',
      timeout: 30000,
    });
  const good = verify();
  assert.equal(good.status, 0);
  assert.match(good.stdout, /verified in memory.*1 task/);
  const damaged = readFileSync(file);
  damaged[damaged.length - 1] ^= 1;
  writeFileSync(file, damaged);
  const bad = verify();
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Agenda operation failed/);
  assert.equal(bad.stdout, '');
  assert.ok(!existsSync(path('unused')));
  for (const r of [good, bad]) {
    const out = r.stdout + r.stderr;
    assert.doesNotMatch(out, /sensitive test title/);
    assert.ok(!out.includes(file) && !out.includes(key));
  }
});
