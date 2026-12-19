import { estimateMinutes as before } from '../sample/estimate.mjs';
import { estimateMinutes as after } from '../runs/proposal/estimate.mjs';

export const logName = '8ac33d6dbd9cfda0.jsonl';
const fingerprint = '3c08adc822c60b4b3cd05c6b4142e7e25ccfc461dc2821d69754d84df7b3b23e';

function misses(first: number, fn: (seconds: number) => number) {
  let count = 0;
  for (let i = first; i < first + 300; i++) if (fn(i) !== Math.ceil(i / 60)) count++;
  return count;
}

// Only replay the reviewed public record. The log supplies data, never executable code.
export async function replayNight(bytes: ArrayBuffer) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  if (hex !== fingerprint) throw Error('Log mismatch');
  const events = new TextDecoder()
    .decode(bytes)
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line));
  const reviews = events.filter((e) => e.event === 'review');
  const checks = events.filter((e) => e.event === 'verification');
  const retry = events.find((e) => e.detail?.startsWith('workflow.step.retrying'));
  const batches = checks.map((row, index) => {
    const from = index * 300;
    const original = misses(from, before);
    const proposed = misses(from, after);
    if (original !== row.baseline.misses || proposed !== row.candidate.misses)
      throw Error('Measurement mismatch');
    return { from, original, proposed, at: String(reviews[index].at), reason: String(row.baseGate.reason) };
  });
  return {
    batches,
    retry: Number(retry.pass),
    original: batches.reduce((sum, b) => sum + b.original, 0),
    proposed: batches.reduce((sum, b) => sum + b.proposed, 0),
  };
}
