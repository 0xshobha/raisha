import saved from '../runs/receipts/same-commit.json' with { type: 'json' };
type Review = { decision: string };
function matchesReview(
  start: { hash: string },
  row: Review & { candidateProof: typeof saved },
  review: Review,
) {
  const proof = row.candidateProof;
  return (
    proof.candidate === saved.candidate &&
    proof.patchSha256 === start.hash &&
    start.hash === saved.patchSha256 &&
    proof.gate.state === 'passed' &&
    proof.gate.checkedRevision === saved.candidate &&
    proof.gate.url === saved.source &&
    proof.decision === saved.decision &&
    row.decision === saved.decision &&
    review.decision === saved.decision
  );
}
import { estimateMinutes as before } from '../sample/estimate.mjs';
import { estimateMinutes as after } from '../runs/proposal/estimate.mjs';

export const previousLog = '8ac33d6dbd9cfda0.jsonl';
export const logName = '8b5fb3686288f6ed.jsonl';
const fingerprint = 'da62ae1f097b581b9b38673c8567091d8dd438ef5d9875aca862af5c8243892f';
const oldFingerprint = '3c08adc822c60b4b3cd05c6b4142e7e25ccfc461dc2821d69754d84df7b3b23e';

function misses(first: number, fn: (seconds: number) => number) {
  let count = 0;
  for (let i = first; i < first + 300; i++) if (fn(i) !== Math.ceil(i / 60)) count++;
  return count;
}

// Only replay the reviewed public record. The log supplies data, never executable code.
export async function replayNight(bytes: ArrayBuffer, name = logName) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  const current = name === logName;
  if ((!current && name !== previousLog) || hex !== (current ? fingerprint : oldFingerprint))
    throw Error('Log mismatch');
  const events = new TextDecoder()
    .decode(bytes)
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line));
  const reviews = events.filter((e) => e.event === 'review');
  const checks = events.filter((e) => e.event === 'verification');
  const retry = events.find((e) => e.detail?.startsWith('workflow.step.retrying'));
  const start = events[0];
  if (checks.length !== 29 || reviews.length !== checks.length || events.at(-1)?.event !== 'finished')
    throw Error('Incomplete log');
  const batches = checks.map((row, index) => {
    const from = index * 300;
    const original = misses(from, before);
    const proposed = misses(from, after);
    if (original !== row.baseline.misses || proposed !== row.candidate.misses)
      throw Error('Measurement mismatch');
    if (current && !matchesReview(start, row, reviews[index])) throw Error('Unverified decision');
    return { from, original, proposed, at: String(reviews[index].at), reason: String(row.baseGate.reason) };
  });
  return {
    batches,
    retry: retry ? Number(retry.pass) : undefined,
    original: batches.reduce((sum, b) => sum + b.original, 0),
    proposed: batches.reduce((sum, b) => sum + b.proposed, 0),
  };
}
