import type { Shift } from './store.ts';

export function unconfirmed(s: Shift) {
  return !!(s.intent && !s.patch) || s.correction?.state === 'requested';
}

export function startupAction(s: Shift, now = Date.now()) {
  if (
    !s.webMode ||
    s.webMode !== s.mode ||
    !['queued', 'running'].includes(s.state) ||
    s.owner ||
    s.invalid
  )
    return;
  if (unconfirmed(s)) return 'hold';
  const age = now - Date.parse(s.createdAt);
  if (
    s.mode === 'local' &&
    age >= 0 &&
    age <= 3600000 &&
    !s.patch &&
    !s.intent &&
    !s.correction &&
    !s.correctOnce &&
    !s.events.some((e) => e.step === 'restart')
  )
    return 'check';
}
