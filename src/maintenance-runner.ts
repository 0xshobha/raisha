import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  readFileSync,
  realpathSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  lstatSync,
} from 'node:fs';
import { basename, join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { z } from 'zod';
import { snapshot } from '../service/quality.ts';
import { gitEnv } from './executable.ts';
import { isolatedNode } from './probe.ts';
import {
  auditReview,
  debtReview,
  issueReview,
  planSchema,
  repetitions,
  runMaintenance,
  scriptChanges,
  upgradeReview,
} from './maintenance.ts';

function read(file: string, max = 1024 * 1024) {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > max) throw Error('Expected a bounded regular file');
  return readFileSync(file, 'utf8');
}
function git(...args: string[]) {
  return execFileSync('/usr/bin/git', args, {
    env: { ...gitEnv, GIT_NO_LAZY_FETCH: '1' },
    encoding: 'utf8',
    timeout: 5000,
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 1024 * 1024,
  });
}
// Export only reviewed source types. Never mount the repository, .git or user state.
function exportSource(dir: string, sha: string) {
  const paths = git(
    'ls-tree',
    '-r',
    '--name-only',
    sha,
    '--',
    'src',
    'service',
    'showcase',
    'tests',
    'sample/estimate.mjs',
    'runs/proposal/estimate.mjs',
    'package.json',
    'tsconfig.json',
  )
    .trim()
    .split('\n');
  if (paths.length > 500) throw Error('Unexpected tree');
  for (const path of paths) {
    if (!/^(?:[\w-]+\/)*[\w.-]+\.(?:json|tsx?|mjs)$/.test(path)) continue;
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, git('show', sha + ':' + path), { mode: 0o600, flag: 'wx' });
  }
}
function version(dir: string) {
  if (basename(dir) !== 'node_modules' || realpathSync(dir) !== dir)
    throw Error('Use a real node_modules directory');
  const versions = ['core', 'memory', 'sdk'].map((suffix) => {
    const name = '@future-agi/omega-' + suffix;
    const file = realpathSync(join(dir, name, 'package.json'));
    if (!file.startsWith(dir + '/')) throw Error('Dependency escaped installation');
    return z
      .object({ name: z.literal(name), version: z.string().regex(/^\d+\.\d+\.\d+$/) })
      .parse(JSON.parse(read(file))).version;
  });
  if (new Set(versions).size !== 1) throw Error('Mixed Omega versions');
  return versions[0];
}
export function testOutcome(code: number | null, out: string, count: number) {
  const matches = (key: string) => out.match(new RegExp('^# ' + key + ' (\\d+)$', 'gm'));
  const value = (key: string) => {
    const rows = matches(key);
    if (rows?.length !== 1) throw Error('Missing test count');
    return Number(rows[0].split(' ').at(-1));
  };
  if (
    value('tests') !== count ||
    value('pass') + value('fail') !== count ||
    value('skipped') ||
    value('cancelled') ||
    value('todo')
  )
    throw Error('Incomplete test results');
  if (code === 0 && value('fail') === 0) return true;
  if (
    code === 1 &&
    value('fail') > 0 &&
    (out.includes('ERR_ASSERTION') || out.includes("error: 'fetch failed'"))
  )
    return false;
  throw Error('Test infrastructure failed');
}
export async function maintain(config: string, output: string) {
  const plan = planSchema.parse(JSON.parse(read(config)));
  const sha = plan.revision,
    current = resolve('node_modules'),
    proposed = resolve(plan.candidateModules);
  if (
    git('rev-parse', '--show-toplevel').trim() !== process.cwd() ||
    git('rev-parse', sha + '^{commit}').trim() !== sha
  )
    throw Error('Use a pinned commit at repository root');
  git('merge-base', '--is-ancestor', plan.previous, sha);
  const temp = mkdtempSync(join(tmpdir(), 'raisha-checks-'));
  const test = (suite: 'issue-submit' | 'evidence-links' | 'audit-stream', modules = current) => {
    const args = ['--import', 'tsx', '--test', '--test-force-exit', '--test-reporter=tap'];
    if (suite === 'audit-stream')
      args.push('--test-name-pattern=^ordinary shifts keep provider recovery without a workflow retry$');
    const { code, out } = isolatedNode(temp, [...args, 'tests/' + suite + '.test.ts'], modules);
    // A filtered suite may report only the file if the test name has changed.
    if (
      suite === 'audit-stream' &&
      !out.includes('# Subtest: ordinary shifts keep provider recovery without a workflow retry')
    )
      throw Error('Missing recovery case');
    return testOutcome(code, out, suite === 'evidence-links' ? 2 : 1);
  };
  const repeat = (fn: () => boolean) => Array.from({ length: plan.attempts }, fn);
  try {
    exportSource(temp, sha);
    const installed = version(current);
    const manifest = JSON.parse(read(join(temp, 'package.json')));
    if (manifest.name !== 'raisha' || manifest.dependencies['@future-agi/omega-core'] !== installed)
      throw Error('Install the locked Raisha dependencies');
    return await runMaintenance(output, sha, {
      debt: async () => debtReview(sha, await snapshot(), test('issue-submit')),
      dependencies: () => {
        const next = version(proposed);
        return upgradeReview(
          sha,
          installed,
          next,
          repeat(() => test('audit-stream')),
          repeat(() => test('audit-stream', proposed)),
        );
      },
      flakiness: () =>
        repetitions(
          sha,
          'evidence-links',
          repeat(() => test('evidence-links')),
        ),
      issues: () => issueReview(plan.issues),
      incident: () => auditReview(read(plan.audit, 4 * 1024 * 1024), plan.audit),
      documentation: () =>
        scriptChanges(
          git('show', plan.previous + ':package.json'),
          read(join(temp, 'package.json')),
          git('show', sha + ':README.md'),
        ),
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
