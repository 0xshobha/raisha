import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { load, folder, lock, type Shift } from './store.ts';
import { intact } from './integrity.ts';
import { digestOf } from './assignment.ts';
import { filesAt } from './repair.ts';
import { measure, regression } from './probe.ts';
import { voice } from './voice.ts';
import { standalone } from './portable.ts';

export interface Replay {
  shift: Shift;
  audio: string;
  exported: string;
}

export function reviewCopy(s: Shift): Shift {
  if (
    !s.sample ||
    s.source !== 'estimate.mjs' ||
    s.invalid ||
    (s.state !== 'held' && s.state !== 'review') ||
    !s.review ||
    !s.decision ||
    !s.hash ||
    !s.patch ||
    s.digest !== digestOf(filesAt('sample')) ||
    !intact(s)
  )
    throw new Error('A completed, intact sample proposal is required.');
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
  // Only the authored sample diff, numeric observations and decision facts leave the workspace.
  const gate = s.gate && { state: s.gate.state, reason: s.gate.reason };
  const g = s.candidateGate;
  return {
    id: s.id,
    state: s.state,
    sample: true,
    source: s.source,
    digest: s.digest,
    revision: s.revision,
    question: '',
    mode: 'repair',
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    baseline,
    after: candidate,
    patch: s.patch,
    hash: s.hash,
    gate,
    candidateGate: g && { state: g.state, reason: g.reason, revision: g.revision, branch: '' },
    decision: s.decision,
    regression: { red: true, green: true, before: '', after: '' },
    events: s.events.map(({ at, step, detail }) => ({
      at,
      step,
      detail:
        step === 'patch'
          ? s.hash!
          : step === 'decision'
            ? s.decision!
            : step.startsWith('workflow_') && detail.startsWith('workflow.step.')
              ? detail.startsWith('workflow.step.finished')
                ? 'Finished'
                : 'Started'
              : step.replaceAll('_', ' '),
    })),
  };
}

export async function replay(id: string) {
  const release = lockExisting(id);
  try {
    const s = load(id);
    const shift = reviewCopy(s);
    const audio = (await voice(s)).toString('base64');
    return standalone({ shift, audio, exported: new Date().toISOString() } satisfies Replay);
  } finally {
    release();
  }
}
function lockExisting(id: string) {
  load(id);
  return lock(id);
}
