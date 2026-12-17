import { defaultSchedule, type Routine } from './agenda-types.ts';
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
export function slotToday(now: number, schedule = defaultSchedule) {
  const [h, m] = schedule.time.split(':').map(Number);
  return Math.floor((now + ist) / day) * day - ist + h * hour + m * 60000;
}

export function beforeDailySlot(now: number, schedule = defaultSchedule) {
  return (schedule.weekdays && weekend(now)) || now < slotToday(now, schedule);
}

export function nextDaily(now: number, schedule = defaultSchedule) {
  let next = slotToday(now, schedule);
  if (next <= now) next += day;
  while (schedule.weekdays && weekend(next)) next += day;
  return next;
}

const routineClock = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

export function routineTime(at: number) {
  return routineClock.format(at) + ' IST';
}

export function nextRunAt(job: Routine, now: number) {
  if (!job.enabled || (job.lease && job.lease.until > now)) return;
  return Math.max(job.awaitingImportsUntil ?? job.next, job.retryAt ?? 0);
}
export function nextRunLabel(job: Routine, now: number) {
  const at = nextRunAt(job, now);
  if (at === undefined) return '';
  if (job.awaitingImportsUntil) return 'Waiting for imports until ' + routineTime(job.awaitingImportsUntil);
  return at <= now ? 'Due now' : 'Next ' + routineTime(at);
}
