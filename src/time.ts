import { defaultSchedule } from './agenda-types.ts';
export const hour = 3600000,
  day = 24 * hour;
export const ist = 5.5 * hour;
export function morning(now: number, at = 8) {
  const candidate = Math.floor((now + ist) / day) * day - ist + at * hour;
  return candidate > now ? candidate : candidate + day;
}

export function weekend(at: number) {
  const dow = new Date(at + ist).getUTCDay();
  return dow === 0 || dow === 6;
}
export function nextDaily(now: number, schedule = defaultSchedule) {
  const [h, m] = schedule.time.split(':').map(Number);
  let next = Math.floor((now + ist) / day) * day - ist + h * hour + m * 60000;
  if (next <= now) next += day;
  while (schedule.weekdays && weekend(next)) next += day;
  return next;
}
