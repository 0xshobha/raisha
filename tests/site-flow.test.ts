import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { check } from '../service/check.ts';

test('public site preserves the recorded decision and removes stale passes when providers fail', async (t) => {
  const dom = new JSDOM(readFileSync('showcase/index.html', 'utf8'), { url: 'https://example.test/' });
  const w = dom.window;
  Object.assign(globalThis, {
    window: w,
    document: w.document,
    location: w.location,
    HTMLElement: w.HTMLElement,
    HTMLAudioElement: w.HTMLAudioElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  t.after(() => w.close());
  let available = true;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.credentials, 'omit');
    if (!available) return Response.json({ message: 'Unavailable' }, { status: 503 });
    if (url === '/api/check') return Response.json(check(String(init.body)));
    assert.equal(url, '/api/quality');
    return Response.json({
      result: 'OK',
      revision: 'a'.repeat(40),
      analysis: 'test',
      checked: '2026-12-18T00:00:00Z',
      values: { open_issues: 0 },
    });
  });
  const text = (id: string) => document.getElementById(id)!.textContent!;
  async function click(name: string) {
    const b = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === name);
    assert.ok(b, name);
    await act(async () => b.click());
  }
  await act(async () => {
    await import('../showcase/main.tsx');
  });
  assert.match(text('workflows'), /Original verdict/);
  assert.match(text('workflows'), /Candidate passed SonarQube/);
  assert.equal(
    document.querySelector('#workflows a[href*="runs/"]')?.getAttribute('href'),
    'https://github.com/0xshobha/raisha/runs/155236232531',
  );
  await click('Run all seven tests');
  assert.match(text('checks'), /Original failed 5 tests. Proposal passed 7 of 7/);
  await click('Reset comparison');
  assert.doesNotMatch(text('checks'), /Proposal passed/);
  await click('Crash recovery');
  assert.match(text('workflows'), /One patch survived/);
  await click('Simulate a duplicate write');
  assert.match(text('workflows'), /Stop and reconcile/);
  await click('Restore recorded events');
  assert.match(text('workflows'), /One patch survived/);
  await click('CI failures');
  const field = document.querySelector<HTMLTextAreaElement>('#attempts')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'bad');
    field.dispatchEvent(new w.Event('input', { bubbles: true }));
  });
  assert.match(text('workflows'), /2–50 attempts/);
  await click('Reset example');
  assert.match(text('workflows'), /Repeated failure/);
  await click('API retries');
  assert.match(text('contract'), /input \* 1000/);
  await click('Quality gate');
  await click('Check main');
  assert.match(text('workflows'), /Gate passed/);
  available = false;
  await click('Refresh analysis');
  assert.match(text('workflows'), /Unverified/);
  assert.doesNotMatch(text('workflows'), /Gate passed/);
  await click('Billing');
  assert.match(text('contract'), /Unavailable/);
  assert.doesNotMatch(text('contract'), /Download Node test/);
});
