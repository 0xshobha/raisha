import * as fs from 'node:fs';
import * as path from 'node:path';

export interface Audit {
  session: string;
  id: string;
  started: string;
  last: string;
  passes: number;
  tested: number;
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

interface LogRow {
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

export function audits(dir = 'runs', now = Date.now()): Audit[] {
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
  let rows: LogRow[];
  try {
    const text = fs.readFileSync(filePath, 'utf8');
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
  for (const row of rows) {
    if (
      !row?.at ||
      row.id !== out.id ||
      row.session !== out.session ||
      row.pass !== out.passes ||
      typeof row.elapsedMs !== 'number' ||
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
    if (row.event === 'verification') {
      const original = row.baseline?.misses,
        candidate = row.candidate?.misses;
      if (
        pending ||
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
      if (!pending) return reject();
      out.intervals.push(pending);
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
