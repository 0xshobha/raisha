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
  let head = 'a'.repeat(40);
  let corrupted = true;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.credentials, 'omit');
    if (!available) return Response.json({ message: 'Unavailable' }, { status: 503 });
    if (url.endsWith('.jsonl'))
      return new Response(corrupted ? 'incomplete' : readFileSync('runs/verified' + url, 'utf8'));
    if (url === 'https://api.github.com/repos/0xshobha/raisha/commits/main')
      return Response.json({ sha: head });
    if (url.includes('/check-runs/'))
      return Response.json({
        app: { id: 12526, slug: 'sonarqubecloud' },
        id: 155236232531,
        name: 'SonarCloud Code Analysis',
        status: 'completed',
        conclusion: 'success',
        head_sha: '1c40191fb9104808e12ff47b1235a6e89405e882',
        output: { title: 'Quality Gate passed' },
        completed_at: '2026-12-18T15:17:01Z',
        details_url: 'https://sonarcloud.io/dashboard?id=0xshobha_raisha',
      });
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
    for (let i = 0; i < 100 && text('night').includes('Checking log'); i++)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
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
  await click('Replay 8,700 inputs');
  assert.match(text('night'), /Replay unverified/);
  corrupted = false;
  await click('Replay 8,700 inputs');
  assert.match(text('night'), /8,698 original errors → 0 proposal errors/);
  assert.match(text('night'), /Review 29 of 29/);
  assert.match(text('night'), /20 Dec 2026/);
  assert.match(text('night'), /29 reads of one/);
  assert.doesNotMatch(text('night'), /Show retry/);
  assert.match(text('decision'), /Hold/);
  await click('Candidate 1c40191✓ Passed');
  assert.match(text('decision'), /Human review/);
  await click('Verify on GitHub');
  assert.match(text('decision'), /Live GitHub lookupHuman review/);
  available = false;
  await click('Check again');
  assert.match(text('decision'), /HoldCheck unavailable/);
  assert.doesNotMatch(text('decision'), /Human review/);
  available = true;
  await click('Main adf15dd✓ Passed');
  assert.match(text('decision'), /Omega record/);
  await click('Show interruption');
  assert.match(text('recovery'), /SIGKILL/);
  await click('Show recovery');
  assert.match(text('recovery'), /1 patch, 1 resume/);
  await click('Replay from start');
  await click('Previous experiment · 18–19 Dec');
  assert.doesNotMatch(text('night'), /Log fingerprint matched/);
  await click('Replay 8,700 inputs');
  assert.match(text('night'), /Review 24 of 29/);
  const slider = document.querySelector<HTMLInputElement>('#batch')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value')!.set!.call(slider, '0');
    slider.dispatchEvent(new w.Event('input', { bubbles: true }));
  });
  assert.match(text('night'), /Inputs 0–299 seconds · 298 original errors/);
  await click('Show retry');
  assert.match(text('night'), /Investigator retried once/);
  await click('Run all seven tests');
  assert.match(text('checks'), /Original failed 5 tests. Proposal passed 7 of 7/);
  await click('Reset comparison');
  assert.doesNotMatch(text('checks'), /Proposal passed/);
  await click('Crash recovery');
  assert.match(text('workflows'), /One patch survived/);
  assert.match(text('workflows'), /35.39 minutes missing/);
  assert.match(text('workflows'), /5,400 inputs counted/);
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
  assert.match(text('workflows'), /GitHub main matches/);
  head = 'b'.repeat(40);
  await click('Refresh analysis');
  assert.match(text('workflows'), /Hold. GitHub main is at bbbbbbb/);
  head = '';
  await click('Refresh analysis');
  assert.match(text('workflows'), /Hold. GitHub main could not be verified/);
  available = false;
  await click('Refresh analysis');
  assert.match(text('workflows'), /Unverified/);
  assert.doesNotMatch(text('workflows'), /Gate passed/);
  await click('Billing');
  assert.match(text('contract'), /Unavailable/);
  assert.doesNotMatch(text('contract'), /Download Node test/);
});
