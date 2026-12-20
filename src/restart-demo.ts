import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { create } from './assignment.ts';
import { load, folder, type Shift } from './store.ts';
import { work } from './engine.ts';
import { intact } from './integrity.ts';

function fixture(home: string) {
  const files = ['estimate.mjs', 'regression.test.mjs'].map(
    (name) =>
      "printf '%s' '" +
      readFileSync(join('runs/proposal', name)).toString('base64') +
      "' | /usr/bin/base64 -d > " +
      name,
  );
  writeFileSync(
    join(home, 'tirion'),
    [
      '#!/bin/sh',
      'set -eu',
      'test ! -e regression.test.mjs',
      ...files,
      'echo \'{"outcome":{"status":"completed"}}\'',
    ].join('\n'),
    { mode: 0o700 },
  );
  return { PATH: home + ':/usr/bin', GEMINI_API_KEY: 'offline' };
}

function checkpoint(id: string) {
  return JSON.parse(readFileSync(join(folder(id), 'checkpoint.json'), 'utf8'));
}

async function child(id: string, cut: boolean, live: boolean) {
  const request = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    const s = load(id);
    if (
      cut &&
      s.hash &&
      s.events.at(-1)?.step === 'workflow_review' &&
      checkpoint(id).nextNodeIds.includes('review')
    ) {
      process.kill(process.pid, 'SIGKILL');
      throw Error('Signal failed');
    }
    if (live) {
      try {
        const response = await request(...args);
        if (!response.ok) console.error('Provider HTTP', response.status);
        return response;
      } catch (error) {
        console.error('Transport failed');
        throw error;
      }
    }
    const chunk = {
      choices: [
        {
          index: 0,
          delta: { content: s.assessment ? 'Fixture review' : 'Fixture investigation' },
          finish_reason: 'stop',
        },
      ],
    };
    return new Response('data: ' + JSON.stringify(chunk) + '\n\n', {
      headers: { 'Content-Type': 'text/event-stream' },
    });
  };
  const result = await work(id);
  if (result.failure) throw Error(result.failure);
}

function fact(s: Shift, pid: number) {
  assert.ok(intact(s) && s.hash && s.regression?.red && s.regression.green);
  const passed = s.after?.filter((r) => r.actual === r.expected).length;
  assert.equal(passed, 7);
  const count = (step: string) => s.events.filter((e) => e.step === step).length;
  for (const step of ['intent', 'patch', 'after', 'baseline', 'assessment'])
    assert.equal(count(step), 1, step);
  return {
    at: s.updatedAt,
    shift: s.id,
    pid,
    hash: s.hash,
    patches: count('patch'),
    passed,
    resumes: count('resume'),
    reviews: count('review'),
  };
}

function demo(live: boolean) {
  const home = mkdtempSync(join(tmpdir(), 'raisha-drill-'));
  process.env.RAISHA_HOME = home;
  delete process.env.RAISHA_TARGET;
  try {
    const env = live ? process.env : fixture(home);
    const s = create({
      question: 'Check the sample delivery contract. Leave undocumented units alone.',
      mode: 'repair',
    });
    const run = (phase: string) =>
      spawnSync(
        process.execPath,
        ['--import', 'tsx', import.meta.filename, phase, s.id, live ? 'live' : 'fixture'],
        {
          env: { ...env, RAISHA_HOME: home },
          encoding: 'utf8',
          timeout: live ? 300000 : 30000,
        },
      );
    console.log(
      JSON.stringify({
        mode: live ? 'Live Omega and Tirion' : 'Offline Omega · fixture model and patch',
        base: s.revision,
        shift: s.id,
      }),
    );
    const first = run('interrupt');
    if (first.stderr) console.error(first.stderr);
    assert.equal(first.signal, 'SIGKILL', 'Did not reach review');
    const saved = load(s.id);
    const before = fact(saved, first.pid);
    assert.equal(saved.state, 'running');
    assert.equal(before.reviews, 0);
    const cp = checkpoint(s.id);
    assert.deepEqual(cp.nextNodeIds, ['review']);
    console.log(
      JSON.stringify({
        ...before,
        signal: first.signal,
        checkpoint: 'review',
        lineage: cp.state.toolJournalRunId,
      }),
    );
    const second = run('resume');
    if (second.stderr) console.error(second.stderr);
    assert.equal(second.status, 0, 'Resume failed');
    const done = load(s.id);
    const after = fact(done, second.pid);
    assert.ok(cp.state.toolJournalRunId);
    assert.equal(checkpoint(s.id).state.toolJournalRunId, cp.state.toolJournalRunId);
    assert.equal(after.hash, before.hash);
    assert.notEqual(after.pid, before.pid);
    assert.equal(after.resumes, 1);
    assert.equal(after.reviews, 1);
    assert.equal(done.state, 'held');
    const resumed = done.events.slice(saved.events.length);
    assert.equal(resumed.find((e) => e.step.startsWith('workflow_'))?.step, 'workflow_review');
    console.log(
      JSON.stringify({
        ...after,
        resumedAt: 'review',
        lineage: checkpoint(s.id).state.toolJournalRunId,
        decision: done.decision,
        state: done.state,
      }),
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

const [mode, id, source] = process.argv.slice(2);
if (
  (mode === 'interrupt' || mode === 'resume') &&
  id &&
  process.env.RAISHA_HOME?.startsWith(join(tmpdir(), 'raisha-drill-'))
) {
  await child(id, mode === 'interrupt', source === 'live');
} else if (!mode || (mode === '--live' && !id)) demo(mode === '--live');
else throw Error('Use pnpm demo:restart [--live]');
