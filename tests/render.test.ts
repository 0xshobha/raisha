import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Checks } from '../src/Checks.tsx';
import { Changes } from '../src/Changes.tsx';
import { Activity } from '../src/Activity.tsx';
import Brief from '../src/Brief.tsx';
import { Composer } from '../src/Composer.tsx';
import { InboxSources } from '../src/InboxSources.tsx';
import { Routines } from '../src/Routines.tsx';
import type { AgendaView } from '../src/agenda-types.ts';
import type { Shift } from '../src/store.ts';
import type { Workspace } from '../src/workspace.ts';

const time = '2026-12-17T09:00:00Z';
function sample(): Shift {
  return {
    id: 'a'.repeat(16),
    mode: 'repair',
    source: 'estimate.mjs',
    sample: true,
    createdAt: time,
    updatedAt: time,
    question: 'Check the documented unit',
    digest: 'b'.repeat(64),
    revision: 'c'.repeat(40),
    state: 'held',
    events: [{ at: time, step: 'resume', detail: 'worker' }],
    baseline: [
      { input: 1800, actual: 1800, expected: 30 },
      { input: 0, actual: 0, expected: 0 },
    ],
    after: [
      { input: 1800, actual: 30, expected: 30 },
      { input: 0, actual: 0, expected: 0 },
    ],
    patch: '--- a/estimate.mjs\n+++ b/estimate.mjs\n@@ -1 +1 @@\n-old\n+new\n',
    hash: 'd'.repeat(64),
    regression: { red: true, green: true, before: 'error', after: 'pass' },
    decision: 'Cloud review pending.',
    review: 'Private interpretation',
  };
}
test('a saved review shows the measurements and recovery without owner controls or private notes', () => {
  const s = sample();
  delete s.review;
  s.question = '';
  const content = renderToStaticMarkup(createElement(Brief, { s, audio: 'audio', name: 'Saved review' }));
  assert.match(content, /30 minutes instead of 1,800. Cloud review pending/);
  s.baseline![0].actual = 120;
  const other = renderToStaticMarkup(createElement(Brief, { s, audio: 'audio', name: 'Saved review' }));
  assert.doesNotMatch(other, /instead of 1,800/);
  assert.match(content, /Recovered from checkpoint/);
  assert.match(content, /type="submit" aria-label="Ask"/);
  assert.match(content, /1 of 2 cases failed/);
  assert.match(content, /Awaiting SonarQube analysis/);
  assert.doesNotMatch(
    content,
    /Keep for review|Set aside|Start follow-up|Review notes|Rename shift|Private interpretation/,
  );
});
test('a broken case stays prominent even when the headline example is fixed', () => {
  const s = sample();
  s.after![1].actual = 1;
  s.decision = 'One case still fails';
  const brief = renderToStaticMarkup(createElement(Brief, { s, name: 'Review' }));
  assert.match(brief, /<h2>One case still fails<\/h2>/);
  const table = renderToStaticMarkup(createElement(Checks, { s }));
  assert.match(table, /Regressed \(1\)/);
  assert.match(table, /Fixed \(1\)/);
  assert.doesNotMatch(table, /Still failing \(1\)/);
});
test('the patch and timeline render source and event content as text', () => {
  const s = sample();
  s.events.push({ at: time, step: 'scope', detail: '<script>unsafe</script>' });
  const activity = renderToStaticMarkup(createElement(Activity, { s }));
  assert.match(activity, /Resumed from checkpoint/);
  assert.match(activity, /&lt;script&gt;/);
  const diff = renderToStaticMarkup(
    createElement(Changes, { hash: s.hash!, patch: s.patch!.replace('+new', '+<script>unsafe</script>') }),
  );
  assert.match(diff, /estimate.mjs/);
  assert.match(diff, /&lt;script&gt;/);
  assert.doesNotMatch(activity + diff, /<script>/);
});
test('a follow-up cannot use a changed target and never inherits repair permission', () => {
  const parent = sample();
  const data: Workspace = {
    model: true,
    tirion: true,
    sandbox: true,
    voice: true,
    sonar: false,
    sample: true,
    source: parent.source,
    digest: 'new snapshot',
    cases: 2,
    contract: '',
    error: '',
    active: [],
    audits: [],
    meta: {},
    shifts: [parent],
  };
  const html = renderToStaticMarkup(
    createElement(Composer, { data, parent, busy: false, start: () => assert.fail('unexpected submit') }),
  );
  assert.match(html, /source changed/);
  assert.match(html, /id="modes-label">Permission/);
  assert.match(html, /role="group" aria-labelledby="modes-label"/);
  assert.match(html, /aria-pressed="true"[^>]*>Sample checks · no AI/);
  assert.match(html, /aria-pressed="false"[^>]*>Propose a fix/);
  assert.match(html, /disabled="">Start shift/);
});

function inboxView(): AgendaView {
  const off = { enabled: false, next: 0, period: 15, failures: 0 };
  return {
    beat: 0,
    tasks: [],
    history: [],
    vault: true,
    paired: true,
    model: false,
    desktopSaved: false,
    alerts: { enabled: false, verified: false },
    connected: { gmail: false, discord: true, slack: false, telegram: false },
    jobs: {
      gmail: off,
      slack: off,
      telegram: off,
      check: off,
      plan: off,
      brief: off,
      discord: { ...off, enabled: true, period: 5, next: Date.parse('2090-05-01T18:28:00Z') },
    },
  };
}

function inboxScreens(view: AgendaView) {
  const props = { view, busy: false, submit: async () => false };
  return [InboxSources, Routines].map((screen) => renderToStaticMarkup(createElement(screen, props)));
}

test('connections and routines respect the later provider deadline across midnight in India', () => {
  const view = inboxView();
  const job = view.jobs.discord;
  job.retryAt = Date.parse('2090-05-01T18:36:00Z');
  job.check = { at: job.next, error: 'Try again later.' };
  const screens = inboxScreens(view);
  assert.match(screens[0], /Auto-sync every 5 min/);
  for (const html of screens) {
    assert.match(html, /Next 2 May, 12:06:00 am IST/i);
    assert.doesNotMatch(html, /Next 1 May/);
  }
  job.retryAt = job.next - 60000;
  for (const html of inboxScreens(view)) assert.match(html, /Next 1 May, 11:58:00 pm IST/i);
});

test('a due, running or stopped import never advertises a stale next start', () => {
  const view = inboxView();
  const job = view.jobs.discord;
  job.next = 1;
  for (const html of inboxScreens(view)) assert.match(html, /Due now/);
  job.lease = { id: 'running', until: Date.now() + 60000 };
  for (const html of inboxScreens(view)) assert.doesNotMatch(html, /Due now|Next \d/);
  delete job.lease;
  job.enabled = false;
  const [paused] = inboxScreens(view);
  assert.doesNotMatch(paused, /Auto-sync|Due now|Next \d/);
  assert.match(paused, /Sync every 5 min/);
});

test('an uncertain repair offers a hold instead of a retry or approval', () => {
  const s = sample();
  s.correction = { state: 'requested', firstHash: s.hash!, misses: 1, red: true, green: false };
  delete s.review;
  const render = () =>
    renderToStaticMarkup(createElement(Brief, { s, name: 'Interrupted', update: async () => true }));
  s.state = 'running';
  assert.match(render(), /Close without retrying/);
  assert.doesNotMatch(render(), /Resume shift|Resume this shift/);
  s.state = 'held';
  assert.doesNotMatch(render(), /Keep for review/);
});

test('DM checks require a paired reply channel and show the active scope', () => {
  const view = inboxView();
  const workspace = {
    source: 'estimate.mjs',
    digest: 'a'.repeat(64),
    sandbox: true,
    sample: true,
    cases: 7,
  } as Workspace;
  const render = () =>
    renderToStaticMarkup(
      createElement(InboxSources, { view, workspace, busy: false, submit: async () => true }),
    );
  assert.doesNotMatch(render(), /Allow checks for this DM/);
  view.jobs.discord.repliesSince = 123;
  assert.match(render(), /Allow checks for this DM/);
  view.jobs.discord.contractAccess = { digest: workspace.digest, since: 200 };
  assert.match(render(), /Stop DM checks/);
  workspace.digest = 'b'.repeat(64);
  assert.match(render(), /Source changed/);
  view.paired = false;
  assert.doesNotMatch(render(), /Stop DM checks|Allow checks for this DM/);
});

import recorded from '../src/sample-review.json' with { type: 'json' };
import trace from '../src/sample-restart.json' with { type: 'json' };

test('the saved sample identifies the measured hold and only its matched restart', () => {
  const s = structuredClone(recorded.shift) as Shift;
  const screen = () =>
    renderToStaticMarkup(createElement(Brief, { s, audio: 'audio', name: 'Saved review' }));
  assert.ok(trace.every((row) => row.id === s.id));
  assert.equal(trace.at(-1)?.counts?.patch, 1);
  assert.equal(trace.at(-1)?.hash, s.hash);
  assert.equal(trace.find((row) => row.action === 'SIGKILL')?.hash, s.hash);
  assert.match(screen(), /1,800 min observed/);
  assert.match(screen(), /On hold · local checks passed · patch quality check unverified/);
  assert.match(screen(), /17 Dec · On hold/);
  assert.match(screen(), /18 Dec · Candidate passed SonarQube/);
  assert.match(screen(), /Check 1c40191/);
  assert.match(screen(), /Restart evidence/);
  assert.match(screen(), /Original decision · 17 Dec/);
  assert.match(screen(), /Original briefing · 17 Dec 2026/);
  assert.doesNotMatch(screen(), /Cloud review pending/);
  assert.match(screen(), /aeeb36dd9b1b1c13d5a596016846bbe480eb22ef/);
  assert.match(screen(), /analysisId=7941174d-30fa-44ae-8450-3efcff09612c/);
  assert.match(screen(), /85.08% of lines.*84.2% overall.*86.1% on new code/);
  assert.doesNotMatch(screen(), /Submission main unverified|Awaiting SonarQube|No analysis linked/);
  s.revision = 'a'.repeat(40);
  assert.doesNotMatch(screen(), /Restart evidence|aeeb36d|86.1% on new code/);
  assert.doesNotMatch(screen(), /Candidate passed SonarQube|Check 1c40191/);
  assert.match(screen(), /patch quality check unverified/);
  s.invalid = true;
  assert.doesNotMatch(screen(), /1,800 min observed/);
});

test('configured inboxes distinguish an old import from a saved credential or a pause', () => {
  const view = inboxView();
  const screen = () => inboxScreens(view)[0];
  assert.match(screen(), /Unverified/);
  const job = view.jobs.discord;
  job.finished = Date.now() - 11 * 60000;
  assert.match(screen(), /Stale/);
  assert.match(screen(), /Verified/);
  job.enabled = false;
  assert.match(screen(), /Paused/);
  job.error = 'Expired';
  assert.match(screen(), /Verification needs attention/);
});

import { heartbeat } from '../src/Operations.tsx';
test('active work does not imply a fresh worker', () => {
  assert.equal(heartbeat(false, 100, true).status, 'Stalled');
  assert.equal(heartbeat(true, 0, true).status, 'Stalled');
  assert.equal(heartbeat(true, 100, false).status, 'Idle');
  assert.equal(heartbeat(true, 100, true).status, 'Running');
});
