import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

async function replay() {
  const { replayEvidence } = await import('../src/verify-audit.ts');
  const dir = mkdtempSync(join(tmpdir(), 'raisha-judge-'));
  try {
    const proposal = join(dir, 'proposal');
    cpSync('sample', proposal, { recursive: true });
    cpSync('runs/proposal', proposal, { recursive: true });
    const { report: r } = replayEvidence('runs/verified/8b5fb3686288f6ed.jsonl', proposal);
    assert.ok(
      r.logSha256 === 'da62ae1f097b581b9b38673c8567091d8dd438ef5d9875aca862af5c8243892f' &&
        r.complete &&
        r.gateRecord?.candidate === '1c40191fb9104808e12ff47b1235a6e89405e882' &&
        !r.gateRecord.held &&
        r.reviewed === 29 &&
        r.gateRecord?.matched === 29 &&
        r.gateRecord.humanReview === 29 &&
        r.candidateMisses === 0 &&
        r.replayedInputs === 8700,
      'December 20 record incomplete or unexpected',
    );
    const number = (n) => n.toLocaleString('en-US');
    const elapsed = new Date(r.elapsedMs).toISOString().slice(11, 19);
    return [
      `Delivery review    ${r.started.slice(0, 10)} UTC    Run ${r.session}`,
      `Review ${r.gateRecord.candidate.slice(0, 7)} by hand. Nothing merged.`,
      '',
      `Wrong answers     ${number(r.originalMisses)} before     ${r.candidateMisses} after`,
      `${number(r.replayedInputs)} synthetic inputs in ${r.reviewed} batches over ${elapsed}`,
      `${r.gateRecord.matched} reads of one recorded SonarQube pass.`,
      'If the commit changes, request a new check.',
      '',
      'Legacy client unchanged. Ask its owner which unit it sends.',
    ].join('\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

try {
  console.log(await replay());
} catch (error) {
  console.error('HOLD ·', error.message);
  process.exitCode = 1;
}
