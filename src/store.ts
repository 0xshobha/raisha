import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Reading, regression } from './probe.ts';
import type { checkGate } from './gate.ts';

export type Shift = {
  id: string;
  revision: string;
  contractPath?: string;
  source: string;
  digest: string;
  invalid?: boolean;
  webMode?: Shift['mode'];
  title?: string;
  issue?: string;
  question: string;
  mode: 'inspect' | 'repair' | 'local';
  state: 'queued' | 'running' | 'paused' | 'held' | 'failed' | 'cancelled' | 'review';
  createdAt: string;
  updatedAt: string;
  events: { at: string; step: string; detail: string }[];
  baseline?: Reading[];
  after?: Reading[];
  gate?: Awaited<ReturnType<typeof checkGate>>;
  candidateGate?: Awaited<ReturnType<typeof checkGate>> & { revision: string; branch: string };
  assessment?: string;
  review?: string;
  patch?: string;
  hash?: string;
  regression?: ReturnType<typeof regression>;
  decision?: string;
  failure?: string;
  attempt?: string;
  sample?: boolean;
  intent?: boolean;
  correctOnce?: boolean;
  correction?: {
    state: 'requested' | 'checked';
    firstHash: string;
    misses: number;
    red: boolean;
    green: boolean;
  };
  owner?: 'keep' | 'discard';
  parent?: string;
};

export function folder(id: string): string {
  if (!/^[a-f0-9]{16}$/.test(id)) {
    throw new Error(`Invalid shift id: ${id}`);
  }
  const base = process.env.RAISHA_HOME || '.raisha';
  return path.resolve(base, id);
}

export function atomic(file: string, data: unknown): void {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmpFile = path.join(dir, `.${path.basename(file)}.${randomUUID()}.tmp`);

  const content = JSON.stringify(data, null, 2);
  fs.writeFileSync(tmpFile, content, { flag: 'wx', mode: 0o600 });

  const fd = fs.openSync(tmpFile, 'r');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }

  fs.renameSync(tmpFile, file);

  const dirFd = fs.openSync(dir, 'r');
  try {
    fs.fsyncSync(dirFd);
  } finally {
    fs.closeSync(dirFd);
  }
}

export function save(s: Shift): void {
  s.updatedAt = new Date().toISOString();
  const dir = folder(s.id);
  const file = path.join(dir, 'shift.json');
  atomic(file, s);
}

export function load(id: string): Shift {
  const dir = folder(id);
  const file = path.join(dir, 'shift.json');
  const content = fs.readFileSync(file, 'utf-8');
  return JSON.parse(content) as Shift;
}

export function list(): Shift[] {
  const base = process.env.RAISHA_HOME || '.raisha';
  if (!fs.existsSync(base)) {
    return [];
  }
  const entries = fs.readdirSync(base, { withFileTypes: true });
  const shifts: Shift[] = [];
  for (const entry of entries) {
    if (entry.isDirectory() && /^[a-f0-9]{16}$/.test(entry.name)) {
      try {
        const s = load(entry.name);
        if (s.id === entry.name) shifts.push(s);
      } catch {
        // ignore invalid shift folders/files
      }
    }
  }
  shifts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return shifts.slice(0, 30);
}

export function record(s: Shift, step: string, detail: string): void {
  if (!s.events) {
    s.events = [];
  }
  s.events.push({
    at: new Date().toISOString(),
    step,
    detail,
  });
  save(s);
}

export function lock(id: string): () => void {
  const dir = folder(id);
  fs.mkdirSync(dir, { recursive: true });
  const dbFile = path.join(dir, 'lock.sqlite');

  const db = new DatabaseSync(dbFile);
  try {
    db.exec('PRAGMA busy_timeout=0;');
    db.exec('BEGIN EXCLUSIVE;');
  } catch (err) {
    db.close();
    throw err;
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback errors on close
    }
    try {
      db.close();
    } catch {
      // ignore close errors
    }
  };
}
