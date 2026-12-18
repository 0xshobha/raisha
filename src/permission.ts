import { existsSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Shift, load, folder, record } from './store.ts';

export function restrict(id: string): void {
  const s = load(id);
  if (s.mode !== 'repair' || (s.state !== 'queued' && s.state !== 'running') || s.intent || s.patch) {
    throw new Error('Invalid state for restriction');
  }
  const readonlyPath = join(folder(id), 'readonly.json');
  const payload = JSON.stringify({ at: new Date().toISOString() });
  writeFileSync(readonlyPath, payload, { flag: 'wx', mode: 0o600, flush: true });
}

export function applyRestriction(s: Shift): boolean {
  if (s.mode === 'repair' && !s.intent && !s.patch) {
    const readonlyPath = join(folder(s.id), 'readonly.json');
    if (existsSync(readonlyPath)) {
      let timestamp = 'an unrecorded time';
      try {
        const content = readFileSync(readonlyPath, 'utf8');
        const data = JSON.parse(content);
        if (typeof data.at === 'string') {
          timestamp = data.at;
        }
      } catch {
        // fallback if unreadable or invalid json
      }
      s.mode = 'inspect';
      record(s, 'scope', 'Owner withdrew repair permission at ' + timestamp);
      return true;
    }
  }
  return false;
}
