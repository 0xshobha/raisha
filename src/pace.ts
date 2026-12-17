import { z } from 'zod';

export const cadence = z.enum(['once', 'hourly', 'daily', 'weekdays', 'weekly']);
export type Interval = z.infer<typeof cadence>;
import { hour, day, ist } from './time.ts';
export { morning } from './time.ts';

export function advance(due: number, repeat: Interval, now: number) {
  if (repeat === 'once') return null;
  const period = { hourly: hour, daily: day, weekdays: day, weekly: 7 * day }[repeat];
  let next = due + (Math.floor(Math.max(0, now - due) / period) + 1) * period;
  if (repeat === 'weekdays') {
    const dow = new Date(next + ist).getUTCDay();
    if (dow === 0 || dow === 6) next += (dow === 6 ? 2 : 1) * day;
  }
  return next;
}

export function parseList(raw: string): string[] {
  const text = raw.trim();
  const json = text.startsWith('[') && !/^\[[ xX]\]\s/.test(text);
  const items = json
    ? JSON.parse(text)
    : text
        .split(/\r?\n/)
        .map((l) => l.trim().replace(/^(?:[-*+]|\d+\.)\s+/, ''))
        .filter((l) => l && !/^\[[xX]\]/.test(l))
        .map((l) => l.replace(/^\[ \]\s*/, ''));
  return [...new Set(z.array(z.string().trim().min(1).max(280)).min(1).max(100).parse(items))];
}
