import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { initialAgenda } from '../src/agenda.ts';
import sample from '../src/sample-review.json';

test('review navigation, offline indicators and personal actions stay independent', async (t) => {
  const dom = new JSDOM('<div id="root"></div>', {
    url: 'https://example.test/#center',
    pretendToBeVisual: true,
  });
  const w = dom.window;
  Object.assign(globalThis, {
    window: w,
    document: w.document,
    location: w.location,
    HTMLElement: w.HTMLElement,
    requestAnimationFrame: w.requestAnimationFrame.bind(w),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  w.matchMedia = () =>
    ({ matches: false, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
  w.scrollTo = () => {};
  const hooks = registerHooks({
    load(url, ctx, next) {
      if (url.endsWith('.css')) return { shortCircuit: true, format: 'module', source: 'export default {}' };
      return next(url, ctx);
    },
  });
  const nativeInterval = globalThis.setInterval;
  const intervals = new Set<ReturnType<typeof setInterval>>();
  t.mock.method(globalThis, 'setInterval', (...args: Parameters<typeof setInterval>) => {
    const id = nativeInterval(...args);
    intervals.add(id);
    return id;
  });
  t.after(() => {
    hooks.deregister();
    intervals.forEach(clearInterval);
    w.close();
  });
  const shifts = {
    shifts: [sample.shift],
    active: [],
    audits: [] as object[],
    meta: { [sample.shift.id]: { notes: [] } },
    source: 'estimate.mjs',
    cases: 7,
    contract: 'Expected minutes',
    sample: true,
  };
  const agenda = {
    ...initialAgenda(Date.now()),
    tasks: Array.from({ length: 4 }, (_, i) => ({
      id: 'task' + i,
      title: 'Fixture ' + i,
      note: 'note',
      version: 1,
      created: Date.now(),
      completed: i === 2 ? Date.now() : null,
      archived: i === 3,
      starred: i === 0,
      due: i === 0 ? Date.now() - 1000 : null,
      source: 'local',
      repeat: 'once',
      notified: false,
    })),
    model: true,
    beat: Date.now(),
    connected: {},
    alerts: { verified: false, enabled: false },
    vault: false,
    paired: false,
    desktopSaved: false,
  };
  let offline = false,
    locked = false,
    quota = true;
  const actions: Record<string, unknown>[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    switch (url) {
      case '/api/health':
        return Response.json({ beat: Date.now(), ok: true });
      case '/api/shifts':
        return offline ? new Response(null, { status: 503 }) : Response.json(shifts);
      case '/api/agenda': {
        const body = JSON.parse(String(options.body));
        if (body.action !== 'read') actions.push(body);
        if (locked) return Response.json({ locked: true, missingVault: true }, { status: 401 });
        return Response.json(agenda);
      }
      case '/api/goal':
        return quota
          ? Response.json({}, { status: 429 })
          : Response.json({ titles: ['Review change', 'Read test output'] });
      default:
        throw new Error('Unexpected request ' + url);
    }
  });
  const content = () => document.body.textContent ?? '';
  async function go(page: string) {
    await act(async () => {
      w.history.replaceState(null, '', '#' + page);
      w.dispatchEvent(new w.HashChangeEvent('hashchange'));
    });
  }
  async function click(name: string) {
    const button = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === name,
    );
    assert.ok(button, 'Missing button ' + name);
    assert.ok(!button.disabled, name + ' disabled');
    await act(async () => button.click());
  }
  async function fill(selector: string, value: string) {
    const field = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
    assert.ok(field, selector);
    await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
      field.dispatchEvent(new w.Event('input', { bubbles: true }));
    });
  }
  await act(async () => {
    await import('../src/main.tsx');
  });
  assert.match(content(), /Last recorded step/);
  for (const page of ['missions', 'agents', 'activity', 'reports', 'setup', 'audit']) {
    await go(page);
    assert.ok(document.querySelector('main')?.textContent?.trim(), page);
    if (page === 'setup') assert.match(content(), /No SonarQube project/);
    if (page === 'audit') assert.match(content(), /No audit has started/);
  }
  const at = '2026-12-17T16:47:35.000Z';
  shifts.audits.push({
    id: sample.shift.id,
    session: 'synthetic',
    status: 'interrupted',
    failedStep: 'review',
    started: at,
    last: at,
    passes: 1,
    tested: 300,
    retries: 1,
    originalMisses: 299,
    candidateMisses: 0,
    intervals: [{ at, from: 1, to: 300, original: 299, candidate: 0 }],
  });
  async function refresh() {
    await act(async () => {
      document.dispatchEvent(new w.Event('visibilitychange'));
    });
  }
  await refresh();
  assert.match(content(), /28 batches outstanding/);
  assert.match(content(), /Batch 2 stopped during review/);
  assert.doesNotMatch(content(), /Recorded finish/);
  shifts.audits.length = 0;
  offline = true;
  await act(async () => {
    document.dispatchEvent(new w.Event('visibilitychange'));
  });
  assert.match(content(), /Cached data may be stale/);
  await go('center');
  assert.match(content(), /Stale mission data/);
  offline = false;
  await act(async () => {
    document.dispatchEvent(new w.Event('visibilitychange'));
  });
  assert.doesNotMatch(content(), /Stale mission data/);
  await go('today');
  assert.match(content(), /My tasks/);
  await fill('[aria-label="Task title"]', 'Check regression');
  await click('In 1 hour');
  await click('Add');
  assert.equal(actions[0]?.title, 'Check regression');
  assert.equal(typeof actions[0]?.due, 'number');
  await click('Break down a goal');
  await fill('[placeholder="What would you like to accomplish?"]', 'Review a change');
  await click('Draft tasks');
  assert.match(content(), /Wait ten seconds/);
  quota = false;
  await click('Draft tasks');
  assert.equal(actions.length, 1);
  await click('Remove');
  await click('Save tasks');
  assert.equal(actions.length, 2);
  assert.deepEqual(actions[1], { action: 'import', text: '["Read test output"]' });
  await click('Completed');
  assert.match(document.querySelector('.day-tasks')!.textContent!, /Fixture 2/);
  await click('Starred');
  await click('Fixture 0');
  agenda.tasks[0].version++;
  await refresh();
  assert.match(content(), /changed elsewhere/);
  assert.equal(
    document.querySelector<HTMLButtonElement>('li .task-form button[type=submit]')!.disabled,
    true,
  );
  await click('Cancel');
  await click('Import list');
  await fill('.day-import textarea', 'Check CI');
  await click('Import tasks');
  assert.deepEqual(actions[2], { action: 'import', text: 'Check CI' });
  await go('routines');
  assert.match(content(), /worker checks for due work/);
  await go('connections');
  assert.match(content(), /Gmail/);
  locked = true;
  await act(async () => {
    document.dispatchEvent(new w.Event('visibilitychange'));
  });
  assert.match(content(), /private vault is unavailable/);
  assert.doesNotMatch(content(), /My tasks/);
  await go('center');
});
