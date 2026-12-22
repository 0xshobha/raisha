import { spawnSync } from 'node:child_process';
import { accessSync, constants, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

function step(title, args, capture = false) {
  console.log('\n' + title);
  const r = spawnSync(process.execPath, args, {
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    timeout: 120000,
    env: { PATH: process.env.PATH, LANG: 'C.UTF-8' },
  });
  if (r.status !== 0) throw Error(title + ' did not complete. Check the output above.');
  return r.stdout?.toString().trimEnd();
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
  const report = step(
    '3 · December 20 · offline audit replay',
    ['--import', 'tsx', 'runs/handover.mjs'],
    true,
  );
  console.log(report);
  assert.equal(
    readFileSync('runs/morning-report.md', 'utf8').split('```text\n')[1]?.split('\n```')[0],
    report,
    'Published morning report differs from verified replay',
  );
  console.log('Replay cannot establish human absence.');
  step('4 · Live GitHub lookup · two historical SonarQube results', ['--import', 'tsx', 'src/gate-demo.ts']);
  console.log('\nVerified. Only 1c40191 qualifies for human review. Nothing merged.');
} catch (error) {
  console.error('HOLD ·', error.message);
  process.exitCode = 1;
}
