import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import {
  closeSync,
  openSync,
  fsyncSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { initializeAgenda, dailySchedule, initialAgenda } from './agenda.ts';
import { feeds } from './agenda-types.ts';
import { cadence } from './pace.ts';
import { nextDaily } from './time.ts';

const header = Buffer.from('Raisha agenda v1\n');
const keyHeader = Buffer.from('Raisha recovery key v1\n');
const maxBytes = 64 * 1024 * 1024;
const timestamp = z.number().int().nonnegative().safe();
const task = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).max(280),
  note: z.string().max(1200),
  due: timestamp.nullable(),
  repeat: cadence,
  scheduledDue: timestamp.optional(),
  starred: z.boolean(),
  version: timestamp,
  source: z.enum(['local', 'import', ...feeds]),
  created: timestamp,
  completed: timestamp.nullable(),
  archived: z.boolean(),
  notified: z.boolean(),
});
const routine = z.object({ schedule: dailySchedule.optional() });
const snapshot = z
  .object({
    tasks: z.array(task),
    jobs: z.object({ brief: routine, plan: routine }),
    seen: z.array(z.string().regex(/^[a-f0-9]{64}$/)),
  })
  .refine((data) => new Set(data.tasks.map((t) => t.id)).size === data.tasks.length);
type Snapshot = z.infer<typeof snapshot>;

function privatePath(path: string, dir = false) {
  const st = lstatSync(path);
  if (
    st.uid !== process.getuid?.() ||
    st.mode & 0o077 ||
    (dir ? !st.isDirectory() : !st.isFile() || st.nlink !== 1)
  )
    throw Error('Owner-only storage required');
  return st.size;
}

function outside(path: string) {
  const parent = realpathSync(dirname(path));
  const root = realpathSync('.');
  if (parent === root || parent.startsWith(root + '/')) throw Error('Use storage outside the checkout');
  privatePath(parent, true);
}

function savePrivate(path: string, bytes: Buffer) {
  writeFileSync(path, bytes, { mode: 0o600, flag: 'wx', flush: true });
  const directory = openSync(dirname(path), 'r');
  try {
    fsyncSync(directory);
  } finally {
    closeSync(directory);
  }
}

function recoveryKey(path: string, create: boolean) {
  if (create && !existsSync(path)) {
    const key = randomBytes(32);
    savePrivate(path, Buffer.concat([keyHeader, key]));
    return key;
  }
  if (privatePath(path) !== keyHeader.length + 32) throw Error('Invalid key');
  const stored = readFileSync(path);
  if (!stored.subarray(0, keyHeader.length).equals(keyHeader)) throw Error('Invalid key');
  return stored.subarray(keyHeader.length);
}

// Read both tables in one SQLite snapshot. Exclude cursors, chat bindings, pending
// deliveries, history, model output and all permissions from the portable data.
function capture(home: string) {
  const dir = join(home, 'personal'),
    file = join(dir, 'agenda.sqlite');
  privatePath(dir, true);
  privatePath(file);
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout=1500; BEGIN');
    const state = JSON.parse(String(db.prepare('SELECT state FROM agenda WHERE id=1').get()?.state));
    const seen = db
      .prepare('SELECT id FROM seen')
      .all()
      .map((row) => row.id);
    return snapshot.parse({ tasks: state.tasks, jobs: state.jobs, seen });
  } finally {
    db.close();
  }
}

export function backup(path: string, keyFile: string, home = process.env.RAISHA_HOME || '.raisha') {
  outside(path);
  outside(keyFile);
  if (resolve(path) === resolve(keyFile) || existsSync(path)) throw Error('Choose a new archive');
  const data = capture(home);
  const bytes = Buffer.from(JSON.stringify(data));
  if (bytes.length > maxBytes) throw Error('Archive too large');
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', recoveryKey(keyFile, true), nonce);
  cipher.setAAD(header);
  const encrypted = Buffer.concat([
    header,
    nonce,
    cipher.update(bytes),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  savePrivate(path, encrypted);
  return verifyBackup(path, keyFile);
}

function openArchive(path: string, keyFile: string): Snapshot {
  outside(path);
  outside(keyFile);
  const size = privatePath(path);
  const start = header.length + 12;
  if (size <= start + 16 || size > maxBytes + start + 16) throw Error('Invalid size');
  const bytes = readFileSync(path);
  if (!bytes.subarray(0, header.length).equals(header)) throw Error('Invalid archive');
  const cipher = createDecipheriv(
    'aes-256-gcm',
    recoveryKey(keyFile, false),
    bytes.subarray(header.length, start),
  );
  cipher.setAAD(header);
  cipher.setAuthTag(bytes.subarray(-16));
  const data = Buffer.concat([cipher.update(bytes.subarray(start, -16)), cipher.final()]);
  return snapshot.parse(JSON.parse(data.toString()));
}

function rebuild(db: DatabaseSync, data: Snapshot) {
  const now = Date.now(),
    state = initialAgenda(now);
  state.tasks = data.tasks;
  state.protected = true;
  state.jobs.brief.enabled = false;
  for (const job of ['brief', 'plan'] as const) {
    state.jobs[job].schedule = data.jobs[job].schedule;
    state.jobs[job].next = nextDaily(now, state.jobs[job].schedule);
  }
  // Create the schema and the protected agenda in the same transaction.
  db.exec('BEGIN IMMEDIATE');
  initializeAgenda(db, state);
  const remember = db.prepare('INSERT INTO seen VALUES (?)');
  for (const id of data.seen) remember.run(id);
  const row = db
    .prepare('SELECT state, (SELECT count(*) FROM seen) AS hashes FROM agenda WHERE id=1')
    .get();
  if (row?.state !== JSON.stringify(state) || row.hashes !== data.seen.length)
    throw Error('Recovery mismatch');
  db.exec('COMMIT');
  return state.tasks.length;
}

export function verifyBackup(path: string, keyFile: string) {
  const data = openArchive(path, keyFile);
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('PRAGMA temp_store=MEMORY');
    return rebuild(db, data);
  } finally {
    db.close();
  }
}

export function restore(path: string, keyFile: string, home: string) {
  outside(home);
  const data = openArchive(path, keyFile);
  // Require a new home even if the requested directory looks empty.
  mkdirSync(home, { mode: 0o700 });
  const dir = join(home, 'personal');
  mkdirSync(dir, { mode: 0o700 });
  const file = join(dir, 'agenda.sqlite');
  closeSync(openSync(file, 'wx', 0o600));
  const db = new DatabaseSync(file);
  try {
    return rebuild(db, data);
  } finally {
    db.close();
  }
}
