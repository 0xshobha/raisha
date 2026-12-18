import { gitEnv } from './executable.ts';
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import type { Shift } from './store.ts';
import { folder, load, record, lock } from './store.ts';
import { checkGate } from './gate.ts';
import { intact } from './integrity.ts';
import { ConfigSchema } from './probe.ts';

export function matchesCandidate(s: Shift, sha: string, git: (...args: string[]) => Buffer): boolean {
  if (!/^[0-9a-f]{40}$/.test(sha) || !/^[0-9a-f]{40}$/.test(s.revision)) {
    return false;
  }

  if (
    !s.hash ||
    !s.patch ||
    s.invalid ||
    !intact(s) ||
    s.source !== 'estimate.mjs' ||
    s.sample !== true ||
    !s.regression?.red ||
    !s.regression.green ||
    !s.baseline ||
    !s.after ||
    s.after.length === 0 ||
    !s.after.every((r) => r.actual === r.expected)
  ) {
    return false;
  }

  try {
    const parentsOutput = git('rev-list', '--parents', '-n', '1', sha).toString().trim();
    if (parentsOutput !== `${sha} ${s.revision}`) {
      return false;
    }

    const diffOutput = git(
      'diff',
      '--no-ext-diff',
      '--no-renames',
      '--name-status',
      '-z',
      s.revision,
      sha,
      '--',
    ).toString();
    const expectedDiff = 'M\0sample/estimate.mjs\0A\0sample/regression.test.mjs\0';
    if (diffOutput !== expectedDiff) {
      return false;
    }

    const files = ['sample/estimate.mjs', 'sample/regression.test.mjs'];
    const candidateDir = join(folder(s.id), 'candidate');

    for (const name of files) {
      const lsTree = git('ls-tree', sha, name).toString().trim();
      if (!lsTree.startsWith('100644 ')) {
        return false;
      }

      const blobBuf = git('cat-file', 'blob', `${sha}:${name}`);
      const actualBuf = readFileSync(join(candidateDir, basename(name)));
      if (!blobBuf.equals(actualBuf)) {
        return false;
      }
    }

    const contract = ConfigSchema.parse(
      JSON.parse(readFileSync(join(folder(s.id), 'original', 'cases.json'), 'utf8')),
    );
    const readings = [s.baseline, s.after];
    return readings.every(
      (rows) =>
        rows.length === contract.cases.length &&
        contract.cases.every(
          (item, i) => item.input === rows[i]?.input && item.expected === rows[i]?.expected,
        ),
    );
  } catch {
    return false;
  }
}

function readGit(...args: string[]): Buffer {
  return execFileSync('/usr/bin/git', args, {
    timeout: 5000,
    env: gitEnv,
  });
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

    if (
      !['review', 'held'].includes(s.state) ||
      !s.review ||
      !/^[a-zA-Z0-9_][a-zA-Z0-9_./-]{0,149}$/.test(branch) ||
      !matchesCandidate(s, sha, gitFn)
    ) {
      throw new Error('Candidate verification failed');
    }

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
