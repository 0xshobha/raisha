import { ownerDecision } from './briefing.ts';
import type { Shift } from './store.ts';

export function answer(
  s: Shift,
  q: string,
): { message: string; tab: 'checks' | 'changes' | 'activity' | 'overview' } {
  const query = q.toLowerCase();

  if (s.invalid)
    return { message: 'Evidence changed after the checks. Start a new review.', tab: 'activity' };
  if (/owner|merge|discard|set aside|kept|approved/.test(query))
    return {
      message: ownerDecision(s) || 'No owner decision is recorded. Raisha did not merge anything.',
      tab: 'overview',
    };
  if (/legacy|scope|permit|allowed/.test(query))
    return {
      message:
        s.sample !== false
          ? 'Only estimate.mjs has a documented unit. The legacy client stays unchanged.'
          : `This ${s.mode} shift is limited to ${s.source}.`,
      tab: 'overview',
    };
  if (/replay|crash|restart|resume|recover|repeat|correction/.test(query)) {
    const resumes = s.events.filter((e) => e.step === 'resume').length,
      patches = s.events.filter((e) => e.step === 'patch').length;
    const corrections = s.events.filter((e) => e.step === 'correction-intent').length;
    const intents = s.events.filter((e) => e.step === 'intent').length;
    return {
      message: `The worker resumed ${resumes} ${resumes === 1 ? 'time' : 'times'}. It recorded ${intents} repair ${intents === 1 ? 'intent' : 'intents'} and ${corrections} correction ${corrections === 1 ? 'intent' : 'intents'}. It saved ${patches} ${patches === 1 ? 'patch' : 'patches'}.`,
      tab: 'activity',
    };
  }
  const number = query.replace(/(\d),(?=\d{3})/g, '$1').match(/-?\d+(?:\.\d+)?/);
  if (number) {
    const n = Number(number[0]),
      b = s.baseline?.find((r) => r.input === n),
      a = s.after?.find((r) => r.input === n);
    return {
      message: b
        ? `For ${n}, the original returned ${b.actual}. The expected result was ${b.expected}. ${a ? 'The patch returned ' + a.actual + '.' : 'No patch was measured.'}`
        : 'That input was not measured in this shift.',
      tab: 'checks',
    };
  }
  if (/hold|held|why|gate|blocked|sonar|approve/.test(query))
    return {
      message:
        [
          s.decision,
          s.patch
            ? (s.candidateGate?.reason ?? 'No cloud result is linked to the exact proposal.')
            : s.gate?.reason,
        ]
          .filter(Boolean)
          .join(' · ') || 'No decision yet.',
      tab: 'overview',
    };
  if (/changed|files|patch|hash|fix/.test(query))
    return {
      message: s.hash
        ? `Tirion changed ${s.source} and added regression.test.mjs. The patch fingerprint begins ${s.hash.slice(0, 12)}.`
        : 'There is no saved patch.',
      tab: s.patch ? 'changes' : 'overview',
    };
  if (/failed|cases|test|proof|regression/.test(query)) {
    const rows = s.after ?? s.baseline;
    return {
      message: rows
        ? `${rows.filter((r) => r.actual === r.expected).length} of ${rows.length} checks passed. ${s.regression?.red && s.regression?.green ? 'The new test failed before the change and passed after it.' : 'No confirmed regression proof.'}`
        : 'No measurements yet.',
      tab: 'checks',
    };
  }
  return {
    message:
      'I can check the gate, file changes, restarts or a measured input. Try “What happened at 1800?”',
    tab: 'overview',
  };
}

export function report(s: Shift): string {
  const baseTable = s.baseline?.map((b) => `| ${b.input} | ${b.expected} | ${b.actual} |`).join('\n') || '';
  const afterTable = s.after?.map((a) => `| ${a.input} | ${a.expected} | ${a.actual} |`).join('\n') || '';

  return `# Release review · ${s.id}

- **ID** · ${s.id}
- **Source** · ${s.source}
- **Revision** · ${s.revision}
- **Timestamp** · ${s.createdAt}
- **Patch SHA** · ${s.hash || 'N/A'}${s.correction ? '\n- **Correction** · ' + s.correction.state + ' · first patch ' + s.correction.firstHash + ' · first mismatches ' + s.correction.misses : ''}
- **Base gate** · ${s.gate?.state || 'N/A'} (${s.gate?.reason || 'none'})
- **Candidate gate** · ${s.candidateGate?.state || 'N/A'} (revision ${s.candidateGate?.revision || 'N/A'})

- Recovery events · ${s.events.filter((e) => e.step === 'resume').length}
- Regression · ${s.regression?.red && s.regression.green ? 'failed before and passed after' : 'unconfirmed'}

## Decision
${ownerDecision(s) || 'No owner decision recorded.'}

${s.decision || s.gate?.reason || 'No specific decision recorded.'}

## Measured Cases (Before)
| Input | Expected | Actual |
|---|---|---|
${baseTable}

## Measured Cases (After)
| Input | Expected | Actual |
|---|---|---|
${afterTable}
`;
}

export function csv(s: Shift): string {
  const rows = ['phase,input,expected,actual'];
  s.baseline?.forEach((b) => rows.push(`baseline,${b.input},${b.expected},${b.actual}`));
  s.after?.forEach((a) => rows.push(`after,${a.input},${a.expected},${a.actual}`));
  return rows.join('\n');
}

export function label(s: Shift): string {
  if (s.title) return s.title;
  if (s.sample !== false && s.source === 'estimate.mjs')
    return s.mode === 'local'
      ? 'Delivery contract check'
      : s.mode === 'inspect'
        ? 'Delivery time investigation'
        : 'Delivery estimate correction';
  return s.source + ' review';
}
