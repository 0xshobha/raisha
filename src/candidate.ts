import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import type { Shift } from './store.ts';
import { folder, load, record, lock } from './store.ts';
import { checkGate } from './gate.ts';
import { patchDiff } from './repair.ts';

export function matchesCandidate(s: Shift, sha: string, git: (...args: string[]) => Buffer): boolean {
  if (!/^[0-9a-f]{40}$/.test(sha) || !/^[0-9a-f]{40}$/.test(s.revision)) {
    return false;
  }

  if (
    s.hash !==
      createHash('sha256')
        .update(s.patch ?? '')
        .digest('hex') ||
    s.source !== 'estimate.mjs' ||
    s.sample !== true ||
    !s.regression?.red ||
    !s.regression.green ||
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

    const originalDir = join(folder(s.id), 'original');
    if (patchDiff(candidateDir, originalDir, s.source, 'regression.test.mjs') !== s.patch) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export async function verifyCandidate(id: string, sha: string, branch: string): Promise<Shift> {
  const release = lock(id);
  try {
    const s = load(id);
    const gitFn = (...args: string[]): Buffer => {
      return execFileSync('git', args, {
        timeout: 5000,
        env: { ...process.env, GIT_NO_REPLACE_OBJECTS: '1' },
      });
    };

    if (
      !['review', 'held'].includes(s.state) ||
      !s.review ||
      !/^[a-zA-Z0-9_][a-zA-Z0-9_./-]{0,149}$/.test(branch) ||
      !matchesCandidate(s, sha, gitFn)
    ) {
      throw new Error('Candidate verification failed');
    }

    const gate = await checkGate(process.env.SONAR_PROJECT_KEY, sha, branch);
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
