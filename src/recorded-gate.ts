import { z } from 'zod';
import { exactChange, sameFiles } from './candidate.ts';
import { filesAt } from './repair.ts';
import { measure } from './probe.ts';
import { gateTarget } from './review-gate.ts';

const eligible = 'HUMAN REVIEW · exact commit only';
const targetSchema = z.object({ sha: z.string(), source: z.string() });
const proofSchema = z.object({
  shift: z.string(),
  base: z.string(),
  candidate: z.string(),
  patchSha256: z.string(),
  source: z.string(),
  beforeFailures: z.number(),
  passed: z.number(),
  regression: z.literal('failed on original, passed on proposal'),
  decision: z.string(),
  gate: z.object({
    state: z.enum(['passed', 'failed', 'pending']),
    checkedRevision: z.string().optional(),
    checkedAt: z.string().datetime().optional(),
    completedAt: z.string().datetime().optional(),
    url: z.string().optional(),
    analysisId: z.string().optional(),
  }),
});
type Batch = {
  at: string;
  isolatedCandidateGate?: string;
  candidateProof?: unknown;
  decision?: string;
  candidate: { misses: number };
};
type Vote = { review: string; decision?: string };
type RecordSet = {
  first: { id: string; hash: string; baseRevision: string; target?: unknown };
  checks: Batch[];
  baselines: { at: string }[];
  reviews: Vote[];
};
function validatePass(
  gate: z.infer<typeof proofSchema>['gate'],
  sha: string,
  source: string,
  start: string,
  end: string,
) {
  const checked = Date.parse(gate.checkedAt ?? '');
  if (!(checked >= Date.parse(start) && checked <= Date.parse(end)) || gate.checkedRevision !== sha)
    throw Error('Candidate check outside batch or wrong revision');
  if (source.startsWith('https://')) {
    if (gate.url !== source || !(Date.parse(gate.completedAt ?? '') <= checked))
      throw Error('Candidate check source or time mismatch');
  } else {
    const url = new URL(gate.url ?? '');
    if (
      !gate.analysisId?.trim() ||
      url.origin !== 'https://sonarcloud.io' ||
      url.pathname !== '/dashboard' ||
      !url.searchParams.get('id')?.trim() ||
      url.searchParams.getAll('branch').length !== 1 ||
      url.searchParams.get('branch') !== source
    )
      throw Error('Missing matching branch analysis');
  }
}

// Reconcile the recorded decision with the Git objects and local tests. Never request a URL from a log.
export function recordedGate(
  { first, checks, baselines, reviews }: RecordSet,
  git: (...args: string[]) => Buffer,
  original: string,
  candidate: string,
) {
  if (first.target === undefined) {
    if (
      checks.some(
        (x) =>
          x.candidateProof !== undefined ||
          (x.isolatedCandidateGate !== undefined && x.isolatedCandidateGate !== 'pending') ||
          (x.decision !== undefined && x.decision !== 'HOLD'),
      ) ||
      reviews.some((x) => x.decision !== undefined)
    )
      throw Error('Missing gate target');
    return;
  }
  const requested = targetSchema.parse(first.target);
  const { sha, source } = gateTarget(requested.sha, requested.source);
  const base = first.baseRevision;
  if (
    git('rev-list', '--parents', '-n', '1', sha).toString().trim() !== sha + ' ' + base ||
    !exactChange({ revision: base, source: 'estimate.mjs' }, sha, 'sample/', git) ||
    !sameFiles(git, sha, 'sample/', filesAt(candidate))
  )
    throw Error('Candidate commit mismatch');
  const beforeFailures = measure(original).filter((x) => x.actual !== x.expected).length;
  const after = measure(candidate);
  if (!beforeFailures || !after.length || after.some((x) => x.actual !== x.expected))
    throw Error('Candidate contract mismatch');
  const identity = {
    shift: first.id,
    patchSha256: first.hash,
    base,
    candidate: sha,
    source,
    beforeFailures,
    passed: after.length,
  };
  const batches = reviews.map((vote, index) => {
    const check = checks[index];
    const p = proofSchema.parse(check.candidateProof);
    const gate = p.gate;
    if (
      gate.state !== check.isolatedCandidateGate ||
      Object.entries(identity).some(([key, value]) => p[key as keyof typeof identity] !== value)
    )
      throw Error('Candidate evidence mismatch');
    const passed = gate.state === 'passed';
    if (passed) validatePass(gate, sha, source, baselines[index].at, check.at);
    const proposed = passed && !check.candidate.misses ? eligible : 'HOLD';
    const decision = vote.review === 'REVIEW' ? proposed : 'HOLD';
    if (
      !['REVIEW', 'HOLD'].includes(vote.review) ||
      p.decision !== (passed ? eligible : 'HOLD') ||
      check.decision !== proposed ||
      vote.decision !== decision
    )
      throw Error('Candidate decision mismatch');
    return { state: gate.state, checkedAt: gate.checkedAt, decision };
  });
  const held = batches.filter((b) => b.decision === 'HOLD').length;
  return {
    candidate: sha,
    source,
    matched: batches.filter((b) => b.state === 'passed').length,
    held,
    humanReview: batches.length - held,
    batches,
  };
}
