import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { digestOf } from './assignment.ts';
import { filesAt, patchDiff } from './repair.ts';
import { folder, type Shift } from './store.ts';

export { available } from './executable.ts';
export function intact(s: Shift) {
  const dir = folder(s.id);
  const original = join(dir, 'original');
  try {
    if (digestOf(filesAt(original)) !== s.digest) return false;
    if (!s.patch) return !s.hash;
    return (
      s.hash === createHash('sha256').update(s.patch).digest('hex') &&
      patchDiff(join(dir, 'candidate'), original, s.source, 'regression.test.mjs') === s.patch
    );
  } catch {
    return false;
  }
}
