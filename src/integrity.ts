import { isDeepStrictEqual } from 'node:util';
import { measure, regression } from './probe.ts';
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
    if (s.correction?.state === 'checked') {
      const first = patchDiff(join(dir, 'first-proposal'), original, s.source, 'regression.test.mjs');
      if (createHash('sha256').update(first).digest('hex') !== s.correction.firstHash) return false;
    }
    if (!s.patch) return !s.hash;
    return (
      s.hash === createHash('sha256').update(s.patch).digest('hex') &&
      patchDiff(join(dir, 'candidate'), original, s.source, 'regression.test.mjs') === s.patch
    );
  } catch {
    return false;
  }
}

export function reproduce(s: Shift) {
  const before = join(folder(s.id), 'original'),
    after = join(folder(s.id), 'candidate');
  const baseline = measure(before),
    candidate = measure(after),
    proof = regression(before, after);
  if (
    !isDeepStrictEqual(baseline, s.baseline) ||
    !isDeepStrictEqual(candidate, s.after) ||
    !proof.red ||
    !proof.green ||
    !s.regression?.green ||
    !s.regression.red
  )
    throw new Error('Measurements could not be reproduced.');
  return { baseline, candidate };
}
