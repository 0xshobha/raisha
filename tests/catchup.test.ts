import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Agenda } from '../src/agenda.ts';
import { Connections } from '../src/connections.ts';
import { InboxFault } from '../src/inbox-fault.ts';
import { nextRunLabel } from '../src/time.ts';
import type { Load } from '../src/priority.ts';

const minute = 60000;
const run = (job: string, op = 'run') => ({ action: 'routine', job, op });
const morning = Date.parse('2026-12-21T08:00:00+05:30');
async function setup(t: TestContext, scheduled = morning) {
  const home = mkdtempSync(join(tmpdir(), 'daily-catchup-'));
  process.env.RAISHA_HOME = home;
  const vault = new Connections(join(home, 'vault'));
  vault.connect('discord', { owner: '123', channel: '456', token: 'test-only' }, '');
  type Mode = 'error' | 'partial' | 'ok';
  let now = scheduled - minute,
    reads = 0,
    mode: Mode = 'error';
  vault.poll = async () => {
    reads++;
    if (mode === 'error') throw new InboxFault('temporary', 10 * minute);
    return {
      bound: 'private',
      items: [{ id: 'one', text: 'Private title' }],
      cursor: '123',
      more: mode === 'partial',
    };
  };
  const calls: Load[] = [];
  const workers = new Set<Agenda>();
  const open = () => {
    const app = new Agenda(
      home,
      vault,
      async (load) => {
        calls.push(load);
        return 'Start with one task.';
      },
      () => now,
    );
    workers.add(app);
    return app;
  };
  t.after(() => {
    for (const app of workers) app.close();
    rmSync(home, { recursive: true, force: true });
    delete process.env.RAISHA_HOME;
  });
  const app = open();
  if (scheduled !== morning)
    for (const job of ['brief', 'plan'])
      await app.apply({ action: 'schedule', job, time: '23:55', weekdays: false });
  const key = process.env.GEMINI_API_KEY;
  try {
    process.env.GEMINI_API_KEY = 'test-only';
    await app.apply(run('plan', 'enable'));
  } finally {
    if (key === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = key;
  }
  await app.apply(run('discord', 'enable'));
  now = scheduled;
  await app.tick();
  assert.equal(calls.length, 0);
  assert.match(app.view().jobs.brief.result!, /Incomplete imports.*Discord/);
  assert.match(app.view().jobs.plan.error!, /waiting/);
  return {
    app,
    calls,
    open,
    reads: () => reads,
    close: () => {
      workers.delete(app);
      app.close();
    },
    advance: (minutes: number, m: Mode) => {
      now += minutes * minute;
      mode = m;
    },
  };
}

test('a delayed inbox refreshes a partial briefing once and releases one plan across restart and competing ticks', async (t) => {
  const q = await setup(t);
  assert.equal(q.app.view().jobs.plan.awaitingImportsUntil, morning + 30 * minute);
  assert.match(nextRunLabel(q.app.view().jobs.plan, morning), /Waiting for imports/);
  q.close();
  const a = q.open(),
    b = q.open();
  const tick = () => Promise.all([a.tick(), b.tick()]);
  q.advance(9, 'ok');
  await tick();
  assert.equal(q.reads(), 1);
  q.advance(1, 'partial');
  await tick();
  assert.equal(q.calls.length, 0);
  assert.equal(a.view().history.filter((e) => e.kind === 'brief').length, 1);
  q.advance(5, 'ok');
  await tick();
  await tick();
  assert.equal(q.reads(), 3);
  assert.deepEqual(
    q.calls.map((l) => l.open),
    [1],
  );
  const v = b.view();
  assert.match(v.jobs.brief.result!, /^1 open task/);
  assert.doesNotMatch(v.jobs.brief.result!, /Incomplete/);
  assert.equal(v.jobs.plan.result, 'Start with one task.');
  assert.equal(v.history.filter((e) => e.kind === 'brief').length, 2);
  assert.doesNotMatch(JSON.stringify([v.history, q.calls]), /Private title/);
  for (const job of [v.jobs.plan, v.jobs.brief]) {
    assert.equal(job.next, morning + 1440 * minute);
    assert.equal(job.awaitingImportsUntil, undefined);
  }
});

test('expired waits never call the model late and the next day still runs', async (t) => {
  const q = await setup(t);
  q.advance(30, 'ok');
  await q.app.tick();
  await q.app.tick();
  assert.equal(q.calls.length, 0);
  const { brief, plan } = q.app.view().jobs;
  assert.match(plan.error!, /skipped/);
  assert.match(brief.result!, /Incomplete/);
  assert.equal(plan.awaitingImportsUntil, undefined);
  q.advance(1410, 'ok');
  await q.app.tick();
  assert.equal(q.calls.length, 1);
  assert.equal(q.app.view().jobs.plan.error, undefined);
});

test('a manual plan reports partial data and pausing a partial briefing cancels its update', async (t) => {
  const q = await setup(t);
  await q.app.apply(run('plan'));
  assert.match(q.app.view().jobs.plan.result!, /Incomplete imports.*Start with one/);
  await q.app.apply(run('brief', 'pause'));
  q.advance(10, 'ok');
  await q.app.tick();
  assert.equal(q.calls.length, 1);
  assert.equal(q.app.view().jobs.plan.result, undefined);
  assert.equal(q.app.view().jobs.brief.finished, morning);
  assert.equal(q.app.view().jobs.brief.awaitingImportsUntil, undefined);
});

test('a pending plan expires at India midnight and a changed schedule cancels old follow-ups', async (t) => {
  const at = Date.parse('2026-12-21T23:55:00+05:30');
  const q = await setup(t, at);
  assert.equal(q.app.view().jobs.plan.awaitingImportsUntil, at + 5 * minute);
  await q.app.apply({ action: 'schedule', job: 'brief', time: '09:00', weekdays: false });
  assert.equal(q.app.view().jobs.brief.awaitingImportsUntil, undefined);
  q.advance(5, 'ok');
  await q.app.tick();
  assert.match(q.app.view().jobs.plan.error!, /skipped/);
  assert.equal(q.calls.length, 0);
});

test('disconnecting a source cannot release a pending model request', async (t) => {
  const q = await setup(t);
  q.app.disconnect('discord');
  q.advance(5, 'ok');
  await q.app.tick();
  const { brief, plan } = q.app.view().jobs;
  assert.equal(q.calls.length, 0);
  assert.equal(brief.awaitingImportsUntil, undefined);
  assert.equal(plan.awaitingImportsUntil, undefined);
  assert.match(plan.error!, /cancelled after disconnect/);
  assert.equal(plan.next, morning + 1440 * minute);
});

test('a Friday wait never spills into the weekend', async (t) => {
  const friday = Date.parse('2026-12-25T23:55:00+05:30');
  const q = await setup(t, friday);
  for (const job of ['plan', 'brief'])
    await q.app.apply({ action: 'schedule', job, time: '23:56', weekdays: true });
  q.advance(1, 'error');
  await q.app.tick();
  assert.ok(q.app.view().jobs.plan.awaitingImportsUntil);
  q.advance(4, 'ok');
  await q.app.tick();
  const { plan, brief } = q.app.view().jobs;
  for (const job of [plan, brief]) {
    assert.equal(job.awaitingImportsUntil, undefined);
    assert.equal(job.next, Date.parse('2026-12-28T23:56:00+05:30'));
  }
  assert.equal(q.calls.length, 0);
});

test('scheduled plan waits for a fresh Slack page after an outage across restart', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'slack-fresh-'));
  const vault = new Connections(join(home, 'vault'));
  vault.connect('slack', { channel: 'D77', owner: 'U42', token: 'xoxb-test-only' }, '');
  let now = morning - minute;
  const loads: Load[] = [];
  const open = () =>
    new Agenda(
      home,
      vault,
      async (counts) => {
        loads.push(counts);
        return 'Ready';
      },
      () => now,
    );
  let app = open();
  t.after(() => {
    app.close();
    rmSync(home, { recursive: true, force: true });
  });
  const pages = [
    { more: false, cursor: 'first', items: [] },
    { more: true, cursor: 'earlier', items: [{ id: 'two', text: 'Second' }] },
    { more: false, cursor: 'high', items: [{ id: 'one', text: 'First' }] },
    { more: false, cursor: 'fresh', items: [{ id: 'three', text: 'Arrived during catch-up' }] },
  ];
  vault.poll = async () => ({ bound: 'same', ...pages.shift()! });
  await app.apply(run('slack'));
  await app.apply(run('slack', 'enable'));
  const old = process.env.GEMINI_API_KEY;
  try {
    process.env.GEMINI_API_KEY = 'test-only';
    await app.apply(run('plan', 'enable'));
  } finally {
    if (old === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = old;
  }
  now = morning;
  await app.tick();
  assert.equal(loads.length, 0);
  now += 5 * minute;
  await app.tick();
  assert.equal(app.view().tasks.length, 2);
  assert.equal(loads.length, 0);
  app.close();
  app = open();
  now += 5 * minute;
  await app.tick();
  await app.tick();
  assert.deepEqual(
    loads.map((x) => x.open),
    [3],
  );
  assert.match(app.view().jobs.brief.result!, /^3 open tasks/);
  assert.doesNotMatch(app.view().jobs.brief.result!, /Incomplete/);
  assert.equal(pages.length, 0);
});

test('manual summaries never count as scheduled work or replace the first partial timing', async (t) => {
  const q = await setup(t);
  const original = { due: morning, finished: morning, partial: true };
  assert.deepEqual(q.app.view().jobs.brief.scheduledBrief, original);
  assert.equal(q.app.view().jobs.brief.briefOrigin, 'scheduled');
  q.advance(10, 'ok');
  await q.app.tick();
  const saved = { ...original, refreshed: morning + 10 * minute };
  assert.deepEqual(q.app.view().jobs.brief.scheduledBrief, saved);
  assert.equal(q.app.view().jobs.brief.briefOrigin, 'refresh');
  q.advance(1, 'ok');
  await q.app.apply(run('brief'));
  q.close();
  const b = q.open();
  assert.equal(b.view().jobs.brief.briefOrigin, 'manual');
  assert.deepEqual(b.view().jobs.brief.scheduledBrief, saved);
  q.advance(2 * 1440, 'ok');
  await b.tick();
  assert.equal(b.view().jobs.brief.briefOrigin, 'scheduled');
  assert.deepEqual(b.view().jobs.brief.scheduledBrief, {
    due: morning + 2880 * minute,
    finished: morning + 2891 * minute,
    partial: false,
  });
});

test('a manual briefing at the scheduled minute does not fabricate an automatic receipt', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'manual-brief-'));
  let at = morning - minute;
  const a = new Agenda(dir, undefined, undefined, () => at);
  t.after(() => {
    a.close();
    rmSync(dir, { recursive: true, force: true });
  });
  at = morning;
  await a.apply(run('brief'));
  await a.tick();
  assert.equal(a.view().jobs.brief.briefOrigin, 'manual');
  assert.equal(a.view().jobs.brief.scheduledBrief, undefined);
});
