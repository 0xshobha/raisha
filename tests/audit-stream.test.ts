import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runCrew } from '../src/workflow.ts';

// Exercise the actual Omega runner with controlled chat-completions streams.
function replay(
  t: TestContext,
  replies: (string | null | Error)[],
  audit: boolean,
  replaySafeVerification = false,
) {
  const dir = mkdtempSync(join(tmpdir(), 'raisha-stream-'));
  const previous = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'offline-replay';
  t.after(() => {
    if (previous === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  const steps: string[] = [];
  let calls = 0,
    checks = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    const text = replies[calls++];
    assert.notEqual(text, undefined, 'model request exceeded the test budget');
    if (text instanceof Error) throw text;
    const delta = { content: text ?? 'incomplete' };
    const chunk = { choices: [{ index: 0, delta, finish_reason: text === null ? null : 'stop' }] };
    return new Response('data: ' + JSON.stringify(chunk) + '\n\n', {
      headers: { 'Content-Type': 'text/event-stream' },
    });
  });
  const result = runCrew({
    id: 'test-crew',
    dir,
    audit,
    replaySafeVerification,
    question: 'Review the units',
    evidence: 'One case',
    execute: async () => {
      checks++;
      return 'verified once';
    },
    progress: (step, detail) => steps.push(step + ':' + detail.split(' ')[0]),
    save: () => {},
  });
  return {
    result,
    counts: () => [calls, checks],
    retries: () => steps.filter((step) => step.endsWith('.retrying')),
  };
}

test('a cut audit review retries once without repeating verification', async (t) => {
  const run = replay(t, ['inspection', null, 'finished review'], true);
  assert.equal(await run.result, 'finished review');
  assert.deepEqual(run.counts(), [3, 1]);
  assert.deepEqual(run.retries(), ['review:workflow.step.retrying']);
});
test('three cut audit streams stop the batch before verification', async (t) => {
  const run = replay(t, [null, null, null], true);
  await assert.rejects(run.result, /incomplete/);
  assert.deepEqual(run.counts(), [3, 0]);
  assert.deepEqual(run.retries(), Array(2).fill('inspect:workflow.step.retrying'));
});
test('a second interrupted review can recover without repeating the check', async (t) => {
  const run = replay(t, ['inspection', null, null, 'complete'], true);
  assert.equal(await run.result, 'complete');
  assert.deepEqual(run.counts(), [4, 1]);
  assert.deepEqual(run.retries(), Array(2).fill('review:workflow.step.retrying'));
});
test('an ordinary shift does not repeat an interrupted review', async (t) => {
  const run = replay(t, ['inspection', null], false);
  await assert.rejects(run.result, /incomplete/);
  assert.deepEqual(run.counts(), [2, 1]);
  assert.deepEqual(run.retries(), []);
});

test('an audit recovers a failed network read on both agents with one verification', async (t) => {
  const failure = new TypeError('fetch failed');
  const run = replay(t, [failure, 'investigate', failure, 'reviewed'], true);
  assert.equal(await run.result, 'reviewed');
  assert.deepEqual(run.counts(), [4, 1]);
  assert.deepEqual(run.retries(), ['inspect:workflow.step.retrying', 'review:workflow.step.retrying']);
});
test('a provider refusal is not a failed network read', async (t) => {
  const run = replay(t, [new Error('429 quota')], true);
  await assert.rejects(run.result, /quota/);
  assert.deepEqual(run.counts(), [1, 0]);
});
test('ordinary shifts keep provider recovery without a workflow retry', async (t) => {
  const run = replay(t, [new TypeError('fetch failed'), 'inspection', 'reviewed'], false);
  assert.equal(await run.result, 'reviewed');
  assert.deepEqual(run.counts(), [3, 1]);
  assert.deepEqual(run.retries(), []);
});

test('a checkpointed repair only retries the interrupted review', async (t) => {
  const run = replay(t, ['investigation', new TypeError('fetch failed'), 'reviewed'], false, true);
  assert.equal(await run.result, 'reviewed');
  assert.deepEqual(run.counts(), [3, 1]);
  assert.deepEqual(run.retries(), ['review:workflow.step.retrying']);
});
