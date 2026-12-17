import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Agenda } from '../src/agenda.ts';
import { overnight } from '../src/morning.ts';
import { day } from '../src/time.ts';
import { audits, parseAudit, type Audit } from '../src/audit.ts';

const now = Date.parse('2026-12-18T08:00:00+05:30');
const iso = (offset: number) => new Date(now + offset).toISOString();
const record: Audit = {
  session: 'ab1234567890abcd',
  id: 'cd1234567890abcd',
  started: iso(-7 * 3600000),
  last: iso(0),
  tested: 8700,
  passes: 29,
  retries: 1,
  originalMisses: 8698,
  candidateMisses: 0,
  status: 'complete',
  intervals: [],
};

test('the latest audit stands alone even if an older log was modified later', () => {
  const restarted: Audit = {
    ...record,
    started: iso(-900000),
    last: iso(-100),
    status: 'interrupted',
    passes: 1,
    tested: 300,
    originalMisses: 298,
    candidateMisses: 3,
    retries: 0,
  };
  const report = overnight([record, restarted], now);
  assert.match(report, /interrupted.*1 of 29.*300 inputs.*298.*missed 3.*on hold.*partial/);
  assert.doesNotMatch(report, /8700|complete|retry/);
  assert.match(
    overnight([record], now),
    /complete.*29 of 29.*8700.*8698.*missed 0.*1 model retry.*separate cloud gate/,
  );
});
test('exclude stale, future and invalid timestamps', () => {
  assert.equal(overnight([record], now + day), '');
  assert.equal(overnight([record], now - 1), '');
  assert.equal(overnight([{ ...record, started: 'invalid' }], now), '');
});
test('the scheduled snapshot survives a restart, reflects stalled progress and stays local', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'raisha-morning-'));
  const previous = process.env.RAISHA_HOME;
  process.env.RAISHA_HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.RAISHA_HOME;
    else process.env.RAISHA_HOME = previous;
    rmSync(home, { recursive: true, force: true });
  });
  const runs = join(home, 'runs');
  mkdirSync(runs);
  const start = {
    event: 'start',
    at: iso(-1300000),
    session: record.session,
    id: record.id,
    intervalMs: 900000,
    hash: 'a'.repeat(64),
    digest: 'b'.repeat(64),
    baseRevision: 'c'.repeat(40),
    elapsedMs: 0,
    pass: 0,
  };
  writeFileSync(join(runs, record.session + '.jsonl'), JSON.stringify(start) + '\n');
  let clock = now - 60000;
  const open = () => new Agenda(home, undefined, undefined, () => clock);
  const first = open();
  clock = now;
  await first.tick();
  const saved = first.view().jobs.brief.result!;
  first.close();
  assert.match(saved, /Latest audit stalled.*0 of 29.*overdue/);
  assert.ok(!saved.includes(record.id) && !saved.includes(record.session));
  const second = open();
  t.after(() => second.close());
  assert.equal(second.view().jobs.brief.result, saved);
  assert.equal((await second.listen()).subarray(0, 4).toString(), 'OggS');
  const other = new Agenda(join(home, 'other'), undefined, undefined, () => clock);
  t.after(() => other.close());
  await other.apply({ action: 'routine', job: 'brief', op: 'run' });
  assert.doesNotMatch(other.view().jobs.brief.result!, /audit/);
});

test('a damaged newer run remains visible instead of announcing a previous success', () => {
  const start = {
    session: 'fedcba9876543210',
    id: record.id,
    event: 'start',
    at: iso(-900000),
    pass: 0,
    elapsedMs: 0,
    intervalMs: 900000,
    baseRevision: 'a'.repeat(40),
    digest: 'b'.repeat(64),
    hash: 'c'.repeat(64),
  };
  const latest = parseAudit(JSON.stringify(start) + '\n{"event":\n', start.session + '.jsonl', now);
  assert.ok(latest);
  const message = overnight([record, latest], now);
  assert.match(message, /Latest audit interrupted.*0 of 29/);
  assert.doesNotMatch(message, /8700|complete/);
});

test('only matching private daily quota checkpoints add retry guidance to a failed agent step', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'quota-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'runs');
  mkdirSync(dir);
  const { session, id } = record;
  const path = join(dir, session + '.jsonl');
  const line = (event: string, data: object = {}) =>
    JSON.stringify({ session, id, event, at: iso(0), pass: 0, elapsedMs: 0, ...data }) + '\n';
  const step = (name: string, state: string) =>
    line('omega', { step: name, detail: 'workflow.step.' + state + ' · workflow_run_123 · fixture' });
  const start =
    line('start', {
      intervalMs: 900000,
      baseRevision: 'c'.repeat(40),
      hash: 'a'.repeat(64),
      digest: 'b'.repeat(64),
    }) +
    line('baseline', { fromSeconds: 0, toSeconds: 299, baseline: { misses: 298 } }) +
    step('input', 'started') +
    step('input', 'finished') +
    step('inspect', 'started');
  writeFileSync(path, start + step('inspect', 'failed') + line('interrupted'));
  const read = () => audits(dir, now)[0];
  assert.equal(read().failedStep, 'inspect');
  assert.equal(read().retryAfter, undefined);
  const folder = join(root, id, session + '-0');
  mkdirSync(folder, { recursive: true });
  const write = (
    nodeId = 'inspect',
    quotaId = 'GenerateRequestsPerDayPerProjectPerModel-FreeTier',
    delay = '61s',
    offset = 0,
  ) => {
    const error = {
      code: 429,
      status: 'RESOURCE_EXHAUSTED',
      message: 'private provider details',
      details: [
        { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId }] },
        { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: delay },
      ],
    };
    const failed = {
      nodeId,
      kind: 'agent',
      status: 'failed',
      error: 'Model provider google:gemini-2.5-flash failed: 429 ' + JSON.stringify([{ error }]),
    };
    writeFileSync(
      join(folder, 'checkpoint.json'),
      JSON.stringify({
        phase: 'failed',
        createdAt: iso(offset),
        state: { steps: [failed], input: 'hidden task' },
      }),
    );
  };
  write();
  assert.equal(read().retryAfter, now + 120000);
  assert.match(
    overnight([read()], now),
    /Batch 1 stopped during investigation.*daily model quota.*8:02 am IST/,
  );
  assert.doesNotMatch(JSON.stringify(read()), /private provider|hidden task|googleapis/);
  write('review');
  assert.equal(read().retryAfter, undefined);
  write('inspect', 'RequestsPerMinute');
  assert.equal(read().retryAfter, undefined);
  write('inspect', undefined, '90000s');
  assert.equal(read().retryAfter, undefined);
  write('inspect', undefined, '61s', 60000);
  assert.equal(read().retryAfter, undefined);
  write();
  writeFileSync(path, start + step('review', 'failed') + line('interrupted'));
  assert.equal(read().failedStep, undefined);
  assert.equal(read().retryAfter, undefined);
});
