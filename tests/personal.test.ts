import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Task } from '../src/agenda-types.ts';
import { focus, spoken } from '../src/focus.ts';
import { calendar } from '../src/calendar.ts';
import { ChatBatch } from '../src/dm-tasks.ts';
import { parseDraft, goalInput, parsePlan } from '../src/priority.ts';
import { Agenda } from '../src/agenda.ts';
const now = Date.parse('2026-12-17T23:50:00+05:30');
const task = (title: string, extra: Partial<Task> = {}): Task => ({
  title,
  id: 'abcd',
  source: 'local',
  note: 'Private note',
  due: null,
  repeat: 'once',
  created: now,
  version: 1,
  starred: false,
  completed: null,
  archived: false,
  notified: false,
  ...extra,
});
test('focus respects the India day boundary, due work and archived tasks', () => {
  const rows = [
    task('Tomorrow', { due: now + 600000 }),
    task('Today', { due: now + 599999 }),
    task('Closed', { completed: now }),
    task('Archived', { archived: true }),
    task('Catch up', { starred: true }),
    task('Review', { due: now }),
  ];
  assert.deepEqual(
    focus(rows, now).map((r) => r.task.title),
    ['Review', 'Catch up', 'Today'],
  );
  const text = spoken(rows, now, 1);
  assert.match(text, /4 open tasks. 1 due. 1 patch needs/);
  assert.doesNotMatch(text, /Private|Tomorrow|Archived|Closed/);
  assert.deepEqual(focus(rows.slice(0, 1), now), []);
});
test('calendar escapes multiline titles, folds Unicode and exports only open occurrences', () => {
  const title = 'go\\today, yes;\r\nEND:VEVENT\rATTENDEE:test\n' + 'उदाहरण'.repeat(14);
  const ics = calendar(
    [
      task(title, { due: now, repeat: 'daily' }),
      task('Later'),
      task('Over', { completed: now, due: now }),
      task('Old', { archived: true, due: now }),
    ],
    now,
  );
  assert.equal(ics.split('\r\nEND:VEVENT\r\n').length, 2);
  assert.match(ics, /DTSTART:20261217T182000Z/);
  assert.match(ics, /TRIGGER:-PT5M/);
  assert.doesNotMatch(ics, /Private|Over|Later|Old|RRULE|\uFFFD|[\r\n]ATTENDEE/);
  assert.ok(ics.split('\r\n').every((line) => Buffer.byteLength(line) <= 75));
  assert.ok(
    ics
      .replaceAll('\r\n ', '')
      .includes('SUMMARY:go\\\\today\\, yes\\;\\nEND:VEVENT\\nATTENDEE:test\\n' + 'उदाहरण'.repeat(14)),
  );
});
test(
  'local daily narration produces an Ogg and cleans up plaintext',
  { skip: !existsSync('/usr/bin/ffmpeg') },
  async (t) => {
    const home = mkdtempSync(join(tmpdir(), 'personal-'));
    process.env.RAISHA_HOME = home;
    delete process.env.RAISHA_VAULT;
    const a = new Agenda(home);
    t.after(() => {
      a.close();
      rmSync(home, { recursive: true, force: true });
    });
    await a.apply({ action: 'add', title: 'Review docs', note: 'Private note' });
    const audio = await a.listen();
    assert.equal(audio.subarray(0, 4).toString(), 'OggS');
    assert.ok(audio.length > 1000);
    assert.deepEqual(readdirSync(join(home, 'personal')), ['agenda.sqlite']);
  },
);

test('goal drafts require a short goal and a bounded editable list of distinct text items', () => {
  assert.throws(() => goalInput.parse({ goal: 'Review', tasks: [] }));
  assert.throws(() => goalInput.parse({ goal: 'x'.repeat(451) }));
  const steps = ['Check the contract', 'Measure the baseline', 'Review the result'];
  assert.deepEqual(parseDraft('```json\n' + JSON.stringify(steps) + '\n```'), steps);
  const raw = JSON.stringify(steps);
  assert.deepEqual(parseDraft('  ' + raw + '  '), steps);
  assert.deepEqual(parseDraft('```JSON\r\n' + raw + '  \n```'), steps);
  assert.throws(() => parseDraft('```json\n' + raw));
  assert.throws(() => parseDraft(raw + '\n```'));
  assert.throws(() => parseDraft('[ ' + ' '.repeat(10000) + raw.slice(1)));
  for (const invalid of [
    [],
    ['Buy'],
    ['x', 'y', 'X'],
    ['x', 'y', 'https://example.org'],
    [...steps, {}],
    [...steps, 'a', 'b', 'c', 'd'],
  ]) {
    assert.throws(() => parseDraft(JSON.stringify(invalid)));
  }
});

test('model focus blocks require an eligible action and a bounded time, never raw prose', () => {
  const load = { open: 2, due: 1, priority: 1, reviews: 1, interruptions: 0 };
  const block = (first: string, minutes: number) => JSON.stringify({ first, minutes });
  assert.match(parsePlan(block('due', 15), load), /15 minutes.*earliest/);
  for (const text of [
    block('review', 10),
    block('due', 0),
    block('due', 31),
    block('due', 8),
    block('delete', 5),
    'plain text',
    '{"first":"due","minutes":5,"note":"private"}',
  ])
    assert.throws(() => parsePlan(text, load));
  const idle = { ...load, open: 0, due: 0, priority: 0, reviews: 0 };
  assert.match(parsePlan(block('clear', 0), idle), /free/);
  assert.throws(() => parsePlan(block('task', 10), idle));
  assert.throws(() => parsePlan(block('clear', 10), idle));
  assert.match(parsePlan(block('review', 30), { ...load, due: 0 }), /pending change/);
  assert.match(parsePlan(block('priority', 10), { ...load, due: 0 }), /starred/);
});

test('DM focus uses local ordering, private references and no titles in audio or text', () => {
  const chat = new ChatBatch(
    [
      task('Secret later', { id: 'a', due: now + 86400000 }),
      task('Secret star', { id: 'b', starred: true }),
      task('Secret due', { id: 'c', due: now }),
      task('Secret done', { completed: now }),
    ],
    now,
    false,
  );
  const ask = (text: string, sent = now) => chat.accept({ text, sent }, () => assert.fail());
  assert.equal(ask('!plan', now - 1), undefined);
  assert.equal(chat.summary(now, 0), undefined);
  assert.equal(ask('!voice plan'), undefined);
  const reply = chat.summary(now, 0)!;
  assert.equal(reply.voice, true);
  assert.match(reply.speech, /10 minutes. Due now.*15 minutes. Starred/);
  assert.doesNotMatch(JSON.stringify(reply), /Secret|Private note|20 min/);
  assert.match(reply.text, /10 min · [a-f0-9]{8} · due/);
  assert.doesNotMatch(reply.speech, /[a-f0-9]{8}/);
  const empty = new ChatBatch([], now, false);
  empty.accept({ text: '!plan', sent: now }, () => assert.fail());
  assert.match(empty.summary(now, 0)!.text, /Nothing to work/);
});

test('chat lists reach page 400 without leaking titles or mixing in closed tasks', () => {
  const rows = Array.from({ length: 2000 }, (_, i) =>
    task('Private title', { id: String(i), due: now - i * 60000, repeat: 'weekdays', starred: true }),
  );
  const ask = (query: string) => {
    const batch = new ChatBatch(
      [
        task('Archived', { archived: true, starred: true }),
        task('Closed', { completed: now, starred: true }),
        ...rows,
      ],
      now,
      false,
    );
    for (const text of ['!voice plan', query])
      assert.equal(
        batch.accept({ text, sent: now }, () => assert.fail()),
        undefined,
      );
    const reply = batch.summary(now, 0, true)!;
    assert.doesNotMatch(JSON.stringify(reply), /Private|Archived|Closed/);
    assert.doesNotMatch(reply.speech, /[a-f0-9]{8}/);
    assert.ok(reply.text.length <= 1000);
    return reply.text;
  };
  for (const query of ['!tasks 400', '!tasks starred 400', '!tasks repeat 400', '!tasks due 400']) {
    const text = ask(query);
    assert.match(text, /Page 400 of 400/);
    assert.equal(text.match(/^[a-f0-9]{8} · starred · weekdays · due/gm)?.length, 5);
  }
  assert.match(ask('!tasks starred 401'), /Last page is 400. Try !tasks starred 400/);
  assert.match(ask('!tasks repeat 399'), /Next !tasks repeat 400/);
});
