import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Task } from '../src/agenda-types.ts';
import { focus, spoken } from '../src/focus.ts';
import { calendar } from '../src/calendar.ts';
import { parseDraft, goalInput } from '../src/priority.ts';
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
