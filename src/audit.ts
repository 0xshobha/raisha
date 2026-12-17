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
  let rows: LogRow[];
  try {
    rows = text
      .split('\n')
      .slice(0, -1)
      .map((line) => JSON.parse(line));
  } catch {
    return null;
  }
  const first = rows[0];
  if (
    !first?.at ||
    first.event !== 'start' ||
    !first.id ||
    !/^[a-f0-9]{16}$/.test(first.id) ||
    first.session + '.jsonl' !== path.basename(filePath)
  )
    return null;
  const start = Date.parse(first.at);
  const out: Audit = {
    session: first.session!,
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
  const reject = () => {
    out.status = 'interrupted';
    return out;
  };
  if (
    first.intervalMs !== 900000 ||
    !/^[a-f0-9]{40}$/.test(first.baseRevision ?? '') ||
    ![first.digest, first.hash].every((x) => /^[a-f0-9]{64}$/.test(x ?? ''))
  )
    return reject();
  const used = new Set<string>();
  let retried = false;
  let run = '',
    stage = 0;
  let baseline: LogRow | undefined;
  for (const row of rows) {
    if (
      !row?.at ||
      row.id !== out.id ||
      row.session !== out.session ||
      row.pass !== out.passes ||
      typeof row.elapsedMs !== 'number' ||
      !Number.isSafeInteger(row.elapsedMs) ||
      row.elapsedMs < elapsed ||
      row.event === 'interrupted'
    )
      return reject();
    const at = Date.parse(row.at);
    if (!Number.isFinite(at) || at < previous || at - previous > 1200000 || at > now + 1000)
      return reject();
    previous = at;
    elapsed = row.elapsedMs;
    out.last = row.at;
    if (row === first) continue;
    if (row.event !== 'finished') {
      if (out.passes >= 29) return reject();
      let action = row.event;
      if (row.event === 'omega') {
        const match =
          typeof row.detail === 'string' &&
          /^workflow\.step\.(started|finished|retrying) · (workflow_run_[a-f0-9-]+) · /.exec(row.detail);
        if (!match) return reject();
        if (!run) {
          run = match[2];
          if (used.has(run)) return reject();
          used.add(run);
        }
        if (run !== match[2]) return reject();
        if (match[1] === 'retrying') {
          if (
            retried ||
            (row.step !== 'inspect' && row.step !== 'review') ||
            order[stage] !== row.step + '.finished'
          )
            return reject();
          retried = true;
          out.retries++;
          continue;
        }
        retried = false;
        action = row.step + '.' + match[1];
      } else if (!action || !batchEvents.has(action)) return reject();
      if (order[stage++] !== action) return reject();
    }
    if (row.event === 'baseline') {
      const delay = elapsed - out.passes * 900000;
      if (
        delay < 0 ||
        delay > 315000 ||
        row.fromSeconds !== out.tested ||
        row.toSeconds !== out.tested + 299
      )
        return reject();
      baseline = row;
    } else if (row.event === 'investigation') {
      if (typeof row.assessment !== 'string' || !row.assessment.trim()) return reject();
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
        return reject();
      pending = {
        at: row.at,
        from: row.fromSeconds,
        to: row.toSeconds,
        original: original!,
        candidate: candidate!,
      };
    } else if (row.event === 'review') {
      if (!pending || typeof row.review !== 'string' || !row.review.trim()) return reject();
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
        row !== rows.at(-1) ||
        out.passes !== 29 ||
        row.passes !== 29 ||
        row.inputs !== 8700 ||
        stage !== 0 ||
        elapsed < 25200000 ||
        at - start < 25200000
      )
        return reject();
      out.status = 'complete';
    }
  }
  if (out.status === 'running' && now - previous > 1200000) out.status = 'stalled';
  return out;
}
