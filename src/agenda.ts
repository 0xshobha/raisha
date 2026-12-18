import { freshBeat } from './watchdog.ts';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { mkdirSync, lstatSync, closeSync, openSync, constants } from 'node:fs';
import { z } from 'zod';
import { advance, cadence, parseList } from './pace.ts';
import { beforeDailySlot, morning, nextDaily, slotToday } from './time.ts';
import {
  feeds,
  names,
  type Entry,
  type Job,
  type Feed,
  type Routine,
  type Task,
  type AgendaView,
} from './agenda-types.ts';
import { InboxFault } from './inbox-fault.ts';
import { Connections } from './connections.ts';
import { quotaRetryAt } from './audit-limit.ts';
import { draftGoal, plan, type Load } from './priority.ts';
import { list } from './store.ts';
import { auditDirectory, audits } from './audit.ts';
import { overnight } from './morning.ts';
import { spoken } from './focus.ts';
import { ChatBatch } from './dm-tasks.ts';
import type { Bot, Reply } from './dm.ts';
import { recordedExample, synthesize } from './voice.ts';
import { canDecide, metadata } from './workspace.ts';
import { target } from './assignment.ts';
import { contractCheck } from './contract-check.ts';

const minute = 60000;
const leaseLength = 3 * minute;
const catchupWindow = 30 * minute;
const unconfirmed = 'Reply unconfirmed. Check your DM. No automatic resend.';
const kinds = ['brief', 'plan', 'check', ...feeds] as const;
const input = {
  title: z.string().trim().min(1).max(280),
  note: z.string().trim().max(1200).default(''),
  due: z.number().int().min(1).max(4102444800000).nullable().default(null),
  repeat: cadence.default('once'),
  starred: z.boolean().default(false),
};
const match = { id: z.string().uuid(), version: z.number().int().nonnegative() };
export const dailySchedule = z.object({
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  weekdays: z.boolean(),
});
export const command = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('schedule'),
      job: z.enum(['brief', 'plan']),
      ...dailySchedule.shape,
    })
    .strict(),
  z
    .object({
      action: z.literal('replies'),
      feed: z.enum(['telegram', 'discord', 'slack']),
      enable: z.boolean(),
    })
    .strict(),
  z
    .object({
      action: z.literal('contractAccess'),
      feed: z.enum(['telegram', 'discord', 'slack']),
      digest: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .nullable(),
    })
    .strict(),
  z.object({ action: z.literal('alerts'), enable: z.boolean() }).strict(),
  z.object({ action: z.literal('add'), ...input }).strict(),
  z.object({ action: z.literal('import'), text: z.string().max(32000) }).strict(),
  z.object({ action: z.literal('edit'), ...match, ...input }).strict(),
  z
    .object({
      action: z.literal('task'),
      ...match,
      op: z.enum(['complete', 'reopen', 'star', 'archive', 'restore', 'snooze', 'tomorrow', 'once']),
    })
    .strict(),
  z
    .object({ action: z.literal('routine'), job: z.enum(kinds), op: z.enum(['run', 'pause', 'enable']) })
    .strict(),
]);
type State = {
  tasks: Task[];
  history: Entry[];
  jobs: Record<Job, Routine>;
  previous: Partial<
    Record<
      Feed,
      { cursor: string; bound: string; draining?: boolean; refreshPending?: boolean; recentDigest?: string }
    >
  >;
  protected: boolean;
  agendaRevision?: number;
  digest?: string;
  verifiedChat?: string;
  alertChat?: string;
};
// Reads, replies and reminders can overlap. A late response cannot shorten a live cooldown.
function keepCooldown(job: Routine, at: number, retryMs = 0) {
  const until = Math.max(job.retryAt ?? 0, at + retryMs);
  if (until > at) job.retryAt = until;
  else delete job.retryAt;
}
function importing(job: Routine, now: number) {
  const lease = job.lease;
  return !!lease && !lease.cancelled && !lease.checking && lease.until > now;
}
function incompleteImports(s: State, now: number, includeActive = true) {
  const pending = feeds.filter((feed) => {
    const job = s.jobs[feed];
    if (job.error || (includeActive && importing(job, now))) return true;
    if (job.enabled && job.next <= now && (job.retryAt ?? 0) > now) return true;
    const previous = s.previous[feed];
    return (
      !!previous &&
      (previous.draining === true ||
        (feed === 'slack' && (previous.draining === undefined || previous.refreshPending === true)))
    );
  });
  return pending.length
    ? 'Incomplete imports · ' + pending.map((f) => names[f]).join(', ') + '. Check Connections'
    : '';
}
// Pending follow-ups keep the next regular appointment. Every worker rechecks
// the inbox state inside the same transaction that takes the daily lease.
function dailyReady(s: State, kind: Job, now: number) {
  if (kind !== 'plan' && kind !== 'brief') return false;
  const job = s.jobs[kind];
  return !!job.awaitingImportsUntil && (now >= job.awaitingImportsUntil || !incompleteImports(s, now));
}

function cancelWait(job: Routine) {
  if (!job.awaitingImportsUntil) return;
  delete job.awaitingImportsUntil;
  delete job.error;
}

function waitForInboxes(s: State, kind: 'brief' | 'plan', now: number) {
  const job = s.jobs[kind];
  const regular = job.next <= now;
  if (job.awaitingImportsUntil) {
    const expired = now >= job.awaitingImportsUntil;
    if (!regular && !expired && incompleteImports(s, now)) return true;
    cancelWait(job);
    if (expired && !regular) {
      const detail =
        kind === 'plan'
          ? 'Plan skipped. Imports did not finish in time. Run manually when ready.'
          : 'Briefing is partial. Refresh it when imports finish.';
      job.error = detail;
      log(s, { kind, at: now, detail });
      return true;
    }
  }
  const warning = incompleteImports(s, now);
  if (!warning) return false;
  job.awaitingImportsUntil = Math.min(now + catchupWindow, morning(now, 0), nextDaily(now, job.schedule));
  if (kind === 'brief') return false;
  job.next = nextDaily(now, job.schedule);
  job.error = warning + '. Scheduled plan waiting.';
  delete job.result;
  delete job.planBasis;
  log(s, { kind, at: now, detail: job.error });
  return true;
}
function briefOrigin(job: Routine, manual: boolean, now: number) {
  if (manual) return 'manual';
  // After a crash, a claimed follow-up has an overdue next time until it settles.
  const retryingRefresh =
    job.lease?.briefOrigin === 'refresh' &&
    slotToday(job.lease.started ?? job.lease.until - leaseLength, job.schedule) ===
      slotToday(now, job.schedule);
  return job.next > now || retryingRefresh ? 'refresh' : 'scheduled';
}

function saveBriefTiming(job: Routine, lease: NonNullable<Routine['lease']>, at: number) {
  job.briefOrigin = lease.briefOrigin;
  const due = slotToday(lease.started ?? at, job.schedule);
  if (lease.briefOrigin === 'scheduled') {
    job.scheduledBrief = { due, finished: at, partial: !!job.awaitingImportsUntil };
  } else if (lease.briefOrigin === 'refresh' && job.scheduledBrief?.due === due) {
    job.scheduledBrief.refreshed = at;
  }
}

function routine(next: number, period: number, enabled = false): Routine {
  return { next, period, enabled, failures: 0 };
}
export function initialAgenda(now: number): State {
  return {
    tasks: [],
    history: [],
    previous: {},
    protected: false,
    jobs: {
      brief: routine(nextDaily(now), 1440, true),
      plan: routine(nextDaily(now), 1440),
      check: routine(now, 60),
      gmail: routine(now, 15),
      telegram: routine(now, 2),
      discord: routine(now, 5),
      slack: routine(now, 5),
    },
  };
}
function log(s: State, event: Entry) {
  s.history.unshift(event);
  s.history.length = Math.min(s.history.length, 100);
}
export class AgendaFull extends Error {
  constructor() {
    super('Limit of 2,000 open tasks. Complete or archive some tasks and try again.');
  }
}
export class StaleTask extends Error {}
function checkCapacity(s: State, adding: number) {
  if (s.tasks.filter((t) => !t.completed && !t.archived).length + adding > 2000) throw new AgendaFull();
}
function reviseAgenda(s: State) {
  s.agendaRevision = (s.agendaRevision ?? 0) + 1;
}
function append(s: State, t: Pick<Task, 'title' | 'source'>, now: number) {
  const task: Task = {
    id: randomUUID(),
    note: '',
    due: null,
    repeat: 'once',
    starred: false,
    version: 0,
    archived: false,
    completed: null,
    notified: false,
    created: now,
    ...t,
  };
  reviseAgenda(s);
  s.tasks.unshift(task);
  return task;
}
function changeTask(
  s: State,
  c: Exclude<
    z.infer<typeof command>,
    { action: 'routine' | 'alerts' | 'schedule' | 'replies' | 'contractAccess' }
  >,
  now: number,
) {
  if (c.action === 'import') {
    const titles = new Set(s.tasks.filter((t) => !t.completed && !t.archived).map((t) => t.title));
    const items = parseList(c.text).filter((t) => !titles.has(t));
    checkCapacity(s, items.length);
    for (const title of items.toReversed()) append(s, { title, source: 'import' }, now);
    log(s, {
      at: now,
      kind: 'task',
      detail: 'Imported ' + items.length + (items.length === 1 ? ' task' : ' tasks'),
    });
    return;
  }
  if ((c.action === 'edit' || c.action === 'add') && c.repeat !== 'once' && !c.due)
    throw Error('Missing date');
  if (c.action === 'add') {
    checkCapacity(s, 1);
    const t = append(s, { title: c.title, source: 'local' }, now);
    Object.assign(t, { due: c.due, repeat: c.repeat, note: c.note, starred: c.starred });
    return;
  }
  const t = s.tasks.find((a) => a.id === c.id);
  if (!t || t.version !== c.version)
    throw new StaleTask(
      'This task changed. Copy your draft, then reopen the task to see the latest version.',
    );
  const wasOpen = !t.archived && !t.completed;
  if (c.action === 'edit') {
    if (t.due !== c.due) t.notified = false;
    if (t.due !== c.due || t.repeat !== c.repeat) delete t.scheduledDue;
    Object.assign(t, { title: c.title, due: c.due, repeat: c.repeat, note: c.note, starred: c.starred });
  } else {
    if (t.archived && c.op !== 'restore') throw Error('Archived');
    if (c.op === 'complete') {
      if (t.completed) throw Error('Completed already');
      const next = t.due && advance(t.scheduledDue ?? t.due, t.repeat, now);
      delete t.scheduledDue;
      if (next) {
        t.due = next;
        t.notified = false;
      } else t.completed = now;
      log(s, {
        at: now,
        kind: 'task',
        detail: next ? 'Completed and rescheduled' : 'Completed',
        task: t.id,
      });
    }
    if (c.op === 'once') {
      t.repeat = 'once';
      delete t.scheduledDue;
    }
    if (c.op === 'reopen') {
      t.completed = null;
      t.notified = false;
    }
    if (c.op === 'star') t.starred = !t.starred;
    if (c.op === 'archive' || c.op === 'restore') t.archived = c.op === 'archive';
    if (c.op === 'tomorrow' || c.op === 'snooze') {
      if (t.repeat !== 'once' && t.due) t.scheduledDue ??= t.due;
      t.due = c.op === 'snooze' ? now + 60 * minute : morning(now, 0) + 8 * 60 * minute;
      t.notified = false;
    }
  }
  if (!wasOpen && !t.archived && !t.completed) checkCapacity(s, 0);
  reviseAgenda(s);
  t.version++;
}
function workload(tasks: Task[], now: number): Load {
  const current = tasks.filter((t) => !t.completed && !t.archived);
  const shifts = list();
  return {
    open: current.length,
    due: current.filter((t) => t.due && t.due <= now).length,
    priority: current.filter((t) => t.starred).length,
    reviews: shifts.filter((s) => canDecide(s) && !metadata(s.id).archived).length,
    interruptions: shifts.filter((s) => s.events.some((e) => e.step === 'resume')).length,
  };
}
const changedPlan = 'The day, tasks or inbox status changed. Plan again when ready.';
function planBasis(s: State, now: number, counts = workload(s.tasks, now)) {
  return JSON.stringify([morning(now, 0), counts, s.agendaRevision ?? 0, incompleteImports(s, now, false)]);
}
type Result = { detail: string; basis?: string; batch?: Awaited<ReturnType<Connections['poll']>> };
export function initializeAgenda(db: DatabaseSync, state: State) {
  db.exec(
    'PRAGMA busy_timeout=1500; CREATE TABLE IF NOT EXISTS agenda(id INTEGER PRIMARY KEY, state TEXT NOT NULL); CREATE TABLE IF NOT EXISTS seen(id TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS dmTasks(task TEXT PRIMARY KEY, bound TEXT); CREATE TABLE IF NOT EXISTS alerts(task TEXT, due INTEGER, batch TEXT, at INTEGER, receipt TEXT, PRIMARY KEY(task,due)); CREATE INDEX IF NOT EXISTS alertBatch ON alerts(batch);',
  );
  db.exec('CREATE TABLE IF NOT EXISTS slackPages(id INTEGER PRIMARY KEY, items TEXT NOT NULL)');
  db.prepare('INSERT OR IGNORE INTO agenda VALUES (1,?)').run(JSON.stringify(state));
}

export class PlanLimit extends Error {
  constructor(readonly until: number) {
    super('Daily planning quota reached.');
  }
}

export class Agenda {
  private db: DatabaseSync;
  private readonly dir: string;
  private speaking = false;
  private beat = 0;
  private lastTick = 0;
  private readonly active = new Map<string, AbortController>();
  private timer?: ReturnType<typeof setInterval>;
  private stopped = false;
  constructor(
    private readonly home = process.env.RAISHA_HOME || '.raisha',
    readonly vault = new Connections(),
    private readonly planner = plan,
    private readonly clock = Date.now,
    private readonly monotonic = () => performance.now(),
  ) {
    const dir = join(home, 'personal');
    this.dir = dir;
    mkdirSync(dir, { mode: 0o700, recursive: true });
    const st = lstatSync(dir);
    if (!st.isDirectory() || st.uid !== process.getuid?.() || st.mode & 0o077)
      throw Error('Private agenda directory required');
    const file = join(dir, 'agenda.sqlite');
    closeSync(openSync(file, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW, 0o600));
    this.db = new DatabaseSync(file);
    initializeAgenda(this.db, initialAgenda(this.clock()));
  }
  private state(): State {
    return JSON.parse(String(this.db.prepare('SELECT state FROM agenda WHERE id=1').get()!.state));
  }
  private transaction<T>(fn: (s: State) => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const s = this.state();
      const at = this.clock();
      // Ignore temporary read leases. A failed import or backlog transition invalidates advice
      // even if the next poll restores the same counts before a pending model answer arrives.
      const before = incompleteImports(s, at, false);
      const result = fn(s);
      if (before !== incompleteImports(s, at, false)) reviseAgenda(s);
      this.db.prepare('UPDATE agenda SET state=? WHERE id=1').run(JSON.stringify(s));
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  async draft(input: unknown, signal?: AbortSignal) {
    const until = this.state().jobs.plan.retryAt;
    const now = this.clock();
    if (until && until > now) throw new PlanLimit(until);
    try {
      return await draftGoal(input, signal);
    } catch (error) {
      const at = this.clock();
      const retry = quotaRetryAt(error instanceof Error ? error.message : undefined, at);
      if (!retry || this.stopped) throw error;
      const limit = this.transaction((s) => {
        keepCooldown(s.jobs.plan, at, retry - at);
        return s.jobs.plan.retryAt!;
      });
      throw new PlanLimit(limit);
    }
  }
  private overnight(now: number) {
    return overnight(audits(auditDirectory(this.home), now), now);
  }
  async listen() {
    if (this.speaking) throw Error('Voice already in use');
    const state = this.state(),
      { tasks } = state,
      now = this.clock();
    const warning = incompleteImports(state, now);
    const text = [
      spoken(tasks, now, workload(tasks, now).reviews),
      warning && warning + '.',
      this.overnight(now),
    ]
      .filter(Boolean)
      .join(' ');
    this.speaking = true;
    try {
      return await synthesize(this.dir, text);
    } finally {
      this.speaking = false;
    }
  }
  get heartbeat() {
    return this.beat;
  }
  get health() {
    const elapsed = this.monotonic();
    const ageMs = this.lastTick ? Math.max(0, Math.floor(elapsed - this.lastTick)) : null;
    return { ok: freshBeat(this.lastTick, elapsed), beat: this.beat, ageMs };
  }
  needsPair() {
    return this.state().protected || Object.values(this.vault.status()).some(Boolean);
  }
  protect() {
    this.transaction((s) => {
      s.protected = true;
    });
  }
  view(paired = false): AgendaView {
    const state = this.state();
    const { tasks, history, jobs, alertChat, verifiedChat, previous } = state;
    const advice = jobs.plan;
    const health = this.health;
    if (advice.result) {
      const at = this.clock();
      if (advice.error || advice.planBasis !== planBasis(state, at)) {
        delete advice.result;
        advice.error ??= changedPlan;
      }
    }
    // The durable intent survives a crash. Only the dispatching worker can report live progress.
    for (const feed of feeds) {
      const job = jobs[feed];
      if (!job.replyId) continue;
      job.replyStatus = this.active.has(job.replyId) ? 'Reply pending confirmation' : unconfirmed;
      delete job.replyId;
    }
    const latest = this.db
      .prepare(
        'SELECT at,count(*) AS count,receipt FROM alerts WHERE batch=(SELECT batch FROM alerts ORDER BY rowid DESC LIMIT 1) GROUP BY batch,at,receipt',
      )
      .get() as AgendaView['alerts']['latest'];
    return {
      tasks,
      history,
      jobs,
      beat: health.ok && health.ageMs !== null ? this.clock() - health.ageMs : 0,
      model: !!process.env.GEMINI_API_KEY,
      connected: this.vault.status(),
      olderGmail: paired && !!previous.gmail?.cursor,
      desktopSaved: paired && this.vault.desktopSaved,
      alerts: { verified: !!verifiedChat, enabled: !!alertChat, latest: latest && { ...latest } },
      vault: this.vault.available,
      paired,
    };
  }
  disconnect(feed: Feed) {
    this.transaction((s) => {
      const lease = s.jobs[feed].lease;
      if (lease) this.active.get(lease.id)?.abort();
      this.vault.disconnect(feed);
      reviseAgenda(s);
      for (const kind of ['plan', 'brief'] as const) {
        const job = s.jobs[kind];
        if (!job.awaitingImportsUntil) continue;
        cancelWait(job);
        job.error = 'Follow-up cancelled after disconnect. Run manually when ready.';
        log(s, { kind, at: this.clock(), detail: job.error });
      }
      if (feed === 'telegram') {
        delete s.alertChat;
        delete s.verifiedChat;
      }
      if (feed === 'slack') this.db.exec('DELETE FROM slackPages');
      delete s.previous[feed];
      s.jobs[feed] = routine(this.clock(), s.jobs[feed].period);
    });
  }
  async apply(raw: unknown) {
    const c = command.parse(raw);
    if (c.action === 'schedule') {
      return this.transaction((s) => {
        const j = s.jobs[c.job],
          now = this.clock();
        if (j.lease && j.lease.until > now) throw Error('Already working');
        cancelWait(j);
        j.schedule = { time: c.time, weekdays: c.weekdays };
        j.next = nextDaily(now, j.schedule);
      });
    }
    if (c.action === 'contractAccess') {
      if (c.digest && c.digest !== target().digest) throw Error('Changed contract');
      return this.transaction((s) => {
        const j = s.jobs[c.feed];
        if (c.digest) {
          if (
            !j.repliesSince ||
            j.lease ||
            (j.replyId && this.active.has(j.replyId)) ||
            !this.vault.status()[c.feed] ||
            !s.previous[c.feed]
          )
            throw Error('Enable replies first');
          j.contractAccess = { digest: c.digest, since: this.clock() };
        } else {
          delete j.contractAccess;
          if (j.replyId) {
            delete j.replyId;
            j.replyStatus = unconfirmed;
          }
        }
      });
    }
    if (c.action === 'replies')
      return this.transaction((s) => {
        const j = s.jobs[c.feed];
        if (c.enable) {
          if (j.lease || !s.previous[c.feed] || !this.vault.status()[c.feed]) throw Error('Import first');
          j.repliesSince ??= this.clock();
        } else {
          delete j.repliesSince;
          delete j.contractAccess;
          delete j.replyStatus;
          delete j.replyId;
        }
      });
    if (c.action === 'alerts') {
      return this.transaction((s) => {
        if (!c.enable) {
          delete s.alertChat;
          return;
        }
        if (!s.verifiedChat || s.previous.telegram?.bound !== s.verifiedChat || !this.vault.status().telegram)
          throw Error('Verify chat first');
        s.alertChat = s.verifiedChat;
      });
    }
    if (c.action !== 'routine') return this.transaction((s) => changeTask(s, c, this.clock()));
    const kind = c.job;
    if (c.op === 'run') return this.run(kind, true);
    this.transaction((s) => {
      const j = s.jobs[kind];
      if (c.op === 'pause') {
        cancelWait(j);
        j.enabled = false;
        if (j.lease) {
          j.lease.cancelled = true;
          this.active.get(j.lease.id)?.abort();
        }
        return;
      }
      if (j.enabled) return;
      if (kind === 'plan' && !process.env.GEMINI_API_KEY) throw Error('Missing model');
      if (kind === 'telegram' && !s.verifiedChat) throw new InboxFault('waiting');
      if (kind === 'check') s.digest = target().digest;
      if (feeds.some((f) => f === kind) && !this.vault.status()[kind as Feed]) throw Error('Connect first');
      j.enabled = true;
      j.failures = 0;
      j.next =
        j.period === 1440 ? nextDaily(this.clock(), j.schedule) : Math.max(j.retryAt ?? 0, this.clock());
    });
  }
  private claim(kind: Job, manual: boolean, checking = false) {
    return this.transaction((s) => {
      const j = s.jobs[kind],
        now = this.clock();
      if (j.retryAt && j.retryAt > now) {
        if (manual && kind === 'plan') throw new PlanLimit(j.retryAt);
        if (manual) throw new InboxFault('temporary', j.retryAt - now);
        return;
      }
      if (!manual && (!j.enabled || (now < j.next && !dailyReady(s, kind, now)))) return;
      if (j.lease && j.lease.until > now) {
        if (manual) throw Error('Already working');
        return;
      }
      // A second scheduler may wake while the first is still fetching its inbox pages.
      if (
        !manual &&
        (kind === 'brief' || kind === 'plan') &&
        feeds.some((feed) => importing(s.jobs[feed], now))
      )
        return;
      if (j.lease && !j.lease.cancelled && kind === 'plan') {
        // An ambiguous request blocks its own occurrence, never a later scheduled one.
        const started = j.lease.started ?? j.lease.until - leaseLength;
        delete j.lease;
        j.error = 'Plan interrupted. Run it again when ready.';
        log(s, { kind, at: now, detail: j.error });
        const next = nextDaily(started, j.schedule);
        if (!j.enabled || next > now) {
          j.next = nextDaily(now, j.schedule);
          return;
        }
      }
      // A stale appointment must not spend today's model call before its scheduled time.
      if (!manual && j.period === 1440 && j.next <= now && beforeDailySlot(now, j.schedule)) {
        delete j.lease;
        cancelWait(j);
        j.next = nextDaily(now, j.schedule);
        return;
      }
      const origin = kind === 'brief' ? briefOrigin(j, manual, now) : undefined;
      if (kind === 'plan' || kind === 'brief') {
        if (manual) cancelWait(j);
        else if (waitForInboxes(s, kind, now)) return;
        // Preserve a due marker until settlement so a crash during a deferred
        // claim still enters the existing interrupted-work recovery path.
        if (!manual) j.next = Math.min(j.next, now);
      }
      j.lease = {
        briefOrigin: origin,
        id: randomUUID(),
        started: now,
        until: now + leaseLength,
        checking: checking || undefined,
      };
      if (kind === 'check' && !j.enabled) s.digest = target().digest;
      return { s, id: j.lease.id };
    });
  }
  private async execute(kind: Job, s: State, signal: AbortSignal, older: boolean): Promise<Result> {
    if (kind === 'check') {
      const result = contractCheck(this.dir, s.digest);
      return { detail: result.source + ' · ' + result.summary };
    }
    if (kind === 'brief' || kind === 'plan') {
      const at = this.clock();
      const counts = workload(s.tasks, at);
      if (kind === 'plan')
        return {
          basis: planBasis(s, at, counts),
          detail: [incompleteImports(s, at), await this.planner(counts, signal)].filter(Boolean).join('. '),
        };
      const { open, due, priority, reviews } = counts;
      const detail = [
        open + (open === 1 ? ' open task' : ' open tasks'),
        due + ' due',
        priority + (priority === 1 ? ' priority' : ' priorities'),
        reviews + (reviews === 1 ? ' patch' : ' patches') + ' awaiting a decision',
      ].join(' · ');
      return { detail: [detail, incompleteImports(s, at), this.overnight(at)].filter(Boolean).join('. ') };
    }
    const mail =
      kind === 'gmail'
        ? { older, known: (hash: string) => !!this.db.prepare('SELECT 1 FROM seen WHERE id=?').get(hash) }
        : undefined;
    const batch = await this.vault.poll(kind, s.previous[kind], signal, mail);
    const previous = s.previous.gmail;
    if (kind === 'gmail' && previous?.bound === batch.bound) {
      if (older) batch.recentDigest = previous.recentDigest;
      // An old cursor can skip stars displaced by a burst while the worker slept.
      else if (
        batch.recentDigest &&
        batch.recentDigest === previous.recentDigest &&
        previous.cursor &&
        batch.cursor
      )
        batch.cursor = previous.cursor;
    }
    return { detail: '', batch };
  }
  private settle(kind: Job, id: string, result?: Result, error?: unknown, older = false) {
    if (this.stopped) return;
    return this.transaction((s) => {
      const j = s.jobs[kind],
        at = this.clock();
      if (j.lease?.id !== id) return;
      const lease = j.lease;
      delete j.lease;
      if (lease.cancelled) return;
      keepCooldown(j, at, error instanceof InboxFault ? error.retryMs : 0);
      delete j.check;
      // Older pages are manual. Keep their retries separate from the recent-mail schedule.
      if (older && error instanceof InboxFault && (error.kind === 'page' || error.kind === 'temporary')) {
        if (error.kind === 'page') delete s.previous.gmail;
        j.error =
          error.kind === 'page' ? error.message : 'Older stars unavailable. Try the same page again later.';
        log(s, { kind, at, detail: j.error });
        return;
      }
      if (error instanceof InboxFault) {
        const temporary = error.kind === 'temporary';
        if (!temporary) j.enabled = false;
        if (error.kind !== 'waiting') j.failures++;
        const delay = minute * Math.min(60, j.period * 2 ** Math.min(5, Math.max(0, j.failures - 1)));
        j.next = at + Math.max(delay, error.retryMs);
        const detail = error.message;
        if (j.error !== detail) log(s, { kind, at, detail });
        j.error = detail;
        return;
      }
      if (error instanceof AgendaFull) {
        j.enabled = false;
        j.error = error.message;
        log(s, { kind, at, detail: error.message });
        return;
      }
      if (!result && kind === 'plan' && error instanceof Error) {
        const retry = quotaRetryAt(error.message, at);
        if (retry) {
          keepCooldown(j, at, retry - at);
          j.next = nextDaily(at, j.schedule);
          j.error = new PlanLimit(j.retryAt!).message;
          log(s, { kind, at, detail: j.error });
          return;
        }
      }
      if (!result) {
        j.failures++;
        const reason =
          kind === 'check'
            ? 'Check the authorized files and sandbox. Re-enable after changes.'
            : kind === 'plan'
              ? 'Plan unavailable. Check the model connection or try again for a valid recommendation.'
              : 'Sync failed. Check account access, permissions and rate limits.';
        j.error = reason;
        if (kind === 'check' || j.failures >= 4) j.enabled = false;
        j.next =
          kind === 'plan'
            ? nextDaily(at, j.schedule)
            : at + minute * Math.min(60, j.period * 2 ** Math.min(j.failures - 1, 5));
        log(s, { kind, at, detail: reason });
        return;
      }
      const { detail, reply } = result.batch
        ? this.saveBatch(s, kind as Feed, result.batch, at, id)
        : { detail: result.detail, reply: undefined };
      if (kind === 'plan') {
        if (result.basis !== planBasis(s, at)) {
          delete j.result;
          delete j.planBasis;
          j.error = changedPlan;
          j.failures = 0;
          j.next = nextDaily(at, j.schedule);
          log(s, { kind, at, detail: changedPlan });
          return;
        }
        j.planBasis = result.basis;
      }
      if (kind === 'brief') saveBriefTiming(j, lease, at);
      j.result = detail;
      j.finished = at;
      j.failures = 0;
      delete j.error;
      if (!older) j.next = j.period === 1440 ? nextDaily(at, j.schedule) : at + j.period * minute;
      log(s, { kind, at, detail });
      return reply;
    });
  }
  private chatTasks(s: State, bound: string) {
    const ids = new Set(
      this.db
        .prepare('SELECT task FROM dmTasks WHERE bound=?')
        .all(bound)
        .map((r) => r.task),
    );
    return s.tasks.filter((t) => ids.has(t.id));
  }
  // Only one Slack DM can be connected. Queue changes and the cursor commit with the task edits.
  private slackWindow(batch: NonNullable<Result['batch']>) {
    if (batch.more) {
      if (batch.items.length)
        this.db.prepare('INSERT INTO slackPages(items) VALUES (?)').run(JSON.stringify(batch.items));
      return;
    }
    // Read newest row first (oldest messages), bounding work even after a long outage.
    const pages = this.db.prepare('SELECT id,items FROM slackPages ORDER BY id DESC LIMIT 6').all();
    const remove = this.db.prepare('DELETE FROM slackPages WHERE id=?');
    for (const page of pages.slice(0, 5)) {
      batch.items.push(...JSON.parse(String(page.items)));
      remove.run(page.id);
    }
    return pages.length > 5;
  }
  private saveBatch(s: State, kind: Feed, batch: NonNullable<Result['batch']>, at: number, id: string) {
    const j = s.jobs[kind];
    const { cursor, bound, items } = batch;
    let count = 0;
    const previous = s.previous[kind];
    if (previous?.bound !== bound) {
      if (kind === 'slack') this.db.exec('DELETE FROM slackPages');
      delete j.repliesSince;
      delete j.contractAccess;
      delete j.replyId;
      delete j.replyStatus;
    }
    const draining = kind === 'slack' ? this.slackWindow(batch) : !!batch.more;
    // A finished Slack window covers only messages up to its original high timestamp.
    // Wait for a fresh read above that boundary before releasing a scheduled plan.
    const refreshPending =
      kind === 'slack' && previous?.bound === bound && previous.draining !== false && draining === false;
    s.previous[kind] = {
      cursor,
      bound,
      draining,
      refreshPending: refreshPending || undefined,
      recentDigest: batch.recentDigest,
    };
    if (draining === undefined)
      return { detail: 'Catching up. Waiting for earlier Slack messages.', reply: undefined };
    const chat =
      j.repliesSince && kind !== 'gmail'
        ? new ChatBatch(this.chatTasks(s, bound), j.repliesSince, kind === 'telegram')
        : undefined;
    const link = this.db.prepare('INSERT INTO dmTasks VALUES (?,?)');
    const remember = this.db.prepare('INSERT OR IGNORE INTO seen VALUES (?)');
    for (const item of items) {
      if (item.text && remember.run(item.id).changes) {
        const draft = chat
          ? chat.accept(item, (task, op) =>
              changeTask(s, { action: 'task', op, id: task.id, version: task.version }, at),
            )
          : { title: item.text };
        if (!draft) continue;
        const task = append(s, { source: kind, title: draft.title }, at);
        if (draft.due) task.due = draft.due;
        if ('repeat' in draft && draft.repeat) task.repeat = draft.repeat;
        chat?.added(task);
        if (kind !== 'gmail') link.run(task.id, bound);
        count++;
      }
    }
    checkCapacity(s, 0);
    const reply = chat?.summary(at, count, draining || refreshPending);
    if (reply) {
      j.replyId = id;
      j.replyStatus = unconfirmed;
    }
    if (kind === 'telegram') {
      if (s.verifiedChat !== bound) {
        delete s.alertChat;
        delete s.verifiedChat;
      }
      if (items.some((m) => m.text)) s.verifiedChat = bound;
    }
    let detail = count + ' new ' + (count === 1 ? 'task' : 'tasks');
    if (kind === 'gmail' && cursor) detail += ' · More starred mail available';
    if (refreshPending) detail += ' · Checking for newer messages on the next sync.';
    if (draining) {
      detail +=
        kind === 'slack' ? ' · More Slack messages queued' : ' · Full page. More messages may be waiting.';
    }
    return { detail, reply };
  }
  private chatCheck(feed: Bot, sent: number) {
    const access = this.state().jobs[feed].contractAccess,
      now = this.clock();
    if (!access) return 'Local checks are off for this DM. See Connections.';
    if (!(sent > access.since && sent <= now && now - sent <= 15 * minute))
      return 'Check request expired. Send a new command.';
    let result: string;
    try {
      result = 'Local check. ' + contractCheck(this.dir, access.digest).summary + '.';
    } catch {
      result = 'Check unavailable. Review the source and sandbox in Raisha.';
    }
    this.transaction((s) => log(s, { kind: feed, at: this.clock(), detail: result }));
    return result;
  }
  private async respond(feed: Bot, bound: string, id: string, reply: Reply) {
    const current = () => !this.stopped && this.state().jobs[feed].replyId === id;
    const permitted = () => {
      if (this.stopped) return false;
      const job = this.state().jobs[feed];
      return job.replyId === id && (job.retryAt ?? 0) <= this.clock();
    };
    let retryMs = 0;
    let status = unconfirmed;
    try {
      if (reply.checkSent !== undefined && current()) {
        const result = this.chatCheck(feed, reply.checkSent);
        reply.speech = [result, reply.speech].filter(Boolean).join(' ');
        reply.text = [result, reply.text].filter(Boolean).join('\n').slice(0, 1000);
      }
      const audio = reply.example
        ? await recordedExample(reply.example)
        : reply.voice
          ? await synthesize(this.dir, reply.speech)
          : undefined;
      await this.vault.reply(feed, bound, reply.text, audio, permitted);
      status = audio ? 'Voice briefing confirmed' : 'DM reply confirmed';
    } catch (error) {
      if (error instanceof InboxFault && error.retryMs) {
        retryMs = error.retryMs;
        status += ' Provider requested a wait.';
      } else if (feed === 'slack') status += ' Check chat:write and files:write.';
    }
    if (!this.stopped)
      this.transaction((s) => {
        if (s.previous[feed]?.bound !== bound) return;
        keepCooldown(s.jobs[feed], this.clock(), retryMs);
        if (s.jobs[feed].replyId !== id) return;
        delete s.jobs[feed].replyId;
        s.jobs[feed].replyStatus = status;
        log(s, { kind: feed, at: this.clock(), detail: status });
      });
  }
  startCheck(kind: Feed) {
    if (!this.vault.status()[kind]) throw Error('Connect first');
    const claimed = this.claim(kind, true, true);
    if (claimed)
      void this.checkAccount(kind, claimed.id).catch(() =>
        console.warn('Could not save the connection check.'),
      );
  }
  private async checkAccount(kind: Feed, id: string) {
    const controller = new AbortController();
    this.active.set(id, controller);
    let failure: InboxFault | undefined;
    try {
      await this.vault.verify(kind, controller.signal);
    } catch (error) {
      failure = error instanceof InboxFault ? error : new InboxFault('configuration');
    } finally {
      this.active.delete(id);
    }
    if (this.stopped) return;
    // Preserve the import cursor, schedule and last import outcome.
    this.transaction((s) => {
      const j = s.jobs[kind];
      if (j.lease?.id !== id) return;
      const cancelled = j.lease.cancelled;
      delete j.lease;
      if (cancelled) return;
      const at = this.clock();
      j.check = { at, error: failure?.message };
      keepCooldown(j, at, failure?.retryMs);
    });
  }
  startImport(kind: Feed, older = false) {
    if (older && (kind !== 'gmail' || !this.state().previous.gmail?.cursor)) throw new InboxFault('page');
    if (!this.vault.status()[kind]) throw Error('Connect first');
    const claimed = this.claim(kind, true);
    if (claimed)
      void this.runClaimed(kind, claimed, older).catch(() =>
        console.warn('Could not save the inbox result.'),
      );
  }
  private async run(kind: Job, manual = false) {
    const claimed = this.claim(kind, manual);
    if (claimed) await this.runClaimed(kind, claimed);
  }
  private async runClaimed(kind: Job, claimed: { s: State; id: string }, older = false) {
    const controller = new AbortController();
    this.active.set(claimed.id, controller);
    try {
      const result = await this.execute(kind, claimed.s, controller.signal, older);
      const reply = this.settle(kind, claimed.id, result, undefined, older);
      if (reply && result.batch) await this.respond(kind as Bot, result.batch.bound, claimed.id, reply);
    } catch (error) {
      this.settle(kind, claimed.id, undefined, error, older);
    } finally {
      this.active.delete(claimed.id);
    }
  }
  private async reminders(now: number, snapshot: State) {
    const due = (t: Task) => !t.archived && !t.completed && !t.notified && t.due !== null && t.due <= now;
    if (!snapshot.tasks.some(due)) return;
    // Persist the occurrence before dispatch. A lost response must never trigger another message.
    const batch = randomUUID();
    const { bound, count } = this.transaction((s) => {
      // A different scheduler can still be importing a completion or snooze.
      if (feeds.some((feed) => s.jobs[feed].repliesSince && importing(s.jobs[feed], now)))
        return { bound: undefined, count: 0 };
      const bound = s.alertChat;
      if (bound && (s.jobs.telegram.retryAt ?? 0) > now) return { bound, count: 0 };
      const insert = this.db.prepare('INSERT OR IGNORE INTO alerts(task,due,batch,at) VALUES(?,?,?,?)');
      let count = 0;
      for (const t of s.tasks.filter(due)) {
        t.notified = true;
        log(s, { kind: 'task', at: now, task: t.id, detail: 'Reminder due' });
        if (bound && insert.run(t.id, t.due, batch, now).changes) count++;
      }
      return { bound, count };
    });
    if (!bound || !count) return;
    let retryMs = 0;
    const receipt = await this.vault.notify(bound, count).catch((error) => {
      if (error instanceof InboxFault) retryMs = error.retryMs;
      return null;
    });
    if (this.stopped) return;
    this.transaction((s) => {
      if (s.previous.telegram?.bound === bound) keepCooldown(s.jobs.telegram, this.clock(), retryMs);
      if (receipt) this.db.prepare('UPDATE alerts SET receipt=? WHERE batch=?').run(receipt, batch);
      else if (s.alertChat === bound) delete s.alertChat;
      log(s, {
        kind: 'telegram',
        at: this.clock(),
        detail: receipt
          ? 'Telegram confirmed ' + count + (count === 1 ? ' reminder' : ' reminders')
          : 'Delivery uncertain. Check Telegram. Alerts paused.',
      });
    });
  }
  async tick() {
    if (this.stopped) return;
    const now = this.clock();
    const started = this.monotonic();
    const snapshot = this.state();
    const due = (kind: Job) => {
      const job = snapshot.jobs[kind];
      return job.enabled && job.next <= now && (job.retryAt ?? 0) <= now && (job.lease?.until ?? 0) <= now;
    };
    const daily = () => {
      const waiting = snapshot.jobs.brief.awaitingImportsUntil || snapshot.jobs.plan.awaitingImportsUntil;
      const current = waiting ? this.state() : snapshot,
        at = this.clock();
      return Promise.all(
        (['brief', 'plan'] as const)
          .filter((kind) => due(kind) || (current.jobs[kind].enabled && dailyReady(current, kind, at)))
          .map((kind) => this.run(kind)),
      );
    };
    const commands: Promise<void>[] = [];
    const imports = feeds.filter(due).map((feed) => {
      const read = this.run(feed);
      if (snapshot.jobs[feed].repliesSince) commands.push(read);
      return read;
    });
    const reminders = commands.length
      ? Promise.all(commands).then(() =>
          this.stopped ? undefined : this.reminders(this.clock(), this.state()),
        )
      : this.reminders(now, snapshot);
    await Promise.all([
      reminders,
      due('check') ? this.run('check') : undefined,
      imports.length ? Promise.all(imports).then(() => (this.stopped ? undefined : daily())) : daily(),
    ]);
    // Keep the wall timestamp for display. A clock correction must neither
    // freeze watchdog progress nor let a late, older tick renew it.
    if (!this.stopped && started > this.lastTick) {
      this.lastTick = started;
      this.beat = now;
    }
  }
  start(onProgress?: (beat: number, now: number) => Promise<void>) {
    if (this.timer) return;
    const pulse = () =>
      void this.tick()
        .then(() => {
          if (!this.stopped) return onProgress?.(this.lastTick, this.monotonic());
        })
        .catch(() => console.warn('Agenda unavailable. Retrying.'));
    this.timer = setInterval(pulse, 10000);
    this.timer.unref();
    pulse();
  }
  close() {
    this.stopped = true;
    for (const controller of this.active.values()) controller.abort();
    clearInterval(this.timer);
    this.db.close();
  }
}
