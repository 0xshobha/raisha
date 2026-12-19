import { dailyLimit } from './audit-limit.ts';
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface Audit {
  session: string;
  id: string;
  started: string;
  last: string;
  passes: number;
  tested: number;
  retries: number;
  originalMisses: number;
  candidateMisses: number;
  reason?: string;
  failedStep?: 'inspect' | 'review';
  retryAfter?: number;
  status: 'running' | 'stalled' | 'complete' | 'interrupted';
  intervals: {
    at: string;
    from: number;
    to: number;
    original: number;
    candidate: number;
  }[];
}

const batchEvents = new Set(['baseline', 'investigation', 'verification', 'review']);
const order = [
  'baseline',
  'input.started',
  'input.finished',
  'inspect.started',
  'inspect.finished',
  'verify.started',
  'investigation',
  'verification',
  'verify.finished',
  'review.started',
  'review.finished',
  'final.started',
  'final.finished',
  'review',
];
interface LogRow {
  baseRevision?: string;
  digest?: string;
  hash?: string;
  intervalMs?: number;
  step?: string;
  detail?: string;
  streamRetries?: number;
  assessment?: string;
  review?: string;
  inputs?: number;
  at?: string;
  elapsedMs?: number;
  session?: string;
  id?: string;
  pass?: number;
  event?: string;
  fromSeconds?: number;
  toSeconds?: number;
  baseline?: { misses?: number };
  candidate?: { misses?: number };
  passes?: number;
}

export function auditDirectory(home = process.env.RAISHA_HOME) {
  if (!home || path.resolve(home) === path.resolve('.raisha')) return 'runs';
  return path.join(home, 'runs');
}
export function audits(dir = auditDirectory(), now = Date.now()): Audit[] {
  if (!fs.existsSync(dir)) {
    return [];
  }

  let entries: string[];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return [];
  }

  const fileRegex = /^[a-f0-9]{16}\.jsonl$/;
  const validFiles: { filename: string; mtimeMs: number; size: number }[] = [];

  for (const entry of entries) {
    if (!fileRegex.test(entry)) continue;
    const fullPath = path.join(dir, entry);
    try {
      const stats = fs.lstatSync(fullPath);
      if (!stats.isFile()) continue;
      if (stats.size > 4 * 1024 * 1024) continue;
      validFiles.push({ filename: entry, mtimeMs: stats.mtimeMs, size: stats.size });
    } catch {
      // skip unreadable files
    }
  }

  validFiles.sort((a, b) => b.mtimeMs - a.mtimeMs);

  const results: Audit[] = [];

  for (const fInfo of validFiles) {
    const fullPath = path.join(dir, fInfo.filename);
    const auditObj = parseJsonlFile(fullPath, now);
    if (auditObj) {
      if (auditObj.failedStep && path.basename(dir) === 'runs') {
        const home = path.resolve(dir) === path.resolve('runs') ? '.raisha' : path.dirname(dir);
        const retryAfter = dailyLimit(home, auditObj);
        if (retryAfter) auditObj.retryAfter = retryAfter;
      }
      results.push(auditObj);
    }
  }

  return results;
}

function parseJsonlFile(filePath: string, now: number): Audit | null {
  try {
    return parseAudit(fs.readFileSync(filePath, 'utf8'), filePath, now);
  } catch {
    return null;
  }
}

export function parseAudit(text: string, filePath: string, now: number): Audit | null {
  // Ignore an in-flight append only while the session is still open. Keep a
  // recognizable run visible if a completed line after its header is damaged.
  const lines = text.split('\n');
  const tail = lines.pop();
  const rows: LogRow[] = [];
  for (const line of lines) {
    try {
      rows.push(JSON.parse(line));
    } catch {
      rows.push({ event: 'interrupted' });
      break;
    }
  }
  const first = rows[0];
  if (
    typeof first?.at !== 'string' ||
    !Number.isFinite(Date.parse(first.at)) ||
    typeof first.session !== 'string' ||
    !/^[a-f0-9]{16}$/.test(first.session) ||
    first.event !== 'start' ||
    !first.id ||
    !/^[a-f0-9]{16}$/.test(first.id) ||
    first.session + '.jsonl' !== path.basename(filePath)
  )
    return null;
  const start = Date.parse(first.at);
  const out: Audit = {
    session: first.session,
    id: first.id,
    started: first.at,
    last: first.at,
    passes: 0,
    tested: 0,
    retries: 0,
    originalMisses: 0,
    candidateMisses: 0,
    status: 'running',
    intervals: [],
  };
  let previous = start,
    elapsed = 0;
  let pending: Audit['intervals'][number] | undefined;
  const reject = (reason: string) => {
    out.reason = reason;
    out.status = 'interrupted';
    return out;
  };
  if (
    typeof first.elapsedMs !== 'number' ||
    first.intervalMs !== 900000 ||
    !/^[a-f0-9]{40}$/.test(first.baseRevision ?? '') ||
    ![first.digest, first.hash].every((x) => /^[a-f0-9]{64}$/.test(x ?? ''))
  )
    return reject('Invalid run configuration or missing source fingerprint');
  const used = new Set<string>();
  const retryLimit = first.streamRetries ?? 1;
  if (retryLimit !== 1 && retryLimit !== 2) return reject('Unsupported retry limit');
  let stepRetries = 0;
  let run = '',
    stage = 0;
  let baseline: LogRow | undefined;
  for (const row of rows) {
    if (
      typeof row?.at !== 'string' ||
      row.id !== out.id ||
      row.session !== out.session ||
      row.pass !== out.passes ||
      typeof row.elapsedMs !== 'number' ||
      !Number.isSafeInteger(row.elapsedMs) ||
      row.elapsedMs < elapsed
    )
      return reject('Invalid event, session, batch number or elapsed clock');
    const at = Date.parse(row.at);
    if (!Number.isFinite(at) || at < previous || at > now + 1000)
      return reject('Invalid timestamp or reversed clock');
    const gap = at - previous;
    if (gap > 1200000)
      return reject(
        'No events for ' +
          (gap / 60000).toFixed(2) +
          ' minutes before ' +
          row.at +
          '. The limit is 20 minutes. Only earlier reviews count.',
      );
    if (row.event === 'interrupted') return reject('Worker recorded an interruption at ' + row.at);
    previous = at;
    elapsed = row.elapsedMs;
    out.last = row.at;
    if (row === first) continue;
    if (row.event !== 'finished') {
      if (out.passes >= 29) return reject('Extra batch after 29 reviews');
      let action = row.event;
      if (row.event === 'omega') {
        const match =
          typeof row.detail === 'string' &&
          /^workflow\.step\.(started|finished|retrying|failed) · (workflow_run_[a-f0-9-]+) · /.exec(
            row.detail,
          );
        if (!match) return reject('Malformed Omega event');
        if (!run) {
          run = match[2];
          if (used.has(run)) return reject('Repeated Omega run');
          used.add(run);
        }
        if (run !== match[2]) return reject('Omega run changed inside batch');
        if (match[1] === 'failed') {
          if ((row.step === 'inspect' || row.step === 'review') && order[stage] === row.step + '.finished')
            out.failedStep = row.step;
          return reject('Omega step failed');
        }
        if (match[1] === 'retrying') {
          if (
            stepRetries >= retryLimit ||
            (row.step !== 'inspect' && row.step !== 'review') ||
            order[stage] !== row.step + '.finished'
          )
            return reject('Unexpected or repeated retry');
          stepRetries++;
          out.retries++;
          continue;
        }
        stepRetries = 0;
        action = row.step + '.' + match[1];
      } else if (!action || !batchEvents.has(action)) return reject('Unexpected event');
      if (order[stage++] !== action) return reject('Out-of-order workflow step');
    }
    if (row.event === 'baseline') {
      const delay = elapsed - out.passes * 900000;
      if (delay < 0 || delay > 315000 || row.fromSeconds !== out.tested || row.toSeconds !== out.tested + 299)
        return reject('Missing input range or late baseline');
      baseline = row;
    } else if (row.event === 'investigation') {
      if (typeof row.assessment !== 'string' || !row.assessment.trim())
        return reject('Missing investigator assessment');
    } else if (row.event === 'verification') {
      const original = row.baseline?.misses,
        candidate = row.candidate?.misses;
      if (
        pending ||
        original !== baseline?.baseline?.misses ||
        out.passes >= 29 ||
        row.fromSeconds !== out.tested ||
        row.toSeconds !== out.tested + 299 ||
        ![original, candidate].every((n) => Number.isInteger(n) && n! >= 0 && n! <= 300) ||
        elapsed < out.passes * 900000 ||
        at - start < out.passes * 900000
      )
        return reject('Invalid verification range, timing or counts');
      pending = {
        at: row.at,
        from: row.fromSeconds,
        to: row.toSeconds,
        original: original!,
        candidate: candidate!,
      };
    } else if (row.event === 'review') {
      if (!pending || typeof row.review !== 'string' || !row.review.trim())
        return reject('Missing review or verification');
      stage = 0;
      run = '';
      baseline = undefined;
      out.intervals.push({ ...pending, at: row.at });
      out.passes++;
      out.tested += 300;
      out.originalMisses += pending.original;
      out.candidateMisses += pending.candidate;
      pending = undefined;
    } else if (row.event === 'finished') {
      if (
        !!tail ||
        row !== rows.at(-1) ||
        out.passes !== 29 ||
        row.passes !== 29 ||
        row.inputs !== 8700 ||
        stage !== 0 ||
        elapsed - first.elapsedMs < 25200000 ||
        at - start < 25200000
      )
        return reject('Invalid finish, duration, batch totals or trailing data');
      out.status = 'complete';
    }
  }
  if (out.status === 'running' && now - previous > 1200000) out.status = 'stalled';
  return out;
}
