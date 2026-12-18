import { intact, available } from './integrity.ts';
import { applyRestriction, pauseRequested } from './permission.ts';
import { randomUUID, createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { type Shift, folder, load, record, lock, atomic } from './store.ts';
import { target } from './assignment.ts';
import { startupAction, unconfirmed } from './recovery.ts';
import { checkProposal } from './correction.ts';
import { measure } from './probe.ts';
import { checkGate } from './gate.ts';
import { propose, patchDiff } from './repair.ts';
import { runCrew } from './workflow.ts';

export async function work(id: string, signal?: AbortSignal, startup = false): Promise<Shift> {
  signal?.throwIfAborted();
  const unlock = lock(id);
  try {
    const s = load(id);
    if (s.state !== 'queued' && s.state !== 'running') {
      return s;
    }
    if (s.id !== id) throw Error('Shift identity mismatch');
    if (startup) {
      const action = startupAction(s);
      if (!action) return s;
      if (action === 'check') {
        if (!intact(s) || target().digest !== s.digest) return holdDrift(s);
        record(s, 'restart', 'Resuming local checks once after a server restart. No provider calls.');
      }
    }
    return await perform(s, signal, startup);
  } finally {
    unlock();
  }
}

export function resetFailure(id: string) {
  const unlock = lock(id);
  try {
    const s = load(id);
    if (!['failed', 'paused'].includes(s.state) || unconfirmed(s)) throw new Error('Cannot resume');
    s.state = 'running';
    delete s.failure;
    delete s.decision;
    record(s, 'retry', 'Retry from the last saved checkpoint');
  } finally {
    unlock();
  }
}

async function perform(s: Shift, signal?: AbortSignal, offline = false): Promise<Shift> {
  const { id } = s;
  let stage = 'reading the snapshot';
  let pauseSaved = false;
  try {
    if (unconfirmed(s)) return holdUnconfirmed(s);
    const resumed = s.state === 'running';
    s.state = 'running';
    s.attempt = randomUUID();
    record(s, resumed ? 'resume' : 'start', s.attempt);

    const dir = folder(id);
    const originalDir = path.join(dir, 'original');
    const candidateDir = path.join(dir, 'candidate');
    const checkpointPath = path.join(dir, 'checkpoint.json');

    if (!intact(s)) return holdDrift(s);

    if (!s.baseline) {
      s.baseline = measure(originalDir);
      record(s, 'baseline', 'Measured baseline readings');
    }

    if (!s.gate) {
      const projectKey = process.env.SONAR_PROJECT_KEY;
      s.gate = offline
        ? {
            state: 'pending',
            reason: 'Server restarted before the gate was saved. Run a new check to refresh it.',
          }
        : await checkGate(projectKey, s.revision);
      record(s, 'gate', offline ? s.gate.reason : `Checked base revision gate: ${s.gate.state}`);
    }

    signal?.throwIfAborted();
    applyRestriction(s);
    if (s.mode === 'local' || (s.review && s.events.some((e) => e.step === 'review'))) return decide(s);

    if (
      !s.patch &&
      s.mode === 'repair' &&
      s.baseline.some((r) => r.actual !== r.expected) &&
      !available('tirion')
    ) {
      s.state = 'failed';
      s.failure = 'Install Tirion and make it available on PATH before retrying this shift.';
      s.decision = 'Tirion is unavailable';
      record(s, 'failed', s.failure);
      return s;
    }
    const contractPath = path.join(originalDir, 'contract.md');
    const contractContent = fs.existsSync(contractPath) ? fs.readFileSync(contractPath, 'utf8') : '';
    const evidenceObj = {
      contract: contractContent,
      measurements: s.baseline,
    };
    const evidenceStr = JSON.stringify(evidenceObj);

    stage = 'restoring the checkpoint';
    const checkpoint = fs.existsSync(checkpointPath)
      ? JSON.parse(fs.readFileSync(checkpointPath, 'utf8'))
      : undefined;
    if (pauseRequested(s)) return paused(s);

    stage = 'running the Omega crew';
    const assessment = await runCrew({
      replaySafeVerification: true,
      signal,
      id: s.id,
      dir,
      question: s.question,
      evidence: evidenceStr,
      execute: async (ass: string) => {
        signal?.throwIfAborted();

        if (s.assessment === undefined) {
          s.assessment = ass;
          record(s, 'assessment', 'Recorded assessment');
        } else if (s.assessment !== ass) throw new Error('Investigation changed on resume');

        applyRestriction(s);
        const hasMismatch = s.baseline!.some((b) => b.actual !== b.expected);
        if (s.mode === 'repair' && hasMismatch) {
          if (!s.patch) {
            if (s.intent) throw new Error('Unconfirmed repair');
            fs.cpSync(originalDir, candidateDir, { recursive: true, force: false, errorOnExist: true });
            s.intent = true;
            stage = 'creating the isolated proposal with Tirion';
            record(s, 'intent', 'Requested one isolated Tirion proposal');
            await propose(candidateDir, ass, s.source, 'regression.test.mjs', signal);
            signal?.throwIfAborted();
            s.patch = patchDiff(candidateDir, originalDir, s.source, 'regression.test.mjs');
            s.hash = createHash('sha256').update(s.patch).digest('hex');
            record(s, 'patch', s.hash);
          }
          stage = 'checking the candidate';
          await checkProposal(s, signal);
        }
        stage = 'writing the Omega review';
        return JSON.stringify({
          facts: {
            baseline: s.baseline,
            correction: s.correction && { firstMisses: s.correction.misses, attempts: 2 },
            after: s.after,
            regression: s.regression && { red: s.regression.red, green: s.regression.green },
            baseGate: s.gate,
            candidateGate: s.patch ? 'pending on an isolated local patch' : 'no change proposed',
          },
        });
      },
      save: (cp) => {
        // Keep the last safe boundary if the provider fails mid-step.
        if (cp.phase !== 'failed') atomic(checkpointPath, cp);
        if (cp.phase === 'after_superstep' && cp.nextNodeIds.includes('verify') && pauseRequested(s)) {
          pauseSaved = true;
          throw new Error('Paused at saved investigator checkpoint');
        }
      },
      progress: (step, detail) => {
        signal?.throwIfAborted();
        record(s, `workflow_${step}`, detail);
      },
      checkpoint,
    });

    signal?.throwIfAborted();
    applyRestriction(s);
    s.review = assessment;
    record(s, 'review', 'Completed crew review');
    return decide(s);
  } catch {
    if (signal?.aborted) {
      s.state = 'cancelled';
      s.decision = 'Stopped by the owner. The original is unchanged.';
    } else if (pauseSaved) {
      return paused(s);
    } else if (unconfirmed(s)) {
      return holdUnconfirmed(s);
    } else {
      s.state = 'failed';
      s.failure =
        'Stopped while ' + stage + '. Check local access, model availability and the saved event history.';
      s.decision = 'Review the interruption';
    }
    record(s, s.state, s.failure ?? s.decision);
    return s;
  }
}

function paused(s: Shift) {
  s.state = 'paused';
  s.decision = 'Paused before verification. Resume explicitly to continue.';
  record(s, 'paused', s.decision);
  return s;
}

function holdUnconfirmed(s: Shift) {
  s.state = 'held';
  delete s.failure;
  s.decision =
    s.correction?.state === 'requested'
      ? 'Correction unconfirmed. Inspect the isolated copies. No automatic retry.'
      : 'Tirion did not leave a confirmed patch. Inspect the isolated copy before starting again.';
  record(s, 'held', s.decision);
  return s;
}

export function closeInterrupted(id: string) {
  const release = lock(id);
  try {
    const s = load(id);
    if (s.id !== id || !unconfirmed(s) || !['running', 'queued', 'failed'].includes(s.state))
      throw Error('No interrupted edit');
    return holdUnconfirmed(s);
  } finally {
    release();
  }
}

function holdDrift(s: Shift): Shift {
  s.state = 'held';
  s.decision = 'Saved evidence changed. Start a new review.';
  s.invalid = true;
  record(s, 'integrity', s.decision);
  return s;
}
function decide(s: Shift): Shift {
  if (!intact(s)) return holdDrift(s);
  const misses = (s.after ?? s.baseline ?? []).filter((r) => r.actual !== r.expected).length;
  s.state = 'held';
  if (misses) s.decision = misses + ' contract checks still fail';
  else if (s.patch && (!s.regression?.red || !s.regression?.green))
    s.decision = 'The regression test did not prove the fix';
  else if (s.patch) s.decision = 'Local checks passed. The patch needs a cloud review.';
  else if (s.gate?.state !== 'passed')
    s.decision = 'Contract checks passed. The base gate is ' + s.gate?.state + '.';
  else {
    s.state = 'review';
    s.decision = 'Contract checks and the base gate passed';
  }
  record(s, 'decision', s.decision);
  return s;
}
