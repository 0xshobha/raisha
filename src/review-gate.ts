import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { atomic, folder, load, type Shift } from './store.ts';
import { preflight, matchesCandidate } from './candidate.ts';
import { checkGate } from './gate.ts';
import { runCrew } from './workflow.ts';

export type GateTarget = { sha: string; source: string };
type Gate = Awaited<ReturnType<typeof checkGate>> & { completedAt?: string; checkedRevision?: string };
const runUrl = /^https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/runs\/([1-9]\d{0,15})$/;
const runSchema = z.object({
  id: z.number().int().safe(),
  app: z.object({ id: z.literal(12526), slug: z.literal('sonarqubecloud') }),
  name: z.literal('SonarCloud Code Analysis'),
  head_sha: z.string().regex(/^[a-f0-9]{40}$/),
  status: z.literal('completed'),
  conclusion: z.string(),
  completed_at: z.string().datetime(),
  details_url: z.string().url(),
  output: z.object({ title: z.string() }),
});

export function gateTarget(sha: string, source: string) {
  if (
    !/^[a-f0-9]{40}$/.test(sha) ||
    (!runUrl.test(source) && !/^[a-zA-Z0-9_][a-zA-Z0-9_./-]{0,149}$/.test(source))
  )
    throw Error('Provide the full commit and a Sonar branch or GitHub run URL.');
  return { sha, source };
}

function matchesProject(details: string, key: string) {
  const url = new URL(details);
  return (
    url.origin === 'https://sonarcloud.io' &&
    url.pathname === '/dashboard' &&
    url.searchParams.getAll('id').length === 1 &&
    url.searchParams.get('id') === key
  );
}

// A run URL is evidence about one immutable commit. It cannot clear a moving branch.
export async function candidateStatus(
  target: GateTarget,
  project: string | undefined,
  fetcher = fetch,
): Promise<Gate> {
  const { sha, source } = gateTarget(target.sha, target.source);
  const match = runUrl.exec(source);
  if (!match) return checkGate(project, sha, source, fetcher);
  const pending = (reason: string): Gate => ({ state: 'pending', reason });
  if (!project?.trim()) return pending('No SonarQube project connected');
  const [, repo, id] = match;
  try {
    const response = await fetcher('https://api.github.com/repos/' + repo + '/check-runs/' + id, {
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
      cache: 'no-store',
    });
    if (!response.ok) return pending('Check unavailable · HTTP ' + response.status);
    const run = runSchema.safeParse(await response.json()).data;
    if (!run || String(run.id) !== id || !matchesProject(run.details_url, project))
      return pending('Missing or unverified SonarQube check');
    const proof = {
      url: source,
      checkedAt: new Date().toISOString(),
      completedAt: run.completed_at,
      checkedRevision: run.head_sha,
    };
    if (run.head_sha !== sha) return { ...proof, ...pending('SonarQube checked a different commit') };
    if (run.conclusion === 'success' && run.output.title === 'Quality Gate passed')
      return { ...proof, state: 'passed', reason: 'SonarQube passed this commit only' };
    if (run.conclusion === 'failure') return { ...proof, state: 'failed', reason: 'SonarQube check failed' };
    return pending('No conclusive quality gate result');
  } catch {
    return pending('Could not read the SonarQube check');
  }
}

export function assertCandidateUnchanged(s: Shift, target: GateTarget) {
  if (!isDeepStrictEqual(s, load(s.id)) || !matchesCandidate(s, target.sha))
    throw Error('Candidate changed during review');
}

function verifySaved(s: Shift, target: GateTarget) {
  if (s.owner === 'discard' || !isDeepStrictEqual(s, load(s.id))) throw Error('Shift changed or discarded');
  const { shift, base, candidate, patchSha256, beforeFailures, passed, regression } = preflight(
    s.id,
    target.sha,
  );
  if (shift !== s.id || patchSha256 !== s.hash || base !== s.revision) throw Error('Review identity changed');
  return { shift, base, candidate, patchSha256, beforeFailures, passed, regression };
}

export async function inspectGate(s: Shift, target: GateTarget) {
  const proof = verifySaved(s, target);
  const gate = await candidateStatus(target, process.env.SONAR_PROJECT_KEY);
  assertCandidateUnchanged(s, target);
  return {
    ...proof,
    source: target.source,
    gate,
    decision: gate.state === 'passed' ? 'HUMAN REVIEW · exact commit only' : 'HOLD',
  };
}

export async function reviewGate(id: string, target: GateTarget) {
  const s = load(id);
  if (s.id !== id) throw Error('Shift identity mismatch');
  const evidence = verifySaved(s, target);
  const session = 'gate-' + randomBytes(8).toString('hex');
  const dir = join(folder(id), session);
  mkdirSync(dir, { mode: 0o700 });
  const events: { step: string; detail: string }[] = [];
  let receipt: Awaited<ReturnType<typeof inspectGate>> | undefined;
  const vote = await runCrew({
    id: session,
    dir,
    audit: true,
    gateReview: true,
    question:
      'Review this exact proposed commit. State the evidence for holding it or requesting human review. A historical check covers only that commit. Never infer a branch status.',
    evidence: JSON.stringify(evidence),
    execute: async () => {
      receipt = await inspectGate(s, target);
      atomic(join(dir, 'verification.json'), receipt);
      return JSON.stringify(receipt);
    },
    save: (cp) => atomic(join(dir, 'checkpoint.json'), cp),
    progress: (step, detail) => events.push({ step, detail }),
  });
  if (!receipt) throw Error('Missing gate verification');
  assertCandidateUnchanged(s, target);
  const result = { session, ...receipt, events, ...morningDecision(receipt, vote) };
  atomic(join(dir, 'report.json'), result);
  return result;
}

export function morningDecision(proof: Awaited<ReturnType<typeof inspectGate>>, vote: string) {
  const reviewer = vote === 'REVIEW' || vote === 'HOLD' ? vote : 'UNCONFIRMED';
  const decision = reviewer === 'REVIEW' && proof.gate.state === 'passed' ? proof.decision : 'HOLD';
  const reason =
    proof.gate.state === 'passed' && decision === 'HOLD'
      ? 'The reviewer did not confirm this result.'
      : proof.gate.reason + '.';
  const report = [
    decision + ' · ' + proof.candidate.slice(0, 7) + '.',
    reason,
    'The original missed ' +
      proof.beforeFailures +
      ' of ' +
      proof.passed +
      ' cases. The patch passed all ' +
      proof.passed +
      '.',
    'The regression failed before and passed after.',
    decision === 'HOLD'
      ? 'Check the exact commit before proceeding.'
      : 'Inspect this diff before deciding. No merge was requested.',
  ].join(' ');
  return { reviewer, decision, report };
}
