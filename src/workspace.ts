import { join } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { atomic, folder, load, type Shift } from './store.ts';
import { target } from './assignment.ts';
import { available, intact } from './integrity.ts';
import { audits } from './audit.ts';

export interface Meta {
  pinned?: boolean;
  archived?: boolean;
  name?: string;
  notes: { at: string; text: string }[];
}
export function metadata(id: string): Meta {
  const file = join(folder(id), 'owner.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { notes: [] };
}
const edit = z
  .object({
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
    name: z.string().trim().min(2).max(85).optional(),
    note: z.string().trim().min(1).max(700).optional(),
  })
  .strict();
export function editMeta(id: string, input: unknown) {
  const s = load(id);
  const { note, ...change } = edit.parse(input);
  if (change.archived && ['running', 'queued'].includes(s.state)) throw new Error('Shift in progress');
  const next = { ...metadata(id), ...change };
  if (note) next.notes.push({ text: note, at: new Date().toISOString() });
  atomic(join(folder(id), 'owner.json'), next);
  return next;
}
export function context() {
  try {
    const t = target();
    return {
      sample: t.sample,
      source: t.config.source,
      cases: t.config.cases.length,
      digest: t.digest,
      contract: t.files.get('contract.md')!.toString().slice(0, 4096),
      error: '',
    };
  } catch {
    return {
      sample: false,
      source: '',
      cases: 0,
      digest: '',
      contract: '',
      error: 'The contract directory is unavailable or invalid. Saved reviews are still available.',
    };
  }
}
export function checked(s: Shift): Shift {
  if (s.state === 'queued' || s.state === 'running' || (!s.invalid && intact(s))) return s;
  return {
    ...s,
    invalid: true,
    state: 'held',
    decision: 'Evidence changed. Start a new review.',
    owner: undefined,
    gate: undefined,
    candidateGate: undefined,
    patch: undefined,
    hash: undefined,
    after: undefined,
    baseline: undefined,
    regression: undefined,
    review: undefined,
    assessment: undefined,
  };
}
export function overview(shifts: Shift[], active: string[]) {
  const current = context();
  const meta: Record<string, Meta> = {};
  for (const s of shifts) meta[s.id] = metadata(s.id);
  return {
    ...current,
    shifts: shifts.map(checked),
    meta,
    active,
    audits: audits(),
    model: Boolean(process.env.GEMINI_API_KEY),
    tirion: available('tirion'),
    sandbox: available('bwrap'),
    voice: available('ffmpeg'),
    sonar: Boolean(process.env.SONAR_PROJECT_KEY),
  };
}
export type Workspace = ReturnType<typeof overview>;
export function canDecide(s: Shift) {
  if (s.invalid || !s.patch || !['held', 'review'].includes(s.state) || s.owner) return false;
  return context().digest === s.digest && intact(s);
}
