import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  chmodSync,
  mkdirSync,
  readdirSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  appendFileSync,
} from 'node:fs';
import { create, target } from '../src/assignment.ts';
import { load, save, folder } from '../src/store.ts';
import { work } from '../src/engine.ts';
import { overview, editMeta } from '../src/workspace.ts';
import { audits, auditDirectory } from '../src/audit.ts';
import { belongs } from '../src/Activity.tsx';
import { answer, report, csv } from '../src/evidence.ts';
import { voice } from '../src/voice.ts';

const home = mkdtempSync(join(tmpdir(), 'raisha-review-'));
process.env.RAISHA_HOME = home;
delete process.env.RAISHA_TARGET;
delete process.env.SONAR_PROJECT_KEY;
test.after(() => rmSync(home, { recursive: true, force: true }));
const local = { mode: 'local', question: 'Private workspace request', title: 'Test shift' };

test('timeline recovery filter includes resume and excludes ordinary decisions', () => {
  assert.ok(belongs('resume', 'recovery'));
  assert.ok(belongs('retry', 'recovery'));
  assert.ok(!belongs('owner', 'recovery'));
  assert.ok(belongs('owner', 'decisions'));
});
test('source assignment rejects credentials and unknown parents', () => {
  assert.throws(() => create({ ...local, issue: 'https://user:example@host.tld/x' }));
  assert.throws(() => create({ ...local, parent: '0000000000000000' }));
  assert.throws(() => create({ ...local, issue: 'https://example.com/x?data=123' }));
});
test('note, title and archive persist separately from measurements and report', async () => {
  const s = create(local);
  assert.throws(() => editMeta(s.id, { archived: true }));
  const result = await work(s.id);
  editMeta(s.id, { name: 'Personal title', note: 'A private note', pinned: true, archived: true });
  const record = overview([result], []).meta[s.id];
  assert.ok(record.pinned && record.archived);
  assert.equal(record.name, 'Personal title');
  assert.equal(record.notes[0].text, 'A private note');
  assert.throws(() => editMeta(s.id, { state: 'review' }));
  assert.deepEqual(load(s.id), result);
  assert.doesNotMatch(report(result), /private|personal/i);
  assert.equal(csv(result).split('\n').length, 8);
  const follow = create({ ...local, parent: s.id });
  assert.equal(follow.digest, s.digest);
  process.env.RAISHA_TARGET = join(home, 'missing');
  try {
    assert.ok(overview([s], []).error);
    assert.equal(overview([s], []).shifts.length, 1);
  } finally {
    delete process.env.RAISHA_TARGET;
  }
});
test('a changed snapshot on resume is held without running any provider', async () => {
  const s = create({ ...local, mode: 'repair' });
  s.state = 'running';
  save(s);
  appendFileSync(join(folder(s.id), 'original', s.source), '// drift');
  const result = await work(s.id);
  assert.equal(result.invalid, true);
  assert.equal(result.state, 'held');
  assert.equal(result.intent, undefined);
});
test('questions use measured inputs and acknowledge missing data', async () => {
  const s = await work(create(local).id);
  assert.match(answer(s, 'Why 1,800?').message, /original returned 1800/);
  assert.match(answer(s, '999?').message, /not measured/);
  assert.match(answer(s, 'Who is on call?').message, /I can check/);
  s.events.push({ at: new Date().toISOString(), step: 'resume', detail: 'saved' });
  assert.match(answer(s, 'Did it restart?').message, /resumed 1 time/);
  s.review = 'Model claim must not be spoken';
  assert.notDeepEqual(await voice(s), await voice(s, 'Did it restart?'));
});
test('briefings require a private shift directory and leave no transcript on disk', async () => {
  const s = await work(create(local).id);
  s.review = 'Completed';
  const dir = folder(s.id);
  const files = readdirSync(dir);
  chmodSync(dir, 0o770);
  try {
    await assert.rejects(voice(s), /private|unsafe/i);
  } finally {
    chmodSync(dir, 0o700);
  }
  const previous = process.env.PATH!;
  process.env.PATH = home;
  try {
    const [one, two] = await Promise.all([voice(s), voice(s)]);
    assert.equal(one, two);
    assert.equal(one.subarray(0, 4).toString(), 'OggS');
    assert.deepEqual(readdirSync(dir), files);
    const state = overview([s], []);
    assert.ok(state.sandbox && state.voice);
  } finally {
    process.env.PATH = previous;
  }
});
test('the recorded revision does not depend on the caller’s Git environment', () => {
  const before = target().revision;
  const previous = process.env.PATH!;
  const gitDir = process.env.GIT_DIR;
  try {
    process.env.PATH = home;
    process.env.GIT_DIR = join(home, 'missing');
    assert.equal(target().revision, before);
  } finally {
    process.env.PATH = previous;
    if (gitDir === undefined) delete process.env.GIT_DIR;
    else process.env.GIT_DIR = gitDir;
  }
});
test('partial log, stalled log, gaps, and terminal pass are distinguished', () => {
  const session = 'a'.repeat(16),
    id = 'b'.repeat(16),
    start = Date.UTC(2026, 0, 1);
  const path = join(home, session + '.jsonl');
  function row(pass: number, event: string, payload: object = {}) {
    const elapsedMs = pass * 900000;
    return (
      JSON.stringify({
        session,
        id,
        event,
        pass,
        at: new Date(start + elapsedMs).toISOString(),
        elapsedMs,
        ...payload,
      }) + '\n'
    );
  }
  let text = row(0, 'start', {
    baseRevision: 'c'.repeat(40),
    digest: 'd'.repeat(64),
    hash: 'e'.repeat(64),
    intervalMs: 900000,
  });
  for (let pass = 0; pass < 29; pass++) {
    const step = (name: string, state: string) =>
      row(pass, 'omega', {
        step: name,
        detail: 'workflow.step.' + state + ' · workflow_run_' + pass + ' · unit test',
      });
    const pair = (name: string) => step(name, 'started') + step(name, 'finished');
    text += row(pass, 'baseline', {
      fromSeconds: pass * 300,
      toSeconds: pass * 300 + 299,
      baseline: { misses: 100 },
    });
    text +=
      pair('input') +
      pair('inspect') +
      step('verify', 'started') +
      row(pass, 'investigation', { assessment: 'fixture' });
    text += row(pass, 'verification', {
      fromSeconds: pass * 300,
      toSeconds: pass * 300 + 299,
      baseline: { misses: 100 },
      candidate: { misses: 1 },
    });
    text += step('verify', 'finished') + pair('review') + pair('final');
    if (!pass) {
      writeFileSync(path, text + '{');
      assert.equal(audits(home, start)[0].tested, 0);
      assert.equal(audits(home, start + 1300000)[0].status, 'stalled');
    }
    text += row(pass, 'review', { review: 'fixture' });
    if (pass === 0) {
      for (const [gap, reason] of [
        [1200000, /Worker recorded an interruption/],
        [2123168, /35.39 minutes/],
      ] as const) {
        const stopped = new Date(start + gap).toISOString();
        writeFileSync(path, text + row(1, 'interrupted', { at: stopped, elapsedMs: gap }));
        const partial = audits(home, start + gap)[0];
        assert.equal(partial.status, 'interrupted');
        assert.match(partial.reason!, reason);
        assert.ok(partial.reason?.includes(stopped));
        assert.equal(partial.last, new Date(start).toISOString());
        assert.equal(partial.tested, 300);
      }
    }
  }
  const end = start + 25200000;
  writeFileSync(path, text);
  assert.equal(audits(home, end)[0].status, 'running');
  const finish =
    JSON.stringify({
      session,
      id,
      pass: 29,
      event: 'finished',
      passes: 29,
      inputs: 8700,
      at: new Date(end).toISOString(),
      elapsedMs: 25200000,
    }) + '\n';
  appendFileSync(path, finish);
  const a = audits(home, end)[0];
  assert.equal(a.status, 'complete');
  assert.equal(a.tested, 8700);
  assert.equal(a.candidateMisses, 29);
  for (const damage of [
    text + finish + '{',
    text + finish + 'truncated\n',
    text.replace(row(2, 'review', { review: 'fixture' }), 'invalid\n') + finish,
    text.replaceAll('"elapsedMs":0,', '"elapsedMs":50,') + finish,
  ]) {
    writeFileSync(path, damage);
    assert.equal(audits(home, end)[0]?.status, 'interrupted');
  }
  const insertRetry = (name: string, count = 1, run = 0) => {
    const step = (state: string, id: number) =>
      row(0, 'omega', {
        step: name,
        detail: 'workflow.step.' + state + ' · workflow_run_' + id + ' · unit test',
      });
    return text.replace(step('started', 0), step('started', 0) + step('retrying', run).repeat(count));
  };
  for (const step of ['inspect', 'review']) {
    writeFileSync(path, insertRetry(step) + finish);
    const recovered = audits(home, end)[0];
    assert.equal(recovered.status, 'complete');
    assert.equal(recovered.retries, 1);
    assert.equal(recovered.tested, 8700);
  }
  writeFileSync(path, text.replace(row(2, 'review', { review: 'fixture' }), '') + finish);
  assert.equal(audits(home, end)[0].status, 'interrupted');
  const configured = (n: number, limit = 2) =>
    insertRetry('review', n).replace('{', '{"streamRetries":' + limit + ',');
  writeFileSync(path, configured(2) + finish);
  assert.equal(audits(home, end)[0].status, 'complete');
  assert.equal(audits(home, end)[0].retries, 2);
  for (const changed of [
    configured(3),
    configured(2, 3),
    text.replace('workflow_run_1 ', 'workflow_run_0 '),
    insertRetry('review', 2),
    insertRetry('review', 1, 1),
    insertRetry('verify'),
    text.replace(
      row(0, 'omega', { step: 'review', detail: 'workflow.step.finished · workflow_run_0 · unit test' }),
      row(0, 'review.finished'),
    ),
    text.replace('inspect', 'missing'),
    text.replace('fixture', ''),
  ]) {
    writeFileSync(path, changed + finish);
    assert.equal(audits(home, end)[0].status, 'interrupted');
  }
  writeFileSync(path, text + finish.replace('8700', '8600'));
  assert.equal(audits(home, end)[0].status, 'interrupted');
});

test('a modified completed snapshot loses its measurements and recorded voice', async () => {
  const s = await work(create(local).id);
  s.review = 'Complete';
  await voice(s);
  appendFileSync(join(folder(s.id), 'original', s.source), '// drift');
  const view = overview([s], []).shifts[0];
  assert.ok(view.invalid);
  assert.equal(view.baseline, undefined);
  assert.equal(view.review, undefined);
  assert.throws(() => voice(s), /No completed briefing/);
});

test('custom workspaces discover only their own overnight audit records', () => {
  const first = join(home, 'owner-a'),
    second = join(home, 'owner-b');
  const session = 'ab1234567890abcd';
  const snapshot = {
    event: 'start',
    at: new Date().toISOString(),
    session,
    id: session,
    intervalMs: 900000,
    hash: 'a'.repeat(64),
    digest: 'b'.repeat(64),
    baseRevision: 'c'.repeat(40),
    elapsedMs: 0,
    pass: 0,
  };
  mkdirSync(join(first, 'runs'), { recursive: true });
  writeFileSync(join(first, 'runs', session + '.jsonl'), JSON.stringify(snapshot) + '\n');
  try {
    process.env.RAISHA_HOME = first;
    assert.equal(auditDirectory(), join(first, 'runs'));
    assert.deepEqual(
      audits().map((a) => a.session),
      [session],
    );
    process.env.RAISHA_HOME = second;
    assert.deepEqual(audits(), []);
    delete process.env.RAISHA_HOME;
    assert.equal(auditDirectory(), 'runs');
    assert.equal(auditDirectory('.raisha'), 'runs');
  } finally {
    process.env.RAISHA_HOME = home;
  }
});
