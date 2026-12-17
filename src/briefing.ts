import type { Shift } from './store.ts';

export function ownerDecision(s: Shift) {
  if (s.owner === 'keep') return 'The owner kept the proposal for local review. Raisha did not merge it.';
  if (s.owner === 'discard') return 'The owner set the proposal aside. Raisha did not merge it.';
  return '';
}

// The spoken report is derived only from recorded measurements and gate results.
export function briefing(s: Shift): string {
  const before = s.baseline ?? [];
  const missed = before.filter((r) => r.actual !== r.expected);
  const readings = s.after ?? before;
  const passed = readings.filter((r) => r.actual === r.expected).length;
  const example = missed.find((r) => s.sample !== false && r.input === 1800) ?? missed[0];
  const actual = example && s.after?.find((r) => r.input === example.input)?.actual;
  const parts = [ownerDecision(s), s.decision];
  if (s.correction?.state === 'checked') {
    parts.push('The first proposal failed local checks. Tirion made one correction.');
  }
  if (example) {
    const unit = s.sample !== false ? ' seconds' : '';
    parts.push(
      `For ${example.input}${unit}, the original returned ${example.actual}. We expected ${example.expected}.`,
    );
    if (actual !== undefined) parts.push(`The proposal returned ${actual}.`);
  }
  if (readings.length) parts.push(`${passed} of ${readings.length} contract checks passed.`);
  if (s.regression?.red && s.regression.green)
    parts.push('The new test failed on the original and passed on the proposal.');
  if (s.sample !== false && s.source === 'estimate.mjs')
    parts.push('The legacy client was left alone because its unit is undocumented.');
  if (s.correction?.state === 'requested') parts.push('No further repair will run automatically.');
  else if (
    s.owner !== 'discard' &&
    s.patch &&
    (!s.regression?.red || !s.regression.green || !s.after?.length || passed !== readings.length)
  )
    parts.push('Local checks are incomplete or failing. Keep the patch on hold.');
  else if (s.owner !== 'discard' && s.patch)
    parts.push(
      s.candidateGate?.state === 'passed'
        ? 'The owner can review this commit.'
        : 'Keep the patch on hold until its SonarQube check passes.',
    );
  return parts
    .filter(Boolean)
    .map((t) => t!.replace(/([^.!?])$/, '$1.'))
    .join(' ');
}
