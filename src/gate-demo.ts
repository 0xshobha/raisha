import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { folder, type Shift } from './store.ts';
import { matchesCandidate } from './candidate.ts';
import { reproduce } from './integrity.ts';
import { candidateStatus, gateTarget } from './review-gate.ts';
import sample from './sample-review.json' with { type: 'json' };

import { ensureSample, sampleSha as sha } from './sample-candidate.ts';
console.log(ensureSample());
const home = mkdtempSync(join(tmpdir(), 'raisha-check-'));
try {
  process.env.RAISHA_HOME = home;
  delete process.env.RAISHA_TARGET;
  const s = sample.shift as Shift;
  const root = folder(s.id);
  cpSync('sample', join(root, 'original'), { recursive: true });
  cpSync('sample', join(root, 'candidate'), { recursive: true });
  cpSync('runs/proposal', join(root, 'candidate'), { recursive: true });
  assert.ok(
    matchesCandidate(s, sha),
    'The exact candidate and parent must be available in local Git. Check the sample files.',
  );
  const { candidate } = reproduce(s);
  console.log('Local replay ·', sha, '·', candidate.length, 'cases passed ·', s.hash);
  for (const id of ['156155682141', '155236232531']) {
    const target = gateTarget(sha, 'https://github.com/0xshobha/raisha/runs/' + id);
    const result = await candidateStatus(target, '0xshobha_raisha');
    console.log(
      target.source,
      result.checkedRevision ?? 'unverified',
      result.state === 'passed' ? 'HUMAN REVIEW' : 'HOLD',
      result.reason,
    );
    if (
      id === '156155682141'
        ? result.reason !== 'SonarQube checked a different commit'
        : result.state !== 'passed'
    )
      process.exitCode = 1;
  }
} finally {
  rmSync(home, { recursive: true, force: true });
}
