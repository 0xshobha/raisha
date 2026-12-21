import { spawnSync } from 'node:child_process';
import { gitEnv } from './executable.ts';

export const sampleSha = '1c40191fb9104808e12ff47b1235a6e89405e882';
const parent = 'f61cbb621302a1daafc84ffdeba9e80196aecb96';
const remote = 'https://github.com/0xshobha/raisha.git';

function git(args: string[]) {
  const r = spawnSync('/usr/bin/git', args, {
    encoding: 'utf8',
    timeout: 60000,
    env: { ...gitEnv, GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return r.status === 0 ? r.stdout.trim() : undefined;
}

// The saved proposal is outside main's history. Never fetch a URL or revision supplied by a log.
export function ensureSample(run = git) {
  if (run(['rev-parse', '--is-inside-work-tree']) !== 'true')
    throw Error('Run from a Git checkout with Git installed.');
  const ready = () =>
    run(['rev-list', '--parents', '-n', '1', sampleSha]) === sampleSha + ' ' + parent &&
    run(['cat-file', '-t', parent]) === 'commit';
  if (ready()) return 'Candidate and parent found locally.';
  const fetched = run([
    'fetch',
    '--no-tags',
    '--no-recurse-submodules',
    '--no-write-fetch-head',
    remote,
    sampleSha,
  ]);
  if (fetched === undefined || !ready())
    throw Error(
      'Candidate unavailable. Check network access and use a full clone. Run git fetch --no-tags ' +
        remote +
        ' ' +
        sampleSha,
    );
  return 'Fetched and verified the public candidate and parent. Checkout unchanged.';
}
