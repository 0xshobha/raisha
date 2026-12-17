import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { target } from './assignment.ts';
import { measure } from './probe.ts';

// Execute only the bytes that were checked against the owner's approved digest.
export function contractCheck(dir: string, digest: string | undefined) {
  const scope = target();
  if (scope.digest !== digest) throw Error('Changed contract');
  const root = mkdtempSync(join(dir, '.check-'));
  try {
    for (const [name, bytes] of scope.files)
      writeFileSync(join(root, name), bytes, { flag: 'wx', mode: 0o600 });
    const rows = measure(root);
    if (target().digest !== digest) throw Error('Changed contract');
    const failed = rows.filter((r) => r.actual !== r.expected).length;
    return { source: scope.config.source, summary: failed + ' of ' + rows.length + ' cases failed' };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
