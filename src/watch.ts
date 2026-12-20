import { appendFileSync, cpSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { load, folder, atomic, type Shift } from './store.ts';
import { measure } from './probe.ts';
import { runCrew } from './workflow.ts';
import { patchDiff } from './repair.ts';
import { auditDirectory } from './audit.ts';
import { assertCandidateUnchanged, inspectGate, type GateTarget } from './review-gate.ts';
import { preflight } from './candidate.ts';
import { checkGate } from './gate.ts';

const interval = 15 * 60_000;
export function range(pass: number) {
  return Array.from({ length: 300 }, (_, i) => {
    const input = pass * 300 + i;
    return { input, expected: Math.ceil(input / 60) };
  });
}

function verifyPatch(s: Shift) {
  const root = folder(s.id);
  const diff = patchDiff(join(root, 'candidate'), join(root, 'original'), s.source, 'regression.test.mjs');
  if (createHash('sha256').update(diff).digest('hex') !== s.hash) throw new Error('The proposal changed.');
}

function scan(s: Shift, dir: string, copy: 'original' | 'candidate', pass: number) {
  const scratch = join(dir, copy);
  try {
    cpSync(join(folder(s.id), copy), scratch, { recursive: true, force: false, errorOnExist: true });
    atomic(join(scratch, 'cases.json'), { source: s.source, fn: 'estimateMinutes', cases: range(pass) });
    const misses = measure(scratch).filter((r) => r.expected !== r.actual);
    return { misses: misses.length, example: misses[0] };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

type Log = (event: string, data?: object) => void;
async function audit(s: Shift, session: string, pass: number, log: Log, target?: GateTarget) {
  verifyPatch(s);
  const id = session + '-' + pass;
  const dir = join(folder(s.id), id);
  mkdirSync(dir, { mode: 0o700 });
  const baseline = scan(s, dir, 'original', pass);
  const measurements = { fromSeconds: pass * 300, toSeconds: pass * 300 + 299, baseline };
  log('baseline', measurements);
  let checked = false;
  let verdict = 'HOLD';
  const review = await runCrew({
    audit: true,
    gateReview: !!target,
    id,
    dir,
    question:
      'Audit the next delivery estimate range. Only the documented client should round seconds up to minutes. Legacy units are unknown.',
    evidence: JSON.stringify(measurements),
    execute: async (assessment) => {
      log('investigation', { assessment });
      const candidate = scan(s, dir, 'candidate', pass);
      const baseGate = await checkGate(process.env.SONAR_PROJECT_KEY, s.revision);
      const proof = target ? await inspectGate(s, target) : undefined;
      verifyPatch(s);
      const facts = {
        ...measurements,
        candidate,
        baseGate,
        isolatedCandidateGate: proof?.gate.state ?? 'pending',
        candidateProof: proof,
        decision: candidate.misses || !proof ? 'HOLD' : proof.decision,
      };
      verdict = facts.decision;
      log('verification', facts);
      checked = true;
      return JSON.stringify(facts);
    },
    save: (cp) => atomic(join(dir, 'checkpoint.json'), cp),
    progress: (step, detail) => log('omega', { step, detail }),
  });
  if (!checked) throw new Error('Missing verification');
  if (target) {
    assertCandidateUnchanged(s, target);
    const vote = review === 'REVIEW' ? 'REVIEW' : 'HOLD';
    log('review', { review: vote, decision: vote === 'REVIEW' ? verdict : 'HOLD' });
  } else log('review', { review });
}

export async function watch(id: string, target?: GateTarget) {
  const s = load(id);
  if (
    s.id !== id ||
    s.owner === 'discard' ||
    !s.sample ||
    !s.hash ||
    !s.review ||
    s.source !== 'estimate.mjs' ||
    !s.regression?.red ||
    !s.regression.green
  )
    throw new Error('Use a completed sample repair with a verified regression.');
  if (target) preflight(id, target.sha);
  const session = randomBytes(8).toString('hex');
  const runs = auditDirectory();
  mkdirSync(runs, { recursive: true, mode: 0o700 });
  const file = join(runs, session + '.jsonl');
  const start = Date.now(),
    clock = performance.now();
  const elapsed = () => Math.min(Date.now() - start, performance.now() - clock);
  let pass = 0,
    previous = start;
  const log: Log = (event, data = {}) => {
    const row = {
      at: new Date().toISOString(),
      elapsedMs: Math.floor(elapsed()),
      session,
      id,
      pass,
      event,
      ...data,
    };
    appendFileSync(file, JSON.stringify(row) + '\n', { flush: true, mode: 0o600 });
    console.log(row.at, session, pass, event);
  };
  log('start', {
    streamRetries: 2,
    target,
    baseRevision: s.revision,
    hash: s.hash,
    digest: s.digest,
    intervalMs: interval,
  });
  try {
    for (; pass <= 28; pass++) {
      while (elapsed() < pass * interval) await sleep(Math.max(1, pass * interval - elapsed()));
      if (Date.now() - previous > 20 * 60_000 || elapsed() - pass * interval > 5 * 60_000)
        throw new Error('Schedule interrupted');
      previous = Date.now();
      await audit(s, session, pass, log, target);
    }
    log('finished', { passes: pass, inputs: pass * 300 });
  } catch {
    log('interrupted');
    throw new Error('Audit incomplete. Start a new session.');
  }
}
