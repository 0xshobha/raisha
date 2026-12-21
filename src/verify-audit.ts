import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { digestOf } from './assignment.ts';
import { parseAudit } from './audit.ts';
import { sameFiles } from './candidate.ts';
import { gitEnv } from './executable.ts';
import { measure, regression } from './probe.ts';
import { filesAt, patchDiff } from './repair.ts';
import { recordedGate } from './recorded-gate.ts';
import { range } from './watch.ts';

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
function copySnapshot(dir: string, files: Map<string, Buffer>) {
  mkdirSync(dir, { mode: 0o700 });
  for (const [name, data] of files) writeFileSync(join(dir, name), data, { mode: 0o600, flag: 'wx' });
}
function replayRange(dir: string, pass: number) {
  writeFileSync(
    join(dir, 'cases.json'),
    JSON.stringify({ source: 'estimate.mjs', fn: 'estimateMinutes', cases: range(pass) }),
  );
  const misses = measure(dir).filter((r) => r.expected !== r.actual);
  return misses.length ? { misses: misses.length, example: misses[0] } : { misses: 0 };
}

function readEvidence(path: string) {
  const st = lstatSync(path);
  if (!st.isFile() || st.size > 4 * 1024 * 1024 || !/^[a-f0-9]{16}\.jsonl$/.test(basename(path)))
    throw Error('Invalid log');
  const bytes = readFileSync(path);
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (!text.endsWith('\n')) throw Error('Unfinished line');
  const audit = parseAudit(text, path, Date.now());
  if (!audit || audit.status === 'interrupted' || !audit.passes) throw Error('No consistent reviewed prefix');
  const rows = text
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line));
  const first = rows[0],
    last = rows.at(-1);
  const elapsedMs = last.elapsedMs - first.elapsedMs;
  if (audit.status === 'complete' && elapsedMs < 25200000) throw Error('Short run');
  return {
    audit,
    first,
    elapsedMs,
    logSha256: sha256(bytes),
    baselines: rows.filter((r) => r.event === 'baseline'),
    reviews: rows.filter((r) => r.event === 'review'),
    checks: rows.filter((r) => r.event === 'verification'),
  };
}

// Read only a named log and two trusted sample directories. No owner database or model needed.
export function replayEvidence(path: string, proposal: string, repo = '.') {
  const records = readEvidence(path);
  const { audit, first, elapsedMs, logSha256, baselines, checks } = records;
  const source = filesAt(join(repo, 'sample'));
  const git = (...args: string[]) =>
    execFileSync('/usr/bin/git', args, {
      cwd: repo,
      env: { ...gitEnv, GIT_NO_LAZY_FETCH: '1' },
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  if (
    typeof first.baseRevision !== 'string' ||
    git('cat-file', '-t', first.baseRevision).toString().trim() !== 'commit' ||
    digestOf(source) !== first.digest ||
    !sameFiles(git, first.baseRevision, 'sample/', source)
  )
    throw Error('Original mismatch');
  const scratch = mkdtempSync(join(tmpdir(), 'raisha-verify-'));
  const original = join(scratch, 'original'),
    candidate = join(scratch, 'candidate');
  try {
    copySnapshot(original, source);
    copySnapshot(candidate, filesAt(proposal));
    const diff = patchDiff(candidate, original, 'estimate.mjs', 'regression.test.mjs');
    if (sha256(diff) !== first.hash) throw Error('Proposal mismatch');
    const proof = regression(original, candidate);
    if (!proof.red || !proof.green) throw Error('Regression mismatch');
    const gateRecord = recordedGate(records, git, original, candidate);
    for (let pass = 0; pass < audit.passes; pass++) {
      const before = replayRange(original, pass),
        after = replayRange(candidate, pass);
      if (
        !isDeepStrictEqual(before, baselines[pass].baseline) ||
        !isDeepStrictEqual(before, checks[pass].baseline) ||
        !isDeepStrictEqual(after, checks[pass].candidate)
      )
        throw Error('Measurement mismatch');
    }
    return {
      intervals: audit.intervals,
      report: {
        session: audit.session,
        status: audit.status,
        complete: audit.status === 'complete',
        started: audit.started,
        last: audit.last,
        elapsedMs,
        reviewed: audit.passes,
        replayedInputs: audit.tested,
        originalMisses: audit.originalMisses,
        candidateMisses: audit.candidateMisses,
        retries: audit.retries,
        base: first.baseRevision,
        proposalSha256: first.hash,
        logSha256,
        regression: 'failed before, passed after',
        cloud: 'not checked',
        gateRecord,
      },
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

export function verifyAudit(path: string, proposal: string, repo = '.') {
  return replayEvidence(path, proposal, repo).report;
}
