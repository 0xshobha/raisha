import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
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
  assert.match(s.jobs.brief.result!, /^1 open task · 1 due · 0 priorities/);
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
  await assert.rejects(a.apply(job('telegram', 'enable')), /private message/);
  await a.apply(job('telegram'));
  await a.apply(job('telegram', 'enable'));
  await a.tick();
  a.close();
  const b = build();
  await b.apply(job('telegram'));
  assert.equal(b.view().tasks.length, 1);
  assert.equal(calls, 3);
  assert.ok(b.needsPair());
  assert.doesNotMatch(JSON.stringify(b.view()), /testing-only/);
  v.poll = async () => {
    calls++;
    throw Error('secret');
  };
  await b.apply(job('telegram'));
  await b.tick();
  assert.equal(calls, 4);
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
test('scheduled Discord imports keep the latest tasks first across a restart and overlapping pages', async (t) => {
  const dir = join(home, 'discord-restart');
  let at = Date.parse('2026-12-17T11:00:00+05:30');
  const after: (string | null)[] = [];
  const batches = [[103, 102, 101], [105, 104, 103], []];
  const read: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/channels/77'))
      return Response.json({ id: '77', type: 1, recipients: [{ id: '17' }] });
    assert.ok(url.pathname.endsWith('/channels/77/messages'));
    after.push(url.searchParams.get('after'));
    const batch = batches.shift();
    assert.ok(batch);
    return Response.json(
      batch.map((id) => ({
        id: String(id),
        channel_id: '77',
        author: { id: '17' },
        content: 'Message ' + id,
      })),
    );
  };
  const open = () => new Agenda(dir, new Connections(join(dir, 'keys'), read), undefined, () => at);
  const first = open();
  try {
    first.vault.connect('discord', { owner: '17', channel: '77', token: 'test-only' }, '');
    await first.apply(job('discord', 'enable'));
    await first.tick();
    assert.equal(first.view().jobs.discord.next, at + 300000);
  } finally {
    first.close();
  }
  const resumed = open();
  t.after(() => resumed.close());
  at += 299999;
  await resumed.tick();
  assert.deepEqual(after, [null]);
  at++;
  await resumed.tick();
  assert.equal(resumed.view().jobs.discord.result, '2 new tasks');
  at += 300000;
  await resumed.tick();
  assert.deepEqual(after, [null, '103', '105']);
  assert.equal(resumed.view().jobs.discord.result, '0 new tasks');
  assert.deepEqual(
    resumed.view().tasks.map((task) => task.title),
    [105, 104, 103, 102, 101].map((id) => 'Message ' + id),
  );
});

async function webAgenda(t: import('node:test').TestContext, name: string, withVault = true) {
  const dir = join(home, name, 'keys');
  process.env.RAISHA_HOME = join(home, name);
  if (withVault) process.env.RAISHA_VAULT = dir;
  else delete process.env.RAISHA_VAULT;
  process.env.PORT = '4173';
  const { server } = await import('../src/server.ts');
  server.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  t.after(() => {
    server.close();
    process.env.RAISHA_HOME = home;
    delete process.env.RAISHA_VAULT;
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const origin = 'http://127.0.0.1:4173';
  const { request } = await import('node:http');
  function post(input: object | undefined, cookie = '', site = origin, path = '/api/agenda') {
    return new Promise<{ code: number; body: string; cookie: string; location?: string }>(
      (resolve, reject) => {
        const req = request(
          {
            port: (address as { port: number }).port,
            host: '127.0.0.1',
            method: input ? 'POST' : 'GET',
            path,
            headers: { host: '127.0.0.1:4173', origin: site, 'Content-Type': 'application/json', cookie },
          },
          (res) => {
            let body = '';
            res.on('data', (chunk) => (body += chunk));
            res.on('end', () =>
              resolve({
                body,
                code: res.statusCode!,
                location: res.headers.location,
                cookie: res.headers['set-cookie']?.[0].split(';')[0] || '',
              }),
            );
          },
        );
        req.on('error', reject);
        req.end(JSON.stringify(input));
      },
    );
  }
  return { dir, post, origin };
}
test('the HTTP agenda requires pairing once connected and never returns a secret', async (t) => {
  const { dir, post, origin } = await webAgenda(t, 'pairing');
  const read = { action: 'read' };
  assert.equal((await post(read, '', 'https://example.org')).code, 403);
  const link = {
    action: 'connect',
    feed: 'slack',
    config: { owner: 'U42', channel: 'D17', token: 'xoxb-testing-only' },
  };
  assert.equal((await post(link)).code, 401);
  assert.equal((await post({ action: 'verify', feed: 'discord' })).code, 401);
  assert.equal((await post({ action: 'alerts', enable: true })).code, 401);
  assert.equal(
    (await post({ action: 'contractAccess', feed: 'telegram', digest: 'a'.repeat(64) })).code,
    401,
  );
  const key = readFileSync(join(dir, 'pair'), 'utf8');
  const { cookie } = await post({ action: 'pair', key });
  assert.ok(cookie);
  assert.equal((await post({ goal: 'private' }, '', origin, '/api/goal')).code, 401);
  assert.equal((await post({ goal: ' ' }, cookie, origin, '/api/goal')).code, 400);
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

function privateChat(name: string, reply: () => Promise<Response>) {
  const bodies: string[] = [];
  const vault = new Connections(join(home, name + '-vault'), async (url, options) => {
    if (String(url).endsWith('/getMe'))
      return Response.json({ ok: true, result: { id: 123, is_bot: true } });
    if (String(url).includes('/getUpdates?'))
      return Response.json({
        ok: true,
        result: [
          {
            update_id: 17,
            message: {
              message_id: 1,
              from: { id: 45, is_bot: false },
              chat: { id: 45, type: 'private' },
              text: 'Private chat task',
            },
          },
        ],
      });
    assert.equal(options?.redirect, 'error');
    assert.equal(options?.method, 'POST');
    assert.ok(String(url).endsWith('/sendMessage'));
    bodies.push(String(options?.body));
    return reply();
  });
  vault.connect('telegram', { token: '123:dummy-only', owner: '45', channel: '45' }, '');
  const create = () => new Agenda(join(home, name), vault, undefined, now);
  return { create, bodies };
}
const alerts = { action: 'alerts', enable: true };
test('only the opted-in private chat gets one aggregate alert after simultaneous ticks and restarts', async () => {
  const { create, bodies } = privateChat('confirmed', async () =>
    Response.json({ ok: true, result: { message_id: 32, chat: { id: 45, type: 'private' } } }),
  );
  const a = create();
  await assert.rejects(a.apply(alerts));
  await a.apply(job('telegram'));
  await a.apply({ action: 'add', title: 'Before opt-in', due: time });
  await a.tick();
  assert.equal(bodies.length, 0);
  await a.apply(alerts);
  for (const title of ['Private A', 'Private B']) await a.apply({ action: 'add', title, due: time + 1 });
  const b = create();
  time += 2;
  await Promise.all([a.tick(), b.tick()]);
  a.close();
  b.close();
  const c = create();
  await c.tick();
  await c.tick();
  assert.equal(bodies.length, 1);
  assert.equal(JSON.parse(bodies[0]).chat_id, 45);
  assert.match(bodies[0], /2 reminders/);
  assert.doesNotMatch(bodies[0], /Private|dummy/);
  assert.deepEqual(c.view().alerts.latest, { count: 2, receipt: '32', at: time });
  c.disconnect('telegram');
  assert.equal(c.view().alerts.enabled, false);
  assert.equal(c.view().alerts.verified, false);
  c.close();
});
test('an unexpected Telegram recipient never produces a receipt or an automatic retry', async () => {
  const { create, bodies } = privateChat('wrong', async () =>
    Response.json({ ok: true, result: { message_id: 99, chat: { id: 66, type: 'private' } } }),
  );
  const a = create();
  await a.apply(job('telegram'));
  await a.apply(alerts);
  await a.apply({ action: 'add', title: 'Private work', due: time });
  await a.tick();
  assert.equal(a.view().alerts.latest?.receipt, null);
  assert.equal(a.view().alerts.enabled, false);
  await a.apply(alerts);
  await a.tick();
  assert.equal(bodies.length, 1);
  a.close();
});
test('crash after dispatch leaves an unconfirmed receipt and suppresses duplicate sends', async () => {
  const suspended = Promise.withResolvers<Response>();
  const { create, bodies } = privateChat('lost', () => suspended.promise);
  const a = create();
  await a.apply(job('telegram'));
  await a.apply(alerts);
  await a.apply({ action: 'add', title: 'Private work', due: time });
  const pending = a.tick();
  assert.equal(bodies.length, 1);
  a.close();
  const b = create();
  await b.tick();
  assert.equal(b.view().alerts.latest?.receipt, null);
  suspended.reject(Error('lost'));
  await pending;
  await b.tick();
  assert.equal(bodies.length, 1);
  b.close();
});

test('pair, authorize, import all four feeds, retry, disconnect and relock over loopback HTTP', async (t) => {
  const profile = { emailAddress: 'test@example.org' };
  const id = '17',
    channel = '77',
    owner = 'U99',
    bot = { id: 123, is_bot: true };
  const dm = { type: 'private', id: 17 };
  const mail = {
    id: 'a1',
    labelIds: ['STARRED'],
    payload: { headers: [{ name: 'Subject', value: 'Mail task' }] },
  };
  const responses: Record<string, unknown> = {
    'oauth2.googleapis.com/token': {
      access_token: 'test-access',
      refresh_token: 'test-refresh',
      scope: 'https://www.googleapis.com/auth/gmail.metadata',
    },
    'gmail.googleapis.com/gmail/v1/users/me/profile': profile,
    'gmail.googleapis.com/gmail/v1/users/me/messages': { messages: [{ id: mail.id, threadId: 'th' }] },
    'gmail.googleapis.com/gmail/v1/users/me/messages/a1': mail,
    'api.telegram.org/bot123:dummy-only/getWebhookInfo': { ok: true, result: { url: '' } },
    'discord.com/api/v10/users/@me': { bot: true },
    'slack.com/api/auth.test': { ok: true, bot_id: 'B77' },
    'api.telegram.org/bot123:dummy-only/getMe': { ok: true, result: bot },
    'api.telegram.org/bot123:dummy-only/getUpdates': {
      ok: true,
      result: [
        { update_id: 6, message: { message_id: 5, chat: dm, from: { id: 17 }, text: 'Telegram task' } },
      ],
    },
    'discord.com/api/v10/channels/77': { id: channel, type: 1, recipients: [{ id }] },
    'discord.com/api/v10/channels/77/messages': [
      { id: '48', author: { id }, channel_id: channel, content: 'Discord task' },
    ],
    'slack.com/api/conversations.info': { ok: true, channel: { id: 'D88', user: owner, is_im: true } },
    'slack.com/api/conversations.history': {
      ok: true,
      messages: [{ type: 'message', user: owner, text: 'Slack task', ts: '12000000.000123' }],
    },
  };
  let outages = 1;
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    const { host, pathname } = new URL(url);
    assert.equal(options.redirect, 'error');
    if (new URL(url).searchParams.get('fields') === 'resultSizeEstimate')
      return Response.json({ resultSizeEstimate: 1 });
    if (pathname.endsWith('history') && outages-- > 0) return new Response(null, { status: 429 });
    const payload = responses[host + pathname];
    assert.ok(payload);
    return Response.json(payload);
  });
  const { post, dir, origin } = await webAgenda(t, 'imports');
  const key = readFileSync(join(dir, 'pair'), 'utf8');
  const { cookie } = await post({ action: 'pair', key });
  assert.ok(cookie);
  const connect = (feed: string, config: object) => post({ action: 'connect', feed, config }, cookie);
  const client = {
    id: 'desktop.apps.googleusercontent.com',
    secret: 'test-only',
    email: profile.emailAddress,
  };
  const consent = await connect('gmail', client);
  const params = new URL(JSON.parse(consent.body).url).searchParams;
  assert.equal(params.get('redirect_uri'), origin + '/connect/google');
  const callback = '/connect/google?code=test&state=' + params.get('state');
  assert.equal((await post(undefined, '', origin, callback)).location, '/#connections/failed');
  assert.equal((await post(undefined, cookie, origin, callback)).location, '/#connections');
  assert.equal((await post(undefined, cookie, origin, callback)).location, '/#connections/failed');
  await connect('telegram', { channel: id, owner: id, token: '123:dummy-only' });
  await connect('discord', { channel, owner: id, token: 'dummy-only' });
  await connect('slack', { channel: 'D88', owner, token: 'xoxb-dummy-only' });
  const feeds = ['gmail', 'telegram', 'discord', 'slack'];
  const sync = async (feed: string) => JSON.parse((await post(job(feed), cookie)).body);
  for (const feed of feeds) {
    const res = await post({ action: 'verify', feed }, cookie);
    assert.equal(res.code, 200);
    assert.equal(JSON.parse(res.body).jobs[feed].lease.checking, true);
    const view = JSON.parse((await post({ action: 'read' }, cookie)).body);
    assert.ok(view.jobs[feed].check?.at);
    assert.equal(view.jobs[feed].check.error, undefined);
    assert.equal(view.jobs[feed].finished, undefined);
    assert.equal(view.alerts.verified, false);
    assert.deepEqual(view.tasks, []);
    assert.doesNotMatch(JSON.stringify(view), /test-refresh|test-access|dummy-only|@example|test-only/);
  }
  const failed = await sync('slack');
  assert.equal(failed.jobs.slack.failures, 1);
  for (const feed of feeds) {
    const imported = await sync(feed);
    assert.equal(imported.jobs[feed].result, '1 new task', feed);
    assert.equal((await sync(feed)).jobs[feed].result, '0 new tasks', feed);
    await post({ action: 'disconnect', feed }, cookie);
  }
  const view = await post({ action: 'read' }, cookie);
  const { tasks, connected } = JSON.parse(view.body);
  assert.deepEqual(tasks.map((t: { source: string }) => t.source).sort(), feeds.toSorted());
  assert.ok(Object.values(connected).every((v) => !v));
  assert.doesNotMatch(view.body, /test-refresh|test-access|dummy-only|@example|test-only/);
  await post({ action: 'lock' }, cookie);
  assert.equal((await post({ action: 'read' }, cookie)).code, 401);
});

test('a custom weekday schedule persists without enabling plans or replaying a missed weekend', async () => {
  let at = Date.parse('2026-12-18T21:16:30+05:30');
  const create = () => new Agenda(join(home, 'schedule'), new Connections(), undefined, () => at);
  const a = create();
  const save = { action: 'schedule', job: 'brief', time: '21:17', weekdays: true };
  for (const bad of ['25:01', '8:00', '08:61', 'NaN'])
    await assert.rejects(a.apply({ ...save, time: bad }));
  await a.apply(save);
  await a.apply({ ...save, job: 'plan' });
  assert.equal(a.view().jobs.plan.enabled, false);
  assert.equal(a.view().jobs.brief.next, at + 30000);
  a.close();
  at = Date.parse('2026-12-19T10:01:00+05:30');
  const b = create();
  await b.tick();
  assert.equal(b.view().jobs.brief.finished, undefined);
  at = Date.parse('2026-12-21T21:17:00+05:30');
  assert.equal(b.view().jobs.brief.next, at);
  await b.tick();
  assert.equal(b.view().jobs.brief.finished, at);
  assert.equal(b.view().jobs.brief.next, at + 86400000);
  b.close();
});

test('a blocked SQLite tick cannot renew the worker heartbeat, and recovery restores it', async (t) => {
  const name = 'health-check';
  let at = Date.parse('2026-12-17T12:00:00+05:30');
  const a = new Agenda(join(home, name), new Connections(), undefined, () => at);
  const lock = new DatabaseSync(join(home, name, 'personal', 'agenda.sqlite'));
  t.after(() => {
    lock.close();
    a.close();
  });
  await a.tick();
  assert.equal(a.heartbeat, at);
  const before = at;
  lock.exec('BEGIN EXCLUSIVE');
  at += 50000;
  await assert.rejects(a.tick(), /locked/i);
  assert.equal(a.heartbeat, before);
  lock.exec('ROLLBACK');
  await a.tick();
  assert.equal(a.heartbeat, at);
});
test('a lost plan is held for that occurrence only, including an overnight outage', async (t) => {
  const original = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-only';
  t.after(() => {
    if (original === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = original;
  });
  for (const delay of [86460000, 5 * 60000]) {
    let at = Date.parse('2026-12-21T07:55:00+05:30');
    const pending = Promise.withResolvers<string>();
    let attempts = 0;
    const create = () =>
      new Agenda(
        join(home, 'held-' + delay),
        new Connections(),
        async () => (++attempts === 1 ? pending.promise : 'Today'),
        () => at,
      );
    const first = create();
    await first.apply(job('plan', 'enable'));
    at += 300000;
    const started = first.tick();
    assert.equal(attempts, 1);
    first.close();
    at += delay;
    const a = create(),
      b = create();
    t.after(() => {
      a.close();
      b.close();
    });
    await Promise.all([a.tick(), b.tick()]);
    assert.equal(attempts, delay > 86400000 ? 2 : 1);
    if (delay < 86400000) {
      assert.match(a.view().jobs.plan.error!, /interrupted/);
      at = Date.parse('2026-12-22T08:01:00+05:30');
      await Promise.all([a.tick(), b.tick()]);
    }
    pending.resolve('Old');
    await started;
    assert.equal(attempts, 2);
    assert.equal(a.view().jobs.plan.result, 'Today');
    assert.equal(a.view().jobs.plan.next, Date.parse('2026-12-23T08:00:00+05:30'));
    assert.ok(a.view().history.some((e) => e.kind === 'plan' && e.detail.includes('interrupted')));
  }
});

test('Slack survives a long outage, honors a rate limit across restarts and pauses on revoked access', async (t) => {
  let at = Date.parse('2026-12-17T09:00:00+05:30');
  let attempts = 0;
  const dir = join(home, 'slack-faults');
  const client = new Connections(join(dir, 'keys'), async (input) => {
    if (String(input).includes('auth.test')) return Response.json({ ok: true, bot_id: 'B77' });
    if (String(input).includes('history')) return Response.json({ ok: true, messages: [] });
    attempts++;
    if (attempts === 1) return new Response(null, { status: 429, headers: { 'Retry-After': '720' } });
    if (attempts === 2) throw Error('private provider detail');
    if (attempts < 6) return new Response(null, { status: 503 });
    if (attempts === 6)
      return Response.json({ ok: true, channel: { id: 'D77', user: 'U42', is_im: true } });
    return Response.json({ ok: false, error: 'invalid_auth' });
  });
  client.connect('slack', { channel: 'D77', owner: 'U42', token: 'xoxb-test-only' }, '');
  const create = () => new Agenda(dir, client, undefined, () => at);
  const first = create();
  await first.apply(job('slack', 'enable'));
  await first.tick();
  assert.equal(first.view().jobs.slack.retryAt, at + 720000);
  first.close();
  const a = create();
  t.after(() => a.close());
  await a.apply(job('slack', 'pause'));
  await a.apply(job('slack', 'enable'));
  at += 719999;
  await a.tick();
  await assert.rejects(a.apply(job('slack')), /temporarily unavailable/);
  assert.equal(attempts, 1);
  for (let i = 2; i <= 6; i++) {
    const before = a.view().jobs.slack;
    assert.equal(before.enabled, true);
    assert.ok(before.next > at);
    at = before.next;
    await a.tick();
    assert.equal(attempts, i);
    assert.doesNotMatch(JSON.stringify(a.view()), /private provider/);
  }
  const success = a.view().jobs.slack;
  assert.equal(success.failures, 0);
  assert.equal(success.error, undefined);
  assert.equal(success.retryAt, undefined);
  assert.equal(success.result, '0 new tasks');
  at = success.next;
  await a.tick();
  assert.equal(a.view().jobs.slack.enabled, false);
  assert.match(a.view().jobs.slack.error!, /permissions/);
});

test('a wrong Telegram owner cannot acknowledge updates before the first private message', async (t) => {
  const path = join(home, 'new-telegram');
  const offsets: string[] = [];
  const client = new Connections(join(path, 'keys'), async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('getMe'))
      return Response.json({ ok: true, result: { is_bot: true, id: 234 } });
    offsets.push(url.searchParams.get('offset')!);
    return Response.json({
      ok: true,
      result: [
        {
          update_id: 23,
          message: {
            message_id: 8,
            chat: { type: 'private', id: 72 },
            from: { id: 72 },
            text: 'One reminder',
          },
        },
      ],
    });
  });
  const a = new Agenda(path, client, undefined, now);
  t.after(() => a.close());
  const connect = (owner: string) =>
    client.connect('telegram', { channel: owner, owner, token: '234:test-only' }, '');
  connect('73');
  await a.apply(job('telegram'));
  await a.apply(job('telegram'));
  assert.equal(a.view().tasks.length, 0);
  assert.equal(a.view().alerts.verified, false);
  assert.match(a.view().jobs.telegram.error!, /Waiting/);
  await assert.rejects(a.apply(job('telegram', 'enable')));
  a.disconnect('telegram');
  connect('72');
  await a.apply(job('telegram'));
  await a.apply(job('telegram', 'enable'));
  await a.tick();
  assert.deepEqual(offsets, ['0', '0', '0', '24']);
  assert.deepEqual(
    a.view().tasks.map((t) => t.title),
    ['One reminder'],
  );
  assert.equal(a.view().alerts.verified, true);
});

test('a background inbox request leaves the browser free to lock and can be stopped after unlocking', async (t) => {
  const unblocked = Promise.withResolvers<void>();
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    requests++;
    await new Promise((_resolve, reject) => {
      init.signal?.addEventListener(
        'abort',
        () => {
          unblocked.resolve();
          reject(Error('cancelled'));
        },
        { once: true },
      );
    });
  });
  const { post, dir } = await webAgenda(t, 'background');
  const key = readFileSync(join(dir, 'pair'), 'utf8');
  const pair = async () => (await post({ action: 'pair', key })).cookie;
  const cookie = await pair();
  const feed = 'discord';
  await post(
    { action: 'connect', feed, config: { token: 'test-only', owner: '78', channel: '79' } },
    cookie,
  );
  const result = await post({ action: 'sync', feed }, cookie);
  assert.ok(JSON.parse(result.body).jobs.discord.lease);
  assert.equal((await post({ action: 'lock' }, cookie)).code, 200);
  assert.equal((await post({ action: 'read' }, cookie)).code, 401);
  const next = await pair();
  assert.equal((await post(job(feed, 'pause'), next)).code, 200);
  await unblocked.promise;
  assert.equal(requests, 1);
  const data = JSON.parse((await post({ action: 'read' }, next)).body);
  assert.equal(data.jobs.discord.lease, undefined);
  assert.equal(data.jobs.discord.failures, 0);
  assert.equal(data.tasks.length, 0);
});

test('a disconnect cancels an access check without publishing late results', async () => {
  const pending = Promise.withResolvers<Response>();
  let requestSignal: AbortSignal | null | undefined;
  const vault = new Connections(join(home, 'keys-cancel'), async (_, init) => {
    requestSignal = init?.signal;
    return pending.promise;
  });
  vault.connect('telegram', { token: '123:dummy-only', owner: '45', channel: '45' }, '');
  const a = new Agenda(join(home, 'cancel-access'), vault, undefined, now);
  a.startCheck('telegram');
  assert.throws(() => a.startImport('telegram'), /Already working/);
  a.disconnect('telegram');
  assert.equal(requestSignal?.aborted, true);
  pending.resolve(Response.json({ ok: true, result: { id: 123, is_bot: true } }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(a.view().connected.telegram, false);
  assert.equal(a.view().jobs.telegram.check, undefined);
  assert.equal(a.view().jobs.telegram.lease, undefined);
  a.close();
});
test('provider cooldown on connection tests survives restart without exposing errors or enabling imports', async () => {
  const vault = new Connections(join(home, 'keys-rate'), async () =>
    Response.json({ error: 'private' }, { status: 429, headers: { 'Retry-After': '300' } }),
  );
  vault.connect('discord', { token: 'dummy-only', owner: '45', channel: '46' }, '');
  const create = () => new Agenda(join(home, 'test-backoff'), vault, undefined, now);
  const a = create();
  a.startCheck('discord');
  await new Promise((resolve) => setImmediate(resolve));
  a.close();
  const b = create();
  const j = b.view().jobs.discord;
  assert.equal(j.retryAt, now() + 300000);
  assert.match(j.check!.error!, /temporarily/);
  assert.doesNotMatch(JSON.stringify(j), /private|dummy-only/);
  assert.equal(j.enabled, false);
  assert.throws(() => b.startCheck('discord'), /temporarily/);
  assert.throws(() => b.startImport('discord'), /temporarily/);
  b.close();
});

test('Google failures expose only a recovery category for a current paired state', async (t) => {
  const { post, dir, origin } = await webAgenda(t, 'google-failure');
  const key = readFileSync(join(dir, 'pair'), 'utf8');
  const { cookie } = await post({ action: 'pair', key });
  const config = {
    id: 'desktop.apps.googleusercontent.com',
    secret: 'test-only',
    email: 'test@example.org',
  };
  for (const [error, reason] of [
    ['access_denied', 'consent'],
    ['temporarily_unavailable', 'temporary'],
    ['invalid_request', 'configuration'],
  ]) {
    const login = await post({ action: 'connect', feed: 'gmail', config }, cookie);
    const state = new URL(JSON.parse(login.body).url).searchParams.get('state');
    const path = '/connect/google?state=' + state + '&error=' + error + '&error_description=private';
    const res = await post(undefined, cookie, origin, path);
    assert.equal(res.location, '/#connections/failed/' + reason);
    assert.equal((await post(undefined, cookie, origin, path)).location, '/#connections/failed');
  }
});
test('a protected agenda still requires its original vault after restart', async (t) => {
  const dir = join(home, 'without-keys');
  const a = new Agenda(dir, new Connections(join(dir, 'vault')));
  a.protect();
  a.close();
  const { post } = await webAgenda(t, 'without-keys', false);
  const res = await post({ action: 'read' });
  assert.equal(res.code, 401);
  assert.deepEqual(JSON.parse(res.body), { locked: true, missingVault: true });
});

test('Slack discovery is paired, ephemeral and reveals no credentials', async (t) => {
  const channel = { id: 'D77', is_im: true, user: 'U43' };
  const data = [
    { ok: true, bot_id: 'B42' },
    { ok: true, channels: [channel] },
    { ok: true, channel },
  ];
  t.mock.method(globalThis, 'fetch', async () => Response.json(data.shift()));
  const { post, dir } = await webAgenda(t, 'discover-slack');
  const ask = { action: 'discoverSlack', token: 'xoxb-test-only' };
  assert.equal((await post(ask)).code, 401);
  const { cookie } = await post({ action: 'pair', key: readFileSync(join(dir, 'pair'), 'utf8') });
  const res = await post(ask, cookie);
  assert.equal(res.code, 200);
  assert.deepEqual(JSON.parse(res.body), { found: { owner: channel.user, channel: channel.id } });
  const state = await post({ action: 'read' }, cookie);
  assert.equal(JSON.parse(state.body).connected.slack, false);
  assert.doesNotMatch(state.body, /xoxb-|U43|D77/);
});

test('advice expires across concurrent edits, deadlines, failed refreshes and the IST day boundary', async (t) => {
  let clock = Date.parse('2026-12-17T23:58:00+05:30');
  const pending = Promise.withResolvers<string>();
  let fail = false;
  const a = new Agenda(
    join(home, 'fresh'),
    new Connections(),
    async () => {
      if (fail) throw Error('private');
      return pending.promise;
    },
    () => clock,
  );
  t.after(() => a.close());
  const plan = () => a.apply(job('plan'));
  const advice = () => a.view().jobs.plan;
  const running = plan();
  await a.apply({ action: 'add', title: 'Private task', due: clock + 60000 });
  pending.resolve('Focus');
  await running;
  assert.equal(advice().result, undefined);
  await plan();
  assert.equal(advice().result, 'Focus');
  clock += 60000;
  assert.equal(advice().result, undefined);
  await plan();
  assert.equal(advice().result, 'Focus');
  clock += 60000;
  assert.equal(advice().result, undefined);
  await plan();
  fail = true;
  await plan();
  assert.equal(advice().result, undefined);
  assert.match(advice().error!, /unavailable/);
});

function slackQueue(name: string) {
  const dir = join(home, name);
  let at = 100000;
  let recipient = 'U42';
  const requests: URLSearchParams[] = [];
  const history: Response[] = [];
  const replies: string[] = [];
  const vault = new Connections(join(dir, 'vault'), async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('auth.test')) return Response.json({ ok: true, bot_id: 'B77' });
    if (url.pathname.endsWith('info'))
      return Response.json({ ok: true, channel: { id: 'D77', user: recipient, is_im: true } });
    requests.push(url.searchParams);
    return history.shift() ?? new Response(null, { status: 500 });
  });
  const connect = () =>
    vault.connect('slack', { channel: 'D77', owner: 'U42', token: 'xoxb-test-only' }, '');
  connect();
  vault.reply = async (_feed, _bound, text) => {
    replies.push(text);
  };
  const create = () => new Agenda(dir, vault, undefined, () => at);
  let a = create();
  const run = () => a.apply(job('slack'));
  return {
    run,
    requests,
    replies,
    history,
    page(more: boolean, ...messages: [number, string][]) {
      history.push(
        Response.json({
          ok: true,
          has_more: more,
          messages: messages.map(([n, text]) => ({
            ts: n + '.000000',
            text,
            type: 'message',
            user: 'U42',
          })),
        }),
      );
      return run();
    },
    restart() {
      a.close();
      a = create();
    },
    later() {
      at += 300000;
    },
    reconnect() {
      a.disconnect('slack');
      connect();
    },
    revoke() {
      recipient = 'U99';
    },
    get app() {
      return a;
    },
  };
}

test('Slack waits for older commands across restart and backoff, then replies once in send order', async (t) => {
  const q = slackQueue('slack-ordered');
  t.after(() => q.app.close());
  await q.page(false, [101, 'First']);
  await q.app.apply({ action: 'replies', feed: 'slack', enable: true });
  await q.page(false, [102, 'Target']);
  const ref = q.replies[0].match(/([a-f0-9]{8}) ·/)![1];
  await q.page(true, [107, 'Newest private task'], [106, '!done ' + ref]);
  assert.equal(q.replies.length, 1);
  assert.match(q.app.view().jobs.slack.result!, /Catching up/);
  await q.app.apply(job('brief'));
  assert.match(q.app.view().jobs.brief.result!, /Incomplete imports.*Slack/);
  assert.doesNotMatch(JSON.stringify(q.app.view()), /Newest private task/);
  q.restart();
  q.history.push(new Response(null, { status: 429, headers: { 'Retry-After': '300' } }));
  await q.run();
  q.restart();
  await assert.rejects(q.run(), /temporarily/);
  q.later();
  await q.page(false, [105, 'Earlier private task'], [104, '!star ' + ref]);
  assert.equal(q.requests.at(-1)!.get('latest'), '106.000000');
  assert.equal(q.replies.length, 2);
  assert.match(q.replies[1], /Starred[\s\S]*No matching open task/);
  assert.doesNotMatch(q.replies[1], /private task/);
  const tasks = q.app.view().tasks;
  assert.deepEqual(
    tasks.map((t) => t.title),
    ['Newest private task', 'Earlier private task', 'Target', 'First'],
  );
  assert.equal(tasks[2].starred, true);
  assert.equal(tasks[2].completed, null);
  await q.app.apply(job('brief'));
  assert.match(q.app.view().jobs.brief.result!, /Incomplete imports.*Slack/);
  assert.match(q.replies[1], /More messages may be waiting/);
  q.restart();
  await q.page(false);
  assert.equal(q.requests.at(-1)!.get('oldest'), '107.000000');
  await q.app.apply(job('brief'));
  assert.doesNotMatch(q.app.view().jobs.brief.result!, /Incomplete imports/);
  assert.equal(q.replies.length, 2);
});

test('Slack drains long windows in bounded batches and checks the recipient before resuming', async (t) => {
  const q = slackQueue('slack-drain');
  t.after(() => q.app.close());
  await q.page(false, [101, 'First']);
  for (let n = 109; n > 102; n--) await q.page(true, [n, String(n)]);
  await q.page(false, [102, '102']);
  assert.deepEqual(
    q.app.view().tasks.map((t) => t.title),
    ['107', '106', '105', '104', '103', '102', 'First'],
  );
  assert.match(q.app.view().jobs.slack.result!, /queued/);
  q.restart();
  await q.run();
  assert.equal(q.requests.length, 9);
  assert.equal(q.app.view().tasks[0].title, '109');
  assert.match(q.app.view().jobs.slack.result!, /Checking for newer messages/);
  q.restart();
  await q.app.apply(job('brief'));
  assert.match(q.app.view().jobs.brief.result!, /Incomplete imports.*Slack/);
  await q.page(true, [120, 'Private']);
  await q.page(false, [110, 'Next']);
  assert.equal(q.requests.at(-2)!.get('oldest'), '109.000000');
  for (let n = 130; n > 123; n--) await q.page(true, [n, String(n)]);
  await q.page(false, [122, '122']);
  q.revoke();
  await q.run();
  assert.match(q.app.view().jobs.slack.error!, /recipient|selected DM/);
  assert.ok(!q.app.view().tasks.some((t) => t.title === '130'));
});

test('Slack disconnect forgets a partial page even if the same account reconnects', async (t) => {
  const q = slackQueue('slack-disconnect');
  t.after(() => q.app.close());
  await q.page(false, [101, 'Original']);
  await q.page(true, [104, 'Pending']);
  q.reconnect();
  await q.page(false, [105, 'New']);
  assert.deepEqual(
    q.app.view().tasks.map((t) => t.title),
    ['New', 'Original'],
  );
  const db = new DatabaseSync(join(home, 'slack-disconnect', 'personal', 'agenda.sqlite'), {
    readOnly: true,
  });
  try {
    assert.equal(db.prepare('SELECT count(*) AS n FROM slackPages').get()!.n, 0);
  } finally {
    db.close();
  }
});

test('on wake, daily work waits for concurrent imports and uses the committed counts once', async (t) => {
  const dir = join(home, 'wake');
  const vault = new Connections(join(home, 'wake-vault'));
  vault.connect('discord', { owner: '43', channel: '96', token: 'test-only' }, '');
  const batch = {
    items: [{ id: 'wake-message', text: 'Private overnight task' }],
    bound: 'wake',
    cursor: '1',
  };
  const pending = Promise.withResolvers<typeof batch>();
  let reads = 0;
  vault.poll = async () => {
    reads++;
    return pending.promise;
  };
  let at = Date.parse('2026-12-21T07:59:00+05:30');
  const loads: Load[] = [];
  const create = () =>
    new Agenda(
      dir,
      vault,
      async (counts) => {
        loads.push(counts);
        return 'Ready';
      },
      () => at,
    );
  const first = create();
  const old = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-only';
  try {
    await first.apply(job('plan', 'enable'));
    await first.apply(job('discord', 'enable'));
  } finally {
    if (old === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = old;
    first.close();
  }
  at += 180000;
  const a = create(),
    b = create();
  t.after(() => {
    a.close();
    b.close();
  });
  const waking = a.tick();
  await b.tick();
  assert.equal(reads, 1);
  assert.equal(b.view().jobs.brief.finished, undefined);
  assert.equal(loads.length, 0);
  pending.resolve(batch);
  await waking;
  await Promise.all([a.tick(), b.tick()]);
  assert.deepEqual(
    loads.map((l) => l.open),
    [1],
  );
  const view = b.view();
  assert.match(view.jobs.brief.result!, /^1 open task/);
  assert.equal(view.jobs.plan.result, 'Ready');
  assert.doesNotMatch(JSON.stringify(view.history), /Private overnight task/);
  assert.equal(view.history.filter((e) => e.kind === 'brief').length, 1);
});

test('a failed inbox leaves a partial morning report without bypassing provider cooldown', async (t) => {
  const vault = new Connections(join(home, 'wake-failure-vault'));
  vault.connect('discord', { owner: '43', channel: '96', token: 'test-only' }, '');
  let calls = 0,
    at = Date.parse('2026-12-21T07:59:00+05:30');
  vault.poll = async () => {
    calls++;
    throw Error('Private provider error');
  };
  const app = new Agenda(join(home, 'wake-failure'), vault, undefined, () => at);
  t.after(() => app.close());
  await app.apply(job('discord', 'enable'));
  at += 60000;
  await app.tick();
  await app.tick();
  const report = app.view().jobs.brief.result!;
  assert.match(report, /Incomplete imports.*Discord/);
  assert.doesNotMatch(report, /Private provider error/);
  assert.equal(calls, 1);
});

test('Slack catches up after an empty initial DM without skipping older pages across restart', async (t) => {
  const q = slackQueue('first-empty');
  t.after(() => q.app.close());
  await q.page(false);
  await q.app.apply({ action: 'replies', feed: 'slack', enable: true });
  q.restart();
  await q.page(true, [105, 'Fifth'], [106, 'Sixth']);
  assert.equal(q.app.view().tasks.length, 0);
  assert.equal(q.replies.length, 0);
  q.restart();
  await q.page(true, [104, 'Fourth'], [103, 'Third']);
  assert.equal(q.requests.at(-1)!.get('latest'), '105.000000');
  assert.equal(q.requests.at(-1)!.get('oldest'), null);
  q.restart();
  await q.page(false, [101, 'First'], [102, 'Second']);
  assert.equal(q.requests.at(-1)!.get('latest'), '103.000000');
  assert.deepEqual(
    q.app.view().tasks.map((t) => t.title),
    ['Sixth', 'Fifth', 'Fourth', 'Third', 'Second', 'First'],
  );
  assert.equal(q.replies.length, 1);
  assert.match(q.replies[0], /Saved 6 tasks/);
  await q.page(false);
  assert.equal(q.requests.at(-1)!.get('oldest'), '106.000000');
  assert.equal(q.replies.length, 1);
});

test('Gmail older pages require pairing, preserve recent polling and never refetch saved subjects', async (t) => {
  const profile = { emailAddress: 'user@example.org' };
  const pages: (string | null)[] = [],
    subjects: string[] = [];
  const token = 'private/page+two=';
  const next = 'private/page+three=';
  const info = (id: string) => ({ id, threadId: id });
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const { pathname, searchParams } = new URL(input);
    if (pathname === '/token')
      return Response.json({
        scope: 'https://www.googleapis.com/auth/gmail.metadata',
        access_token: 'test-access',
        refresh_token: 'test-refresh',
      });
    if (pathname.endsWith('/profile')) return Response.json(profile);
    if (pathname.endsWith('/messages')) {
      assert.equal(searchParams.get('labelIds'), 'STARRED');
      assert.equal(searchParams.get('maxResults'), '12');
      const page = searchParams.get('pageToken');
      pages.push(page);
      if (page === next) return new Response(null, { status: 400 });
      if (page === token)
        return Response.json({ messages: [info('a'), info('b'), info('b')], nextPageToken: next });
      return Response.json({ messages: [info('a')], nextPageToken: token });
    }
    const id = pathname.split('/').at(-1)!;
    assert.equal(searchParams.get('format'), 'metadata');
    assert.equal(searchParams.get('metadataHeaders'), 'Subject');
    subjects.push(id);
    return Response.json({
      id,
      labelIds: ['STARRED'],
      payload: { headers: [{ name: 'Subject', value: 'task ' + id }] },
    });
  });
  const { post, dir, origin } = await webAgenda(t, 'older-gmail');
  const older = { action: 'olderGmail' };
  assert.equal((await post(older)).code, 401);
  const { cookie } = await post({ action: 'pair', key: readFileSync(join(dir, 'pair'), 'utf8') });
  const consent = await post(
    {
      action: 'connect',
      feed: 'gmail',
      config: {
        id: 'desktop.apps.googleusercontent.com',
        secret: 'test-only',
        email: profile.emailAddress,
      },
    },
    cookie,
  );
  const state = new URL(JSON.parse(consent.body).url).searchParams.get('state');
  assert.equal(
    (await post(undefined, cookie, origin, '/connect/google?code=test&state=' + state)).location,
    '/#connections',
  );
  const send = async (body: object) => {
    const res = await post(body, cookie);
    assert.equal(res.code, 200);
    assert.doesNotMatch(res.body, /private\/page|test-refresh|test-access/);
    return JSON.parse(res.body);
  };
  assert.equal((await post(older, cookie)).code, 409);
  assert.equal((await post({ ...older, pageToken: 'from-browser' }, cookie)).code, 400);
  await send(job('gmail', 'enable'));
  const first = await send(job('gmail'));
  assert.equal(first.olderGmail, true);
  assert.equal(first.tasks.length, 1);
  await send(older);
  const second = await send({ action: 'read' });
  assert.equal(second.tasks.length, 2);
  assert.equal(second.jobs.gmail.next, first.jobs.gmail.next);
  assert.equal(second.olderGmail, true);
  await send(job('gmail'));
  await send(older);
  const expired = await send({ action: 'read' });
  assert.equal(expired.olderGmail, false);
  assert.equal(expired.jobs.gmail.enabled, true);
  assert.match(expired.jobs.gmail.error, /Import now/);
  assert.equal((await send(job('gmail'))).olderGmail, true);
  assert.deepEqual(pages, [null, token, null, next, null]);
  assert.deepEqual(subjects, ['a', 'b']);
  assert.equal((await send({ action: 'disconnect', feed: 'gmail' })).olderGmail, false);
});

test('an in-flight read cannot clear a reminder cooldown and only still-due alerts go out after restart', async () => {
  const { create, bodies } = privateChat('alert-limit', async () =>
    bodies.length === 1
      ? new Response(null, { status: 429, headers: { 'Retry-After': '600' } })
      : Response.json({ ok: true, result: { message_id: 99, chat: { id: 45, type: 'private' } } }),
  );
  const a = create();
  await a.apply(job('telegram'));
  await a.apply(alerts);
  const pending = Promise.withResolvers<void>();
  const poll = a.vault.poll.bind(a.vault);
  a.vault.poll = async (...args) => {
    await pending.promise;
    return poll(...args);
  };
  const read = a.apply(job('telegram'));
  await a.apply({ action: 'add', title: 'First', due: time });
  await a.tick();
  assert.equal(a.view().alerts.enabled, false);
  assert.equal(a.view().jobs.telegram.retryAt, time + 600000);
  pending.resolve();
  await read;
  assert.equal(a.view().jobs.telegram.retryAt, time + 600000);
  await a.apply(alerts);
  for (const title of ['Keep', 'Cancel']) await a.apply({ action: 'add', title, due: time + 1 });
  time += 599999;
  await a.tick();
  assert.equal(bodies.length, 1);
  const task = a.view().tasks.find((t) => t.title === 'Cancel')!;
  await a.apply({ action: 'task', id: task.id, version: task.version, op: 'complete' });
  a.close();
  const b = create();
  time++;
  await b.tick();
  await b.tick();
  assert.equal(bodies.length, 2);
  assert.deepEqual(b.view().alerts.latest, { at: time, count: 1, receipt: '99' });
  b.close();
});

test('a late plan cannot resurface after the workload changes and returns to its original counts', async (t) => {
  const dir = join(home, 'stale-plan');
  const answer = Promise.withResolvers<string>();
  let calls = 0;
  const create = () =>
    new Agenda(
      dir,
      new Connections(),
      async () => {
        calls++;
        return answer.promise;
      },
      now,
    );
  const a = create(),
    b = create();
  t.after(() => {
    a.close();
    b.close();
  });
  const pending = a.apply(job('plan'));
  await b.apply({ action: 'add', title: 'Private' });
  const task = b.view().tasks[0];
  await b.apply({ action: 'task', op: 'complete', id: task.id, version: task.version });
  answer.resolve('Late recommendation');
  await pending;
  const view = b.view();
  assert.equal(view.jobs.plan.result, undefined);
  assert.match(view.jobs.plan.error!, /changed/);
  assert.equal(view.jobs.plan.failures, 0);
  assert.doesNotMatch(JSON.stringify(view.history), /Late recommendation/);
  await b.tick();
  assert.equal(calls, 1);
  await b.apply(job('plan'));
  assert.equal(a.view().jobs.plan.result, 'Late recommendation');
  await b.apply({ action: 'task', op: 'reopen', id: task.id, version: 1 });
  await b.apply({ action: 'task', op: 'complete', id: task.id, version: 2 });
  const reopened = create();
  t.after(() => reopened.close());
  assert.equal(reopened.view().jobs.plan.result, undefined);
  assert.equal(calls, 2);
});

test('a scheduled plan rejects an inbox outage during inference even without new tasks', async (t) => {
  const dir = join(home, 'planner-outage');
  const vault = new Connections(join(dir, 'vault'));
  vault.connect('discord', { owner: '123', channel: '456', token: 'test-only' }, '');
  let fail = false;
  vault.poll = async () => {
    if (fail) throw Error('provider failure');
    return { cursor: '1', bound: 'one', items: [] };
  };
  const answer = Promise.withResolvers<string>(),
    started = Promise.withResolvers<void>();
  let calls = 0,
    clock = Date.parse('2026-12-22T07:59:00+05:30');
  const a = new Agenda(
    dir,
    vault,
    async (load) => {
      assert.deepEqual(Object.keys(load).sort(), ['due', 'interruptions', 'open', 'priority', 'reviews']);
      calls++;
      started.resolve();
      return answer.promise;
    },
    () => clock,
  );
  t.after(() => a.close());
  await a.apply(job('discord'));
  const key = process.env.GEMINI_API_KEY;
  try {
    process.env.GEMINI_API_KEY = 'test-only';
    await a.apply(job('plan', 'enable'));
  } finally {
    if (key === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = key;
  }
  clock += 60000;
  const tick = a.tick();
  await started.promise;
  fail = true;
  await a.apply(job('discord'));
  answer.resolve('Leave the day free');
  await tick;
  assert.equal(a.view().jobs.plan.result, undefined);
  assert.match(a.view().jobs.plan.error!, /changed/);
  assert.equal(a.view().jobs.plan.next, clock + 86400000);
  assert.doesNotMatch(JSON.stringify(a.view().history), /Leave the day free/);
  fail = false;
  await a.apply(job('discord'));
  await a.tick();
  assert.equal(calls, 1);
  assert.equal(a.view().jobs.plan.result, undefined);
  await a.apply(job('plan'));
  await a.apply(job('discord'));
  assert.equal(a.view().jobs.plan.result, 'Leave the day free');
  assert.equal(calls, 2);
});

test('disconnect during planning invalidates the answer even after reconnecting with no new messages', async (t) => {
  const dir = join(home, 'planner-disconnect');
  const vault = new Connections(join(dir, 'vault'));
  const connect = () => vault.connect('discord', { owner: '123', channel: '456', token: 'test-only' }, '');
  connect();
  vault.poll = async () => ({ cursor: '1', bound: 'one', items: [] });
  const pending = Promise.withResolvers<string>();
  const a = new Agenda(dir, vault, async () => pending.promise, now);
  t.after(() => a.close());
  await a.apply(job('discord'));
  const request = a.apply(job('plan'));
  a.disconnect('discord');
  connect();
  await a.apply(job('discord'));
  pending.resolve('Stale after disconnect');
  await request;
  const view = a.view();
  assert.match(view.jobs.plan.error!, /changed/);
  assert.doesNotMatch(JSON.stringify(view), /Stale after disconnect/);
});

test('Omega sends only workload counts and discards a late recommendation before logging it', async (t) => {
  const key = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'offline-replay';
  const app = new Agenda(join(home, 'wire-plan'), new Connections(), undefined, now);
  t.after(() => {
    app.close();
    if (key === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = key;
  });
  const requests: string[] = [];
  const started = Promise.withResolvers<void>(),
    release = Promise.withResolvers<void>();
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    requests.push(String(init.body));
    started.resolve();
    await release.promise;
    const delta = { content: JSON.stringify({ first: 'task', minutes: 15 }) };
    const chunk = { choices: [{ index: 0, delta, finish_reason: 'stop' }] };
    return new Response('data: ' + JSON.stringify(chunk) + '\n\n', {
      headers: { 'Content-Type': 'text/event-stream' },
    });
  });
  const add = () => app.apply({ action: 'add', title: 'PRIVATE_TITLE', note: 'PRIVATE_NOTE' });
  await add();
  const request = app.apply(job('plan'));
  await Promise.race([started.promise, request]);
  await add();
  release.resolve();
  await request;
  assert.match(app.view().jobs.plan.error!, /changed/);
  assert.doesNotMatch(JSON.stringify(app.view().history), /Take 15/);
  assert.equal(requests.length, 1);
  await app.apply(job('plan'));
  assert.match(app.view().jobs.plan.result!, /Take 15/);
  assert.equal(requests.length, 2);
  for (const [i, body] of requests.entries()) {
    assert.doesNotMatch(body, /PRIVATE_TITLE|PRIVATE_NOTE|agendaRevision/);
    const { tools, messages } = JSON.parse(body);
    assert.equal(tools?.length ?? 0, 0);
    assert.equal(messages.length, 2);
    assert.equal(messages[0].role, 'system');
    assert.equal(messages[1].role, 'user');
    assert.deepEqual(JSON.parse(messages[1].content), {
      due: 0,
      open: i + 1,
      priority: 0,
      reviews: 0,
      interruptions: 0,
    });
  }
});

test('snoozing a weekday occurrence across restart preserves the original clock after a long sleep', async (t) => {
  let clock = Date.parse('2026-12-18T09:05:37+05:30');
  const open = () => new Agenda(join(home, 'snoozed'), new Connections(), undefined, () => clock);
  const a = open();
  const due = Date.parse('2026-12-18T09:00:00+05:30');
  await a.apply({ action: 'add', title: 'Recurring', repeat: 'weekdays', due });
  const { id } = a.view().tasks[0];
  await a.apply({ action: 'task', op: 'snooze', id, version: 0 });
  await a.apply({ action: 'task', op: 'tomorrow', id, version: 1 });
  a.close();
  const b = open(),
    c = open();
  t.after(() => {
    b.close();
    c.close();
  });
  clock = Date.parse('2026-12-22T08:45:00+05:30');
  await Promise.all([b.tick(), c.tick()]);
  assert.equal(b.view().history.filter((e) => e.detail === 'Reminder due').length, 1);
  await b.apply({ action: 'task', op: 'complete', id, version: 2 });
  assert.equal(c.view().tasks[0].due, Date.parse('2026-12-22T09:00:00+05:30'));
  assert.equal(c.view().tasks[0].notified, false);
  await b.apply({ action: 'task', op: 'snooze', id, version: 3 });
  await c.apply({
    action: 'edit',
    title: 'Changed',
    id,
    version: 4,
    due: clock + 7200000,
    repeat: 'daily',
  });
  await b.apply({ action: 'task', op: 'complete', id, version: 5 });
  assert.equal(c.view().tasks[0].due, clock + 7200000 + 86400000);
});

test('waking before today’s appointment skips stale daily work across competing workers', async (t) => {
  for (const weekdays of [true, false]) {
    let at = Date.parse('2026-12-18T07:59:00+05:30');
    const appointment = Date.parse(weekdays ? '2026-12-21T08:00:00+05:30' : '2026-12-19T08:00:00+05:30');
    let calls = 0;
    const open = () =>
      new Agenda(
        join(home, 'missed-' + weekdays),
        new Connections(),
        async () => {
          calls++;
          return 'Ready';
        },
        () => at,
      );
    const first = open();
    const key = process.env.GEMINI_API_KEY;
    try {
      process.env.GEMINI_API_KEY = 'test-only';
      for (const job of ['brief', 'plan'])
        await first.apply({ action: 'schedule', job, time: '08:00', weekdays });
      await first.apply(job('plan', 'enable'));
    } finally {
      if (key === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = key;
      first.close();
    }
    at = appointment - 60000;
    const a = open(),
      b = open();
    t.after(() => {
      a.close();
      b.close();
    });
    const tick = () => Promise.all([a.tick(), b.tick()]);
    await tick();
    assert.equal(calls, 0);
    for (const kind of ['brief', 'plan'] as const) {
      assert.equal(a.view().jobs[kind].finished, undefined);
      assert.equal(a.view().jobs[kind].next, appointment);
    }
    at = appointment;
    await tick();
    await tick();
    assert.equal(calls, 1);
    assert.equal(a.view().jobs.brief.finished, appointment);
    assert.equal(a.view().jobs.plan.finished, appointment);
  }
});

test('a missed midnight appointment still runs once after several days offline', async (t) => {
  let at = Date.parse('2026-12-18T23:59:50+05:30');
  const a = new Agenda(join(home, 'midnight'), new Connections(), undefined, () => at);
  t.after(() => a.close());
  await a.apply({ action: 'schedule', job: 'brief', time: '00:00', weekdays: false });
  at = Date.parse('2026-12-22T00:00:00+05:30');
  await a.tick();
  await a.tick();
  assert.equal(a.view().jobs.brief.finished, at);
  assert.equal(a.view().jobs.brief.next, at + 86400000);
  assert.equal(a.view().history.filter((e) => e.kind === 'brief').length, 1);
});

function refusePlanning(t: import('node:test').TestContext) {
  const previous = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'offline-replay';
  t.after(() => {
    if (previous === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previous;
  });
  let calls = 0;
  const error = {
    code: 429,
    status: 'RESOURCE_EXHAUSTED',
    message: 'PRIVATE_ERROR',
    details: [
      {
        '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
        violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }],
      },
      { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '61s' },
    ],
  };
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return new Response(JSON.stringify([{ error }]), {
      status: 429,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  return () => calls;
}

test('goal API reports the same daily deadline on immediate retries and hides the provider response', async (t) => {
  const count = refusePlanning(t);
  const { post, origin } = await webAgenda(t, 'quota-http', false);
  const goal = () => post({ goal: 'PRIVATE_GOAL' }, '', origin, '/api/goal');
  const first = await goal();
  assert.equal(first.code, 429);
  assert.ok(JSON.parse(first.body).retryAt > Date.now());
  assert.doesNotMatch(first.body, /PRIVATE_/);
  assert.equal((await goal()).body, first.body);
  assert.equal((await post(job('plan'))).code, 429);
  assert.equal(count(), 1);
});

test('daily model quota survives reopening and blocks both planner actions without blocking a local brief', async (t) => {
  const count = refusePlanning(t);
  let clock = Date.parse('2026-12-17T07:58:00+05:30');
  const open = () => new Agenda(join(home, 'planner-limit'), new Connections(), undefined, () => clock);
  const a = open();
  await a.apply(job('plan', 'enable'));
  await assert.rejects(a.draft({ goal: 'PRIVATE_GOAL' }), /Daily planning quota/);
  assert.equal(a.view().jobs.plan.retryAt, clock + 120000);
  a.close();
  const b = open();
  t.after(() => b.close());
  await assert.rejects(b.apply(job('plan')), /Daily planning quota/);
  await assert.rejects(b.draft({ goal: 'Other' }), /Daily planning quota/);
  await b.apply(job('brief'));
  assert.match(b.view().jobs.brief.result!, /open tasks/);
  assert.equal(count(), 1);
  clock += 120000;
  await b.tick();
  assert.equal(count(), 2);
  const view = b.view();
  assert.equal(view.jobs.plan.retryAt, clock + 120000);
  assert.equal(view.jobs.plan.next, clock + 86400000);
  assert.equal(view.jobs.plan.failures, 0);
  assert.match(view.jobs.plan.error!, /Daily planning quota/);
  assert.doesNotMatch(JSON.stringify(view), /PRIVATE_/);
  clock += 120000;
  await b.tick();
  assert.equal(count(), 2);
});

test('system clock adjustments cannot fake a stall or extend the scheduler heartbeat', async (t) => {
  let wall = Date.parse('2026-12-18T08:32:00+05:30'),
    elapsed = 500;
  const app = new Agenda(
    join(home, 'time-correction'),
    new Connections(),
    undefined,
    () => wall,
    () => elapsed,
  );
  t.after(() => app.close());
  assert.deepEqual({ ...app.health }, { ok: false, beat: 0, ageMs: null });
  const next = app.view().jobs.brief.next;
  await app.tick();
  const initial = wall;
  wall -= 421;
  elapsed += 200;
  assert.deepEqual({ ...app.health }, { ok: true, beat: initial, ageMs: 200 });
  assert.equal(app.view().beat, wall - 200);
  wall -= 120000;
  elapsed += 10000;
  await app.tick();
  assert.deepEqual({ ...app.health }, { ok: true, beat: wall, ageMs: 0 });
  wall += 300000;
  elapsed += 39999;
  assert.equal(app.health.ok, true);
  wall -= 300000;
  elapsed++;
  assert.equal(app.health.ok, false);
  assert.equal(app.view().beat, 0);
  assert.equal(app.view().jobs.brief.next, next);
  const progress = Promise.withResolvers<number[]>();
  app.start(async (beat, now) => progress.resolve([beat, now]));
  assert.deepEqual(await progress.promise, [elapsed, elapsed]);
  assert.equal(app.health.ok, true);
});

test('a late import finishing after a newer tick cannot reset the freshness timer', async (t) => {
  let wall = Date.parse('2026-12-18T08:32:00+05:30'),
    elapsed = 1000;
  const vault = new Connections(join(home, 'late-tick-keys'));
  vault.connect('discord', { owner: '123', channel: '456', token: 'test-only' }, '');
  const app = new Agenda(
    join(home, 'late-tick'),
    vault,
    undefined,
    () => wall,
    () => elapsed,
  );
  t.after(() => app.close());
  const release = Promise.withResolvers<void>();
  vault.poll = async () => {
    await release.promise;
    return { items: [], bound: 'test', cursor: '1' };
  };
  await app.apply(job('discord', 'enable'));
  const early = app.tick();
  elapsed += 10000;
  wall -= 120000;
  await app.tick();
  const newer = wall;
  elapsed += 40001;
  release.resolve();
  await early;
  assert.deepEqual({ ...app.health }, { ok: false, beat: newer, ageMs: 40001 });
});
