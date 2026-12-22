import { spawnSync } from 'node:child_process';
import { accessSync, constants, cpSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

function step(title, args) {
  console.log('\n' + title);
  const r = spawnSync(process.execPath, args, {
    stdio: 'inherit',
    timeout: 120000,
    env: { PATH: process.env.PATH, LANG: 'C.UTF-8' },
  });
  if (r.status !== 0) throw Error(title + ' did not complete. Check the output above.');
}
function preflight() {
  if (process.platform !== 'linux' || Number(process.versions.node.split('.')[0]) < 24)
    throw Error('Use Linux with Node 24 and pnpm install --frozen-lockfile.');
  for (const tool of ['git', 'diff', 'bwrap', 'ffmpeg', 'base64']) {
    try {
      accessSync('/usr/bin/' + tool, constants.X_OK);
    } catch {
      throw Error('Missing executable /usr/bin/' + tool + '. See docs/review.md for Linux prerequisites.');
    }
  }
  const probe = spawnSync(
    '/usr/bin/bwrap',
    [
      '--die-with-parent',
      '--unshare-all',
      '--ro-bind',
      '/usr',
      '/usr',
      '--ro-bind',
      '/lib',
      '/lib',
      '--ro-bind-try',
      '/lib64',
      '/lib64',
      '--clearenv',
      '/usr/bin/true',
    ],
    { timeout: 5000 },
  );
  if (probe.status !== 0)
    throw Error(
      'Bubblewrap cannot start. Use a Linux host with unprivileged user namespaces. See docs/review.md.',
    );
}
async function replay() {
  const { replayEvidence } = await import('../src/verify-audit.ts');
  const dir = mkdtempSync(join(tmpdir(), 'raisha-judge-'));
  try {
    const proposal = join(dir, 'proposal');
    cpSync('sample', proposal, { recursive: true });
    cpSync('runs/proposal', proposal, { recursive: true });
    const { report: r } = replayEvidence('runs/verified/8b5fb3686288f6ed.jsonl', proposal);
    assert.ok(
      r.complete &&
        r.reviewed === 29 &&
        r.gateRecord?.matched === 29 &&
        r.gateRecord.humanReview === 29 &&
        r.candidateMisses === 0 &&
        r.replayedInputs === 8700,
      'December 20 record incomplete or unexpected',
    );
    console.log('Recorded UTC', r.started, '→', r.last, '·', r.session);
    console.log(
      r.regression,
      '·',
      r.replayedInputs,
      'inputs · misses',
      r.originalMisses,
      '→',
      r.candidateMisses,
    );
    console.log(
      r.gateRecord.matched,
      'reads of one candidate analysis · human review only. Replay cannot establish human absence.',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
try {
  preflight();
  const { ensureSample } = await import('../src/sample-candidate.ts');
  console.log(ensureSample());
  step('1 · Saved regression and patch', ['runs/verify.mjs']);
  step('2 · Offline Omega restart · fixture model and saved patch', [
    '--import',
    'tsx',
    'src/restart-demo.ts',
  ]);
  console.log('\n3 · December 20 · offline audit replay');
  await replay();
  step('4 · Live GitHub lookup · two historical SonarQube results', ['--import', 'tsx', 'src/gate-demo.ts']);
  console.log('\nVerified. Only 1c40191 qualifies for human review. Nothing merged.');
} catch (error) {
  console.error('HOLD ·', error.message);
  process.exitCode = 1;
}
