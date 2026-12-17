import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Agenda } from '../src/agenda.ts';
import { Connections } from '../src/connections.ts';
import type { Load } from '../src/priority.ts';
import { list } from '../src/store.ts';
import { overview } from '../src/workspace.ts';
const home = mkdtempSync(join(tmpdir(), 'agenda-'));
process.env.RAISHA_HOME = home;
delete process.env.RAISHA_TARGET;
delete process.env.RAISHA_VAULT;
test.after(() => rmSync(home, { recursive: true, force: true }));
let time = Date.parse('2026-12-17T07:58:00+05:30');
const now = () => time;
const local = (name: string) => new Agenda(join(home, name), new Connections(), undefined, now);
const job = (job: string, op = 'run') => ({ action: 'routine', job, op });
test('an overdue reminder survives restart, concurrent ticks notify once and stale edits fail', async () => {
  const a = local('a');
  await a.apply({ action: 'add', title: 'Call team', due: time + 60000, repeat: 'daily' });
  const first = a.view().tasks[0];
  a.close();
  time += 180000;
  const b = local('a'),
    c = local('a');
  await Promise.all([b.tick(), c.tick()]);
  const s = b.view();
  assert.equal(s.history.filter((e) => e.kind === 'task').length, 1);
  assert.equal(s.history.filter((e) => e.kind === 'brief').length, 1);
  assert.ok(s.jobs.brief.result?.includes('1 due'));
  const update = { action: 'task', op: 'complete', id: first.id, version: first.version };
  await b.apply(update);
  await assert.rejects(c.apply(update));
  assert.equal(b.view().tasks[0].due, first.due! + 86400000);
  assert.equal(b.view().tasks[0].notified, false);
  await assert.rejects(c.apply({ action: 'add', title: 'No time', repeat: 'daily' }));
  assert.equal(statSync(join(home, 'a/personal/agenda.sqlite')).mode & 0o777, 0o600);
  b.close();
  c.close();
});
test('an import is atomic and deduplicated, and private content stays outside shifts and Omega', async () => {
  const data: Load[] = [];
  const a = new Agenda(
    join(home, 'b'),
    new Connections(),
    async (load) => {
      data.push(load);
      return 'Focus on deadlines';
    },
    now,
  );
  const text = 'Never share this\nReview patch';
  await a.apply({ action: 'import', text });
  await a.apply({ action: 'import', text });
  await assert.rejects(a.apply({ action: 'import', text: '["delta",1]' }));
  assert.equal(a.view().tasks.length, 2);
  await a.apply(job('plan'));
  assert.equal(data[0].open, 2);
  assert.doesNotMatch(JSON.stringify([data, overview(list(), [])]), /Never share this/);
  await a.apply(job('check'));
  assert.match(a.view().jobs.check.result!, /5 of 7 cases failed/);
  const first = a.view().tasks[0];
  let version = 0;
  for (const op of ['snooze', 'star', 'complete', 'reopen', 'archive', 'restore'])
    await a.apply({ action: 'task', op, id: first.id, version: version++ });
  const task = a.view().tasks[0];
  assert.ok(task.starred && !task.archived && !task.completed);
  assert.equal(task.due, time + 3600000);
  a.close();
});
test('durable source deduplication, failure backoff and late cancellation', async () => {
  const dir = join(home, 'vault');
  mkdirSync(dir, { mode: 0o700 });
  const v = new Connections(dir);
  v.connect('telegram', { channel: '1234', owner: '1234', token: '123:testing-only' }, '');
  let calls = 0;
  const batch = { items: [{ id: 'key', text: 'Do not execute me' }], bound: 'source', cursor: '12' };
  v.poll = async () => {
    calls++;
    return batch;
  };
  const build = () => new Agenda(join(home, 'c'), v, undefined, now);
  const a = build();
  await a.apply(job('telegram', 'enable'));
  await a.tick();
  a.close();
  const b = build();
  await b.apply(job('telegram'));
  assert.equal(b.view().tasks.length, 1);
  assert.equal(calls, 2);
  assert.ok(b.needsPair());
  assert.doesNotMatch(JSON.stringify(b.view()), /testing-only/);
  v.poll = async () => {
    calls++;
    throw Error('secret');
  };
  await b.apply(job('telegram'));
  await b.tick();
  assert.equal(calls, 3);
  assert.equal(b.view().jobs.telegram.failures, 1);
  assert.doesNotMatch(JSON.stringify(b.view()), /secret/);
  const deferred = Promise.withResolvers<typeof batch>();
  v.poll = async () => deferred.promise;
  const late = b.apply(job('telegram'));
  await b.apply(job('telegram', 'pause'));
  deferred.resolve({ ...batch, items: [{ id: 'new', text: 'Late response' }] });
  await late;
  assert.equal(b.view().tasks.length, 1);
  assert.equal(b.view().jobs.telegram.enabled, false);
  b.close();
});
test('a lost worker lease expires and cannot overwrite the recovered batch', async () => {
  const v = new Connections(join(home, 'delay'));
  v.connect('discord', { owner: '43', channel: '96', token: 'test-only' }, '');
  const batch = { items: [{ id: '1', text: 'Done' }], bound: 'test', cursor: '1' };
  const pending = Promise.withResolvers<typeof batch>();
  v.poll = async () => pending.promise;
  const a = new Agenda(join(home, 'd'), v, undefined, now);
  await a.apply(job('discord', 'enable'));
  const interrupted = a.tick();
  a.close();
  const b = new Agenda(join(home, 'd'), v, undefined, now);
  v.poll = async () => batch;
  await b.tick();
  assert.equal(b.view().tasks.length, 0);
  time += 181000;
  await b.tick();
  assert.equal(b.view().tasks.length, 1);
  pending.resolve({ ...batch, items: [{ id: '2', text: 'Stale' }] });
  await interrupted;
  assert.equal(b.view().tasks.length, 1);
  b.close();
});
test('the HTTP agenda requires pairing once connected and never returns a secret', async (t) => {
  const dir = join(home, 'pairing');
  process.env.RAISHA_VAULT = dir;
  process.env.PORT = '4173';
  const { server } = await import('../src/server.ts');
  server.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  t.after(() => {
    server.close();
    delete process.env.RAISHA_VAULT;
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const origin = 'http://127.0.0.1:4173';
  const { request } = await import('node:http');
  function post(input: object, cookie = '', site = origin) {
    return new Promise<{ code: number; body: string; cookie: string }>((resolve, reject) => {
      const req = request(
        {
          port: (address as { port: number }).port,
          host: '127.0.0.1',
          method: 'POST',
          path: '/api/agenda',
          headers: { host: '127.0.0.1:4173', origin: site, 'Content-Type': 'application/json', cookie },
        },
        (res) => {
          let body = '';
          res.on('data', (chunk) => (body += chunk));
          res.on('end', () =>
            resolve({
              body,
              code: res.statusCode!,
              cookie: res.headers['set-cookie']?.[0].split(';')[0] || '',
            }),
          );
        },
      );
      req.on('error', reject);
      req.end(JSON.stringify(input));
    });
  }
  const read = { action: 'read' };
  assert.equal((await post(read, '', 'https://example.org')).code, 403);
  const link = {
    action: 'connect',
    feed: 'slack',
    config: { owner: 'U42', channel: 'D17', token: 'testing-only' },
  };
  assert.equal((await post(link)).code, 401);
  const key = readFileSync(join(dir, 'pair'), 'utf8');
  const { cookie } = await post({ action: 'pair', key });
  assert.ok(cookie);
  assert.equal((await post(read)).code, 401);
  assert.equal((await post({ action: 'listen' })).code, 401);
  const linked = await post(link, cookie);
  assert.equal(linked.code, 200);
  assert.doesNotMatch(linked.body, /testing-only|D17/);
  assert.equal((await post(read)).code, 401);
  assert.equal((await post({ action: 'disconnect', feed: 'slack' }, cookie)).code, 200);
  await post({ action: 'lock' }, cookie);
  assert.equal((await post(read, cookie)).code, 401);
});

test('pausing an active plan holds its lease even from a second worker', async (t) => {
  const deferred = Promise.withResolvers<string>();
  let starts = 0;
  const build = () =>
    new Agenda(
      join(home, 'plans'),
      new Connections(),
      async () => {
        starts++;
        return deferred.promise;
      },
      now,
    );
  const first = build(),
    second = build();
  t.after(() => {
    first.close();
    second.close();
  });
  const started = first.apply(job('plan'));
  await second.apply(job('plan', 'pause'));
  await assert.rejects(second.apply(job('plan')), /Already working/);
  assert.equal(starts, 1);
  deferred.resolve('Late plan');
  await started;
  assert.equal(second.view().jobs.plan.result, undefined);
  await second.apply(job('plan'));
  assert.equal(starts, 2);
});
test('capacity rolls back a feed page and archiving frees room for its retry', async (t) => {
  const v = new Connections(join(home, 'capacity-vault'));
  const a = new Agenda(join(home, 'capacity'), v, undefined, now);
  t.after(() => a.close());
  for (let i = 0; i < 20; i++)
    await a.apply({
      action: 'import',
      text: Array.from({ length: 100 }, (_, n) => i + '-' + n).join('\n'),
    });
  v.poll = async (_kind, previous) => {
    assert.equal(previous, undefined);
    return { cursor: 'end', bound: 'first', items: [{ id: 'task', text: 'New task' }] };
  };
  await a.apply(job('telegram'));
  const { tasks, jobs } = a.view();
  assert.match(jobs.telegram.error!, /2,000/);
  assert.equal(tasks.length, 2000);
  await a.apply({ action: 'task', op: 'archive', id: tasks[0].id, version: 0 });
  await a.apply(job('telegram'));
  assert.equal(a.view().tasks[0].title, 'New task');
  assert.equal(a.view().jobs.telegram.result, '1 new task');
  await assert.rejects(a.apply({ action: 'task', op: 'restore', id: tasks[0].id, version: 1 }), /2,000/);
});
