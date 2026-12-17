import type { Audit } from './audit.ts';
import { day } from './time.ts';

export function auditFailure(a: Audit) {
  if (a.status !== 'interrupted' || !a.failedStep) return '';
  const step = a.failedStep === 'inspect' ? 'investigation' : 'review';
  const failure = 'Batch ' + (a.passes + 1) + ' stopped during ' + step + '.';
  if (!a.retryAfter) return failure;
  const when = new Date(a.retryAfter).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
  return (
    failure +
    ' The daily model quota was exhausted. The provider suggested retrying after ' +
    when +
    ' IST.'
  );
}

// Report one session. A restarted audit never inherits the previous one's totals.
export function overnight(records: Audit[], now: number): string {
  const latest = records
    .filter((a) => {
      const start = Date.parse(a.started),
        last = Date.parse(a.last);
      return start <= last && last <= now && now - last < day;
    })
    .sort((a, b) => Date.parse(b.started) - Date.parse(a.started))[0];
  if (!latest) return '';
  const { status, passes, tested, originalMisses, candidateMisses, retries } = latest;
  const action = {
    interrupted: 'Check the interruption before relying on these partial results.',
    stalled: 'Check the worker. The last update is overdue.',
    running: 'Wait for the final review.',
    complete: 'Check the proposal and its separate cloud gate before deciding.',
  };
  return [
    'Latest audit ' + status + '.',
    passes + ' of 29 batches reviewed.',
    tested
      ? 'Across ' +
        tested +
        ' inputs, the original missed ' +
        originalMisses +
        ' and the proposal missed ' +
        candidateMisses +
        '.'
      : '',
    retries ? retries + (retries === 1 ? ' model retry.' : ' model retries.') : '',
    candidateMisses ? 'Keep the proposal on hold.' : '',
    auditFailure(latest),
    action[status],
  ]
    .filter(Boolean)
    .join(' ');
}
