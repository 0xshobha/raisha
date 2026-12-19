import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gitEnv } from './executable.ts';
import { sandbox } from './probe.ts';

// Caller supplies trusted, dependency-free TypeScript and a fixed probe. Never run repository scripts.
export function checkRevision(repo: string, revision: string, files: string[], probe: string, input: string) {
  if (
    !/^[a-f0-9]{40}$/.test(revision) ||
    !files.length ||
    files.length > 12 ||
    files.some((path) => !/^src\/(?:[\w-]+\/)*[\w-]+\.ts$/.test(path))
  )
    throw Error('Invalid scope');
  const root = mkdtempSync(join(tmpdir(), 'raisha-source-'));
  try {
    const hash = createHash('sha256');
    for (const path of files) {
      const bytes = execFileSync('/usr/bin/git', ['show', revision + ':' + path], {
        cwd: repo,
        env: { ...gitEnv, GIT_NO_LAZY_FETCH: '1' },
        timeout: 5000,
        maxBuffer: 128 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      hash.update(JSON.stringify([path, bytes.length])).update(bytes);
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), bytes, { flag: 'wx', mode: 0o600 });
    }
    writeFileSync(join(root, 'probe.mjs'), probe, { mode: 0o600 });
    writeFileSync(join(root, 'input.txt'), input, { mode: 0o600 });
    const result = sandbox(root, ['probe.mjs']);
    if (result.code !== 0) throw Error('Revision probe did not complete');
    return { revision, sourceSha256: hash.digest('hex'), result: JSON.parse(result.out) as unknown };
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
}
