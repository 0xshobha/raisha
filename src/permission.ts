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

// A request belongs to one attempt. A later resume cannot inherit a late click.
export function requestPause(id: string, attempt: string) {
  const s = load(id);
  if (
    !/^[a-f0-9-]{36}$/.test(attempt) ||
    s.attempt !== attempt ||
    s.state !== 'running' ||
    s.intent ||
    s.mode === 'local' ||
    s.events.some((e) => e.step === 'workflow_verify')
  )
    throw new Error('Pause window closed');
  writeFileSync(
    join(folder(id), 'pause-' + encodeURIComponent(attempt) + '.json'),
    JSON.stringify({ at: new Date().toISOString() }),
    { flag: 'wx', mode: 0o600, flush: true },
  );
}
export function pauseRequested(s: Shift) {
  return (
    !!s.attempt &&
    !s.intent &&
    s.mode !== 'local' &&
    existsSync(join(folder(s.id), 'pause-' + encodeURIComponent(s.attempt) + '.json'))
  );
}
