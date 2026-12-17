import { createHash } from 'node:crypto';
import { accessSync, constants } from 'node:fs';
import { join, delimiter } from 'node:path';
import { digestOf } from './assignment.ts';
import { filesAt, patchDiff } from './repair.ts';
import { folder, type Shift } from './store.ts';

export function available(name: string) {
  return (process.env.PATH ?? '').split(delimiter).some((dir) => {
    if (!dir) return false;
    try {
      accessSync(join(dir, name), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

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
