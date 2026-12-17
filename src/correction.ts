import { createHash } from 'node:crypto';
import { cpSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { folder, record, type Shift } from './store.ts';
import { intact } from './integrity.ts';
import { measure, regression } from './probe.ts';
import { patchDiff, propose } from './repair.ts';

const testFile = 'regression.test.mjs';

export function unconfirmed(s: Shift) {
  return !!(s.intent && !s.patch) || s.correction?.state === 'requested';
}

export async function checkProposal(s: Shift, signal?: AbortSignal, request = propose) {
  if (unconfirmed(s) || !s.patch || !s.hash || !intact(s)) throw Error('Unconfirmed or changed proposal');
  const root = folder(s.id),
    original = join(root, 'original'),
    candidate = join(root, 'candidate');
  if (!s.regression || !s.after) {
    s.regression ??= regression(original, candidate);
    s.after ??= measure(candidate);
    record(s, 'after', 'Ran regression on both snapshots and measured the candidate');
  }
  if (!s.correctOnce || s.correction || s.mode !== 'repair' || !s.intent || s.state !== 'running') return;
  const misses = s.after.filter((r) => r.actual !== r.expected);
  const { red, green } = s.regression;
  if (!misses.length && red && green) return;
  signal?.throwIfAborted();
  const next = join(root, 'correction');
  // The durable intent precedes any provider call. A lost response cannot spend another attempt.
  s.correction = { state: 'requested', firstHash: s.hash, misses: misses.length, red, green };
  record(
    s,
    'correction-intent',
    'Requested one correction after ' +
      misses.length +
      ' mismatches. Regression failed on original: ' +
      red +
      '. Suite passed on proposal: ' +
      green +
      '.',
  );
  cpSync(candidate, next, { recursive: true, force: false, errorOnExist: true });
  const feedback = JSON.stringify({
    mismatches: misses.length,
    examples: misses.slice(0, 5),
    failedOnOriginal: red,
    passedOnProposal: green,
  });
  await request(next, feedback, s.source, testFile, signal, red ? 'preserve' : 'replace');
  signal?.throwIfAborted();
  if (!intact(s)) throw Error('First proposal changed');
  const patch = patchDiff(next, original, s.source, testFile);
  if (red && !readFileSync(join(next, testFile)).equals(readFileSync(join(candidate, testFile))))
    throw Error('A proven regression was changed');
  const hash = createHash('sha256').update(patch).digest('hex');
  const proof = regression(original, next);
  const after = measure(next);
  if (!intact(s) || patchDiff(next, original, s.source, testFile) !== patch)
    throw Error('Proposal changed');
  signal?.throwIfAborted();
  // Leave both copies on disk. An interruption between renames stays on hold.
  renameSync(candidate, join(root, 'first-proposal'));
  renameSync(next, candidate);
  s.patch = patch;
  s.hash = hash;
  s.regression = proof;
  s.after = after;
  s.correction.state = 'checked';
  record(s, 'patch', hash);
  record(s, 'correction-checked', 'Correction checked. No further attempts allowed.');
}
