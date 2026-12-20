import { gitEnv } from './executable.ts';
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { Shift } from './store.ts';
import { folder, load, record, lock } from './store.ts';
import { checkGate } from './gate.ts';
import { intact, reproduce } from './integrity.ts';
import { filesAt } from './repair.ts';
import { ConfigSchema } from './probe.ts';

type Git = (...args: string[]) => Buffer;

export function sameFiles(git: Git, revision: string, prefix: string, files: Map<string, Buffer>) {
  const entries = git('ls-tree', '--full-tree', '-z', revision + ':' + prefix.slice(0, -1))
    .toString()
    .split('\0');
  if (entries.pop() !== '' || entries.length !== files.size) return false;
  return entries.every((entry) => {
    const [mode, name, extra] = entry.split('\t');
    if (extra !== undefined) return false;
    const saved = files.get(name);
    return (
      /^100644 blob [a-f0-9]{40}$/.test(mode) &&
      !!saved &&
      git('cat-file', 'blob', revision + ':' + prefix + name).equals(saved)
    );
  });
}

function exactChange(s: Shift, sha: string, prefix: string, git: Git) {
  const changes = git(
    'diff',
    '--no-relative',
    '--no-ext-diff',
    '--no-renames',
    '--name-status',
    '-z',
    s.revision,
    sha,
    '--',
  )
    .toString()
    .split('\0');
  if (changes.length !== 5 || changes[4] !== '') return false;
  const expected = new Map([
    [prefix + s.source, 'M'],
    [prefix + 'regression.test.mjs', 'A'],
  ]);
  for (const i of [0, 2]) {
    if (expected.get(changes[i + 1]) !== changes[i]) return false;
    expected.delete(changes[i + 1]);
  }
  return expected.size === 0;
}

function trackedDirectory(prefix: string | undefined): prefix is string {
  if (prefix === '') return true;
  if (!prefix?.endsWith('/')) return false;
  return prefix
    .slice(0, -1)
    .split('/')
    .every((part) => part !== '' && part !== '.' && part !== '..' && !/[:\\\p{Cc}]/u.test(part));
}

function eligiblePrefix(s: Shift) {
  const prefix = s.contractPath ?? (s.sample ? 'sample/' : undefined);
  if (!trackedDirectory(prefix)) return false;
  if (!/^[0-9a-f]{40}$/.test(s.revision)) return false;
  if (
    !s.hash ||
    !s.patch ||
    s.invalid ||
    !s.regression?.red ||
    !s.regression.green ||
    !s.baseline?.some((r) => r.actual !== r.expected) ||
    !s.after?.length ||
    !s.after.every((r) => r.actual === r.expected) ||
    !intact(s)
  )
    return false;
  return prefix;
}

export function matchesCandidate(s: Shift, sha: string, git: Git): boolean {
  const prefix = eligiblePrefix(s);
  if (prefix === false || !/^[0-9a-f]{40}$/.test(sha) || sha === s.revision) return false;
  try {
    const parent = git('rev-list', '--parents', '-n', '1', sha).toString().trim();
    return parent === sha + ' ' + s.revision && matchesTree(s, sha, prefix, git);
  } catch {
    return false;
  }
}

function matchesTree(s: Shift, tree: string, prefix: string, git: Git) {
  if (!exactChange(s, tree, prefix, git)) return false;
  const dir = folder(s.id);
  const original = filesAt(join(dir, 'original'));
  const contract = ConfigSchema.parse(JSON.parse(original.get('cases.json')!.toString()));
  if (
    contract.source !== s.source ||
    !sameFiles(git, s.revision, prefix, original) ||
    !sameFiles(git, tree, prefix, filesAt(join(dir, 'candidate')))
  )
    return false;
  return [s.baseline, s.after].every(
    (rows) =>
      rows?.length === contract.cases.length &&
      contract.cases.every(
        (item, i) => item.input === rows[i]?.input && item.expected === rows[i]?.expected,
      ),
  );
}

function readGit(...args: string[]): Buffer {
  return execFileSync('/usr/bin/git', args, {
    cwd: process.env.RAISHA_TARGET || 'sample',
    timeout: 5000,
    env: gitEnv,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

// Use a private index and object store. No checkout, branch, user index or commit is changed.
function rootPatch(s: Shift, prefix: string, cwd: string) {
  const objects = readGit('rev-parse', '--path-format=absolute', '--git-path', 'objects')
    .toString()
    .trimEnd();
  if (!objects.startsWith('/') || /[:\r\n]/.test(objects)) throw Error('Unsupported object path');
  const env = { ...gitEnv, GIT_ALTERNATE_OBJECT_DIRECTORIES: objects };
  const run = (args: string[], input?: string | Buffer) =>
    execFileSync('/usr/bin/git', args, {
      cwd,
      env,
      input,
      timeout: 5000,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
  const git: Git = (...args) => run(args);
  git('init', '-q', '--template=');
  git('read-tree', s.revision);
  run(
    [
      'apply',
      '--cached',
      '--whitespace=nowarn',
      ...(prefix ? ['--directory=' + prefix.slice(0, -1)] : []),
      '-',
    ],
    s.patch,
  );
  const tree = git('write-tree').toString().trim();
  if (!matchesTree(s, tree, prefix, git)) throw Error('Unexpected patch content');
  const patch = git(
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--no-renames',
    '--binary',
    s.revision,
    tree,
    '--',
  );
  git('read-tree', s.revision);
  run(['apply', '--cached', '--whitespace=nowarn', '-'], patch);
  if (git('write-tree').toString().trim() !== tree) throw Error('Patch replay failed');
  return patch;
}

export function exportPatch(id: string) {
  load(id);
  const release = lock(id);
  try {
    const s = load(id);
    const prefix = eligiblePrefix(s);
    if (
      s.id !== id ||
      prefix === false ||
      !s.review ||
      !['held', 'review'].includes(s.state) ||
      s.owner === 'discard'
    )
      throw Error('Review required');
    const dir = mkdtempSync(join(tmpdir(), 'raisha-patch-'));
    try {
      const patch = rootPatch(s, prefix, dir);
      reproduce(s);
      if (!intact(s) || !isDeepStrictEqual(load(id), s)) throw Error('Evidence changed');
      return {
        patch,
        report: {
          base: s.revision,
          proposalSha256: s.hash,
          fileSha256: createHash('sha256').update(patch).digest('hex'),
          cloud: 'not checked',
        },
      };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  } finally {
    release();
  }
}

function reviewed(s: Shift, sha: string, git: Git) {
  if (!['review', 'held'].includes(s.state) || !s.review || !matchesCandidate(s, sha, git))
    throw new Error('Candidate verification failed');
  const { baseline, candidate } = reproduce(s);
  return {
    shift: s.id,
    base: s.revision,
    candidate: sha,
    patchSha256: s.hash,
    beforeFailures: baseline.filter((r) => r.actual !== r.expected).length,
    passed: candidate.length,
    regression: 'failed on original, passed on proposal',
    cloud: 'not checked',
  };
}

export function preflight(id: string, sha: string, git: Git = readGit) {
  load(id);
  const release = lock(id);
  try {
    return reviewed(load(id), sha, git);
  } finally {
    release();
  }
}
export async function verifyCandidate(
  id: string,
  sha: string,
  branch: string,
  gitFn = readGit,
  check = checkGate,
): Promise<Shift> {
  const release = lock(id);
  try {
    const s = load(id);

    if (!/^[a-zA-Z0-9_][a-zA-Z0-9_./-]{0,149}$/.test(branch))
      throw new Error('Candidate verification failed');
    reviewed(s, sha, gitFn);
    const gate = await check(process.env.SONAR_PROJECT_KEY, sha, branch);
    if (!isDeepStrictEqual(load(id), s)) throw new Error('Shift changed during analysis.');
    if (!matchesCandidate(s, sha, gitFn)) {
      s.invalid = true;
      s.state = 'held';
      delete s.candidateGate;
      s.decision = 'Evidence changed during cloud review. Start a new review.';
      record(s, 'integrity', s.decision);
      return s;
    }
    s.candidateGate = { ...gate, revision: sha, branch };

    if (gate.state === 'passed') {
      s.state = 'review';
      s.decision = 'Candidate passed quality gate';
    } else {
      s.state = 'held';
      s.decision = `Candidate held: ${gate.reason}`;
    }

    record(s, 'candidate-gate', gate.reason);
    return s;
  } finally {
    release();
  }
}
