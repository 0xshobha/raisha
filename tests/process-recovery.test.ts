import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { create } from '../src/assignment.ts';
import { load, folder } from '../src/store.ts';
import { startupAction } from '../src/recovery.ts';

const home = mkdtempSync(join(tmpdir(), 'raisha-boundary-'));
process.env.RAISHA_HOME = home;
delete process.env.RAISHA_TARGET;
test.after(() => rmSync(home, { recursive: true, force: true }));
// Test double in the normal isolated repair mount. A second call fails before writing.
writeFileSync(
  join(home, 'tirion'),
  `#!/bin/sh
set -eu
test ! -e regression.test.mjs
echo 'export function estimateMinutes(eta) { return Math.ceil(eta/60); }' > estimate.mjs
echo 'import assert from "node:assert/strict";import {estimateMinutes} from "./estimate.mjs";assert.equal(estimateMinutes(1800),30);' > regression.test.mjs
echo '{"outcome":{"status":"completed"}}'
`,
);
chmodSync(join(home, 'tirion'), 0o700);

// All model replies are controlled. Only the disposable child can be interrupted.
function worker(id: string, boundary: string) {
  return spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      `
 import fs from 'node:fs';
 import {work,resetFailure} from './src/engine.ts';
 import {load,folder} from './src/store.ts';
 const [id,cut]=process.argv.slice(1);
 const kill=()=>process.kill(process.pid,'SIGKILL');
 const rename=fs.renameSync;
 fs.renameSync=(src,dest)=>{
   rename(src,dest);
   if(dest.endsWith('/shift.json') && load(id).events.at(-1)?.step===cut)kill();
 };
 globalThis.fetch=async()=>{
  const state=load(id);
  const stage=state.assessment?'review':'investigation';
  fs.appendFileSync(folder(id)+'/requests',stage+'\\n');
  if(stage+'-stream'===cut)kill();
  if(cut==='outage')throw new TypeError('offline');
  const chunk={choices:[{index:0,delta:{content:stage+' result'},finish_reason:'stop'}]};
  return new Response('data: '+JSON.stringify(chunk)+'\\n\\n',{headers:{'Content-Type':'text/event-stream'}});
 };
 if(load(id).state==='failed')resetFailure(id);
 await work(id);
 `,
      id,
      boundary,
    ],
    {
      env: { PATH: home + ':/usr/bin', RAISHA_HOME: home, GEMINI_API_KEY: 'offline-replay' },
      timeout: 30000,
      encoding: 'utf8',
    },
  );
}

for (const cut of [
  'investigation-stream',
  'outage',
  'assessment',
  'intent',
  'patch',
  'after',
  'review-stream',
  'review',
  'decision',
]) {
  test('process recovery at ' + cut + ' preserves completed steps', () => {
    const repair = ['intent', 'patch', 'after'].includes(cut);
    const s = create(
      { question: 'Check the sample delivery contract', mode: repair ? 'repair' : 'inspect' },
      false,
      'web',
    );
    const first = worker(s.id, cut);
    if (cut === 'outage') assert.equal(first.status, 0, first.stderr);
    else assert.equal(first.signal, 'SIGKILL', first.stderr);
    const saved = load(s.id);
    assert.equal(saved.state, cut === 'outage' ? 'failed' : cut === 'decision' ? 'held' : 'running');
    assert.equal(startupAction(saved), cut === 'intent' ? 'hold' : undefined);
    const second = worker(s.id, '');
    assert.equal(second.status, 0, second.stderr);
    const done = load(s.id);
    assert.equal(done.state, 'held', done.failure);
    const count = (step: string) => done.events.filter((e) => e.step === step).length;
    assert.equal(count('baseline'), 1);
    assert.equal(count('intent'), repair ? 1 : 0);
    assert.equal(count('patch'), repair && cut !== 'intent' ? 1 : 0);
    if (saved.hash) {
      assert.equal(done.hash, saved.hash);
      assert.equal(count('after'), 1);
      assert.equal(done.after?.filter((r) => r.actual === r.expected).length, 7);
    }
    const calls = readFileSync(join(folder(s.id), 'requests'), 'utf8')
      .trim()
      .split('\n');
    if (cut === 'intent') {
      assert.match(done.decision!, /unconfirmed|confirmed patch/);
      assert.deepEqual(calls, ['investigation']);
      return;
    }
    assert.equal(count('assessment'), 1);
    assert.equal(count('review'), 1);
    assert.equal(count('decision'), 1);
    assert.deepEqual(calls, [
      'investigation',
      ...(['investigation-stream', 'outage'].includes(cut) ? ['investigation'] : []),
      'review',
      ...(cut === 'review-stream' ? ['review'] : []),
    ]);
  });
}
