import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  CheckCircle2,
  Circle,
  Clock3,
  Ellipsis,
  FileUp,
  CalendarDays,
  Volume2,
  RefreshCw,
  Star,
  Sunrise,
  ListChecks,
  CloudOff,
} from 'lucide-react';
import type { Workspace } from './workspace.ts';
import { briefingLabel, names, type SlackMatch, type AgendaView, type Task } from './agenda-types.ts';
import { calendar } from './calendar.ts';
import { overnight } from './morning.ts';
import { nextRunAt, nextRunLabel, routineTime } from './time.ts';
import { focus } from './focus.ts';
import Player from './Player.tsx';
import { GoalDraft } from './GoalDraft.tsx';
import { TaskComposer } from './TaskComposer.tsx';
import { Routines } from './Routines.tsx';
import { InboxSources, Unlock } from './InboxSources.tsx';
import { Dawn } from './Dawn.tsx';
import { label } from './evidence.ts';
import './day.css';

const localTime = (value: number) =>
  new Date(value).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
type Request = (data: object) => Promise<boolean>;
type Props = { view: AgendaView; submit: Request; busy: boolean };
const filters = ['Open', 'Due', 'Starred', 'Completed', 'Archive'] as const;
function Row({ task: t, submit, busy }: { task: Task; submit: Request; busy: boolean }) {
  const [edit, show] = useState(false);
  const [options, more] = useState(false);
  const act = (op: string) => submit({ action: 'task', op, id: t.id, version: t.version });
  if (edit)
    return (
      <li>
        <TaskComposer task={t} submit={submit} cancel={() => show(false)} />
      </li>
    );
  return (
    <li className="day-item">
      <div className="day-row">
        <button
          type="button"
          className="day-check"
          disabled={busy || t.archived}
          aria-label={(t.completed ? 'Reopen ' : 'Complete ') + t.title}
          onClick={() => act(t.completed ? 'reopen' : 'complete')}
        >
          {t.completed ? <CheckCircle2 /> : <Circle />}
        </button>
        <div className="day-what">
          <button
            type="button"
            disabled={t.archived}
            className={t.completed ? 'done' : ''}
            onClick={() => show(true)}
          >
            {t.title}
          </button>
          {t.note && <p>{t.note}</p>}
          <div className="day-meta">
            {t.source !== 'local' && <span>{t.source === 'import' ? 'Imported' : names[t.source]}</span>}
            {t.due !== null && !t.completed && (
              <span className={t.due <= Date.now() ? 'past' : ''}>
                {t.due <= Date.now() ? 'Due · ' : ''}
                {localTime(t.due)} IST
              </span>
            )}
            {t.repeat !== 'once' && <span>Repeats {t.repeat}</span>}
            {t.scheduledDue !== undefined && <span>Original slot · {localTime(t.scheduledDue)} IST</span>}
            {t.completed && <span>Completed {localTime(t.completed)}</span>}
          </div>
        </div>
        {t.archived ? (
          <button type="button" disabled={busy} onClick={() => act('restore')}>
            <ArchiveRestore />
            Restore
          </button>
        ) : (
          <>
            <button
              type="button"
              aria-label="Star task"
              aria-pressed={t.starred}
              className="day-star"
              disabled={busy}
              onClick={() => act('star')}
            >
              <Star />
            </button>
            <button
              type="button"
              aria-label="Task options"
              aria-expanded={options}
              onClick={() => more(!options)}
            >
              <Ellipsis />
            </button>
          </>
        )}
      </div>
      {options && !t.archived && (
        <div className="routine-actions">
          {!t.completed && (
            <>
              <button type="button" disabled={busy} onClick={() => act('snooze')}>
                <Clock3 />
                In an hour
              </button>
              <button type="button" disabled={busy} onClick={() => act('tomorrow')}>
                Tomorrow at 8
              </button>
            </>
          )}
          <button type="button" onClick={() => show(true)}>
            Edit task
          </button>
          <button type="button" disabled={busy} onClick={() => act('archive')}>
            <Archive />
            Archive
          </button>
        </div>
      )}
    </li>
  );
}
function Tasks({ view, submit, busy }: Props) {
  const [filter, pick] = useState<(typeof filters)[number]>('Open');
  const [search, query] = useState('');
  const [importing, show] = useState(false);
  const [planning, draft] = useState(false);
  const [text, setText] = useState('');
  const visible = view.tasks
    .filter((t) => {
      if (![t.title, t.note, t.source].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
        return false;
      if (filter === 'Archive') return t.archived;
      if (t.archived) return false;
      if (filter === 'Completed') return !!t.completed;
      return (
        !t.completed &&
        (filter === 'Open' ||
          (filter === 'Starred' && t.starred) ||
          (filter === 'Due' && t.due !== null && t.due <= Date.now()))
      );
    })
    .sort((a, b) => Number(b.starred) - Number(a.starred) || (a.due ?? Infinity) - (b.due ?? Infinity));
  function reset() {
    pick('Open');
    query('');
  }
  return (
    <section className="day-tasks">
      <div className="split task-actions">
        <h2>My tasks</h2>
        {view.model && !importing && !planning && (
          <button type="button" className="text" onClick={() => draft(true)}>
            Break down a goal
          </button>
        )}
        {!planning && (
          <button type="button" aria-expanded={importing} onClick={() => show(!importing)}>
            <FileUp />
            {importing ? 'Close import' : 'Import list'}
          </button>
        )}
      </div>
      {planning ? (
        <GoalDraft
          close={() => draft(false)}
          submit={async (data) => {
            const ok = await submit(data);
            if (ok) reset();
            return ok;
          }}
          busy={busy}
        />
      ) : importing ? (
        <form
          className="day-import"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await submit({ action: 'import', text })) {
              setText('');
              show(false);
              reset();
            }
          }}
        >
          <label>
            Paste a list, Markdown checklist or JSON array of titles
            <textarea
              rows={5}
              value={text}
              onChange={(e) => setText(e.target.value)}
              required
              maxLength={32000}
            />
          </label>
          <small>Up to 100 titles. Completed boxes and existing open titles are skipped.</small>
          <button type="submit" className="primary" disabled={busy || !text.trim()}>
            Import tasks
          </button>
        </form>
      ) : (
        <TaskComposer
          submit={async (data) => {
            const success = await submit(data);
            if (success) reset();
            return success;
          }}
        />
      )}
      <div className="day-filters">
        {filters.map((f) => (
          <button type="button" key={f} aria-pressed={filter === f} onClick={() => pick(f)}>
            {f}
          </button>
        ))}
      </div>
      {(view.tasks.length > 3 || search) && (
        <input
          type="search"
          placeholder="Search tasks and notes"
          aria-label="Search tasks and notes"
          value={search}
          onChange={(e) => query(e.target.value)}
        />
      )}
      {visible.length ? (
        <ul>
          {visible.map((t) => (
            <Row key={t.id} task={t} busy={busy} submit={submit} />
          ))}
        </ul>
      ) : (
        <div className="day-empty">
          <ListChecks />
          <span>
            {view.tasks.length ? 'No matching tasks.' : 'Add a reminder above, or bring in a list.'}
          </span>
        </div>
      )}
    </section>
  );
}
function Activity({ view, summary = false }: { view: AgendaView; summary?: boolean }) {
  const recent = !summary
    ? view.history
    : view.history.filter(
        (e) =>
          !(e.kind === 'plan' && e.at === view.jobs.plan.finished) &&
          !(e.kind === 'brief' && e.at === view.jobs.brief.finished),
      );
  return (
    <section className="day-log">
      <h2>Recent activity</h2>
      {!recent.length && <p>Completed tasks, reminders and routine results will appear here.</p>}
      {recent.slice(0, 12).map((e, i) => (
        <div key={e.at + '-' + i}>
          <small>
            {localTime(e.at)} IST · {e.kind === 'task' ? 'Task' : names[e.kind]}
          </small>
          <p>
            {e.detail}
            {e.task && ' · ' + (view.tasks.find((t) => t.id === e.task)?.title ?? 'Task')}
          </p>
        </div>
      ))}
    </section>
  );
}
function exportDates(tasks: Task[]) {
  const url = URL.createObjectURL(
    new Blob([calendar(tasks, Date.now())], { type: 'text/calendar;charset=utf-8' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'raisha.ics';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
function Today({ d, go, ...props }: Props & { d: Workspace; go: (path: string) => void }) {
  const { view, submit, busy } = props;
  const audits = d.audits.filter((a) => a.status === 'running').length;
  const reviews = d.shifts.filter(
    (s) =>
      !s.owner && !s.invalid && !d.meta[s.id].archived && s.patch && ['held', 'review'].includes(s.state),
  );
  const pending = view.tasks.filter((t) => !t.archived && !t.completed);
  const due = pending.filter((t) => t.due && t.due <= Date.now());
  const [audio, showAudio] = useState(false);
  const order = focus(pending, Date.now());
  const main = order[0]?.task;
  const dated = pending.filter((t) => t.due !== null);
  const report = overnight(d.audits, Date.now());
  const audioKey = JSON.stringify([
    report,
    reviews.length,
    pending.length,
    due.length,
    ...order.map((o) => [o.task.id, o.task.version]),
  ]);
  const date = new Date().toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
  const plan = view.jobs.plan;
  const clock = Date.now();
  const next = Object.entries(view.jobs)
    .map(([key, job]) => ({ key, job, at: nextRunAt(job, clock) ?? Infinity }))
    .filter(({ at }) => Number.isFinite(at))
    .sort((a, b) => a.at - b.at)[0];
  return (
    <>
      <div className="day-cover">
        <Dawn />
        <div>
          <span>
            <Sunrise />
            {date} · IST
          </span>
          <h1>
            {main
              ? main.title
              : reviews.length
                ? reviews.length +
                  (reviews.length === 1 ? ' patch needs a decision' : ' patches need a decision')
                : 'Your day with Raisha'}
          </h1>
          <p>
            {pending.length} open {pending.length === 1 ? 'task' : 'tasks'} · {due.length} due · {audits}{' '}
            {audits === 1 ? 'audit' : 'audits'} running
          </p>
        </div>
      </div>
      <div className="day-tools">
        {d.voice && (
          <button type="button" className="text" aria-expanded={audio} onClick={() => showAudio(!audio)}>
            <Volume2 />
            {audio ? 'Close audio' : 'Listen to my day'}
          </button>
        )}
        {!!dated.length && (
          <button type="button" className="text" onClick={() => exportDates(dated)}>
            <CalendarDays />
            Save calendar (.ics)
          </button>
        )}
      </div>
      {audio && (
        <section className="day-audio">
          <small>Local English voice · Includes your next task titles</small>
          <Player key={audioKey} id="agenda" />
        </section>
      )}
      <div className="day-columns">
        <div>
          <Tasks {...props} />
          {report && (
            <section>
              <h2>Overnight audit</h2>
              <p>{report}</p>
              <button type="button" className="text" onClick={() => go('audit')}>
                View measurements <ArrowUpRight />
              </button>
            </section>
          )}
          <section className="day-reviews">
            <h2>Waiting for your review</h2>
            {!reviews.length && (
              <p>
                No pending patches.{' '}
                <button type="button" onClick={() => go('new')}>
                  Start a shift
                </button>
              </p>
            )}
            {reviews.map((s) => (
              <button type="button" key={s.id} onClick={() => go(s.id)}>
                <span>
                  <strong>{d.meta[s.id].name || label(s)}</strong>
                  <small>
                    {s.source} · {localTime(Date.parse(s.createdAt))} ·{' '}
                    {s.state === 'held' ? 'On hold' : 'Ready for review'}
                  </small>
                </span>
                <ArrowUpRight />
              </button>
            ))}
          </section>
        </div>
        <div className="day-side">
          <section>
            <h2>Focus plan</h2>
            {order.length > 0 && (
              <ol className="focus-list">
                {order.map(({ task, reason, minutes }) => (
                  <li key={task.id}>
                    <small>
                      {reason} · {minutes} min
                    </small>
                    <div>{task.title}</div>
                  </li>
                ))}
              </ol>
            )}
            {plan.result && (
              <>
                <small>{localTime(plan.finished!)} IST · Omega</small>
                <p>{plan.result}</p>
              </>
            )}
            {plan.error && <p className="routine-error">{plan.error}</p>}
            <p>
              {view.model
                ? 'Omega sends task and review counts to Gemini. Titles, notes and messages stay local.'
                : 'Set GEMINI_API_KEY to enable planning. Reminders work locally.'}
            </p>
            {view.model && (
              <button
                type="button"
                className="outlined"
                onClick={() => submit({ action: 'routine', job: 'plan', op: 'run' })}
                disabled={busy || !!(plan.lease && plan.lease.until > Date.now())}
              >
                {busy ? 'Working…' : plan.result ? 'Replan my day' : 'Plan my day'}
              </button>
            )}
          </section>
          <section>
            <h2>Next routine</h2>
            <p>
              {next
                ? names[next.key as keyof typeof names] + ' · ' + nextRunLabel(next.job, clock)
                : 'All routines are paused.'}
            </p>
            {view.jobs.brief.result && view.jobs.brief.finished && (
              <>
                <small>
                  {briefingLabel(view.jobs.brief.briefOrigin)} · {routineTime(view.jobs.brief.finished)}
                </small>
                <p>{view.jobs.brief.result}</p>
              </>
            )}
            <button type="button" className="text" onClick={() => go('routines')}>
              Manage routines <ArrowUpRight />
            </button>
          </section>
          <Activity view={view} summary />
        </div>
      </div>
    </>
  );
}
function GoogleNotice({ page }: { page: string }) {
  const reason = page.split('/')[2];
  const guidance: Record<string, string> = {
    mailbox: 'Use the same Gmail address in Raisha and Google.',
    configuration: 'Check the desktop OAuth client, callback and test user settings.',
    access: 'Check your desktop client, Gmail API access and Google test users.',
    consent: 'Consent was cancelled. Start again when ready.',
    temporary: 'Google is temporarily unavailable. Try again later.',
    grant: 'Offline metadata access is missing. Reconnect with the desktop client.',
  };
  return (
    <p role="alert">
      Google sign-in didn’t finish.{' '}
      {guidance[reason] ?? 'Start again in this browser and finish within ten minutes.'}
    </p>
  );
}
export function Daybook({
  page,
  d,
  go,
  healthy,
}: {
  page: string;
  d: Workspace;
  go: (path: string) => void;
  healthy: boolean;
}) {
  const [view, set] = useState<AgendaView>();
  const [refreshed, refreshTime] = useState(0);
  const [stale, setStale] = useState(false);
  const [busy, working] = useState(false);
  const [error, fail] = useState('');
  const [locked, lock] = useState(false);
  const [missingVault, setMissingVault] = useState(false);
  const active = useRef(false);
  const version = useRef(0);
  async function submit(body: object, reading = false, onMatch?: (match: SlackMatch) => void) {
    if (active.current) return false;
    const request = ++version.current;
    if (!reading) {
      active.current = true;
      working(true);
      fail('');
    }
    try {
      const response = await fetch('/api/agenda', {
        method: 'POST',
        ...(body && 'action' in body && body.action === 'read'
          ? { signal: AbortSignal.timeout(8000) }
          : {}),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => {
        throw new Error('Cannot reach the agenda. The response was unreadable.');
      });
      if (request !== version.current) return false;
      if (response.status === 401 || data.locked) {
        set(undefined);
        lock(true);
        setMissingVault(Boolean(data.missingVault));
        if (!reading && !data.locked) fail(data.error);
        return false;
      }
      if (!response.ok) throw Error(data.error || 'Could not update the agenda.');
      if (onMatch) {
        if (!data.found) throw Error('Could not identify a private conversation.');
        onMatch(data.found);
        return true;
      }
      if (data.url) {
        location.assign(data.url);
        return true;
      }
      if (reading) fail((prev) => (prev.startsWith('Cannot reach') ? '' : prev));
      refreshTime(Date.now());
      setStale(false);
      set(data);
      lock(false);
      return true;
    } catch (e) {
      if (request === version.current && body && 'action' in body && body.action === 'read') setStale(true);
      if (request === version.current)
        fail(
          e instanceof Error && !(e instanceof TypeError)
            ? e.message
            : 'Cannot reach the agent. Retry when the service is running.',
        );
      return false;
    } finally {
      if (!reading) {
        working(false);
        active.current = false;
      }
    }
  }
  useEffect(() => {
    const read = () => {
      if (!document.hidden) void submit({ action: 'read' }, true);
    };
    void submit({ action: 'read' }, true);
    const timer = setInterval(read, 10000);
    document.addEventListener('visibilitychange', read);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', read);
      version.current++;
    };
  }, []);
  useEffect(() => {
    if (!view || busy || !Object.values(view.jobs).some((j) => j.lease && j.lease.until > Date.now()))
      return;
    const poll = setTimeout(() => {
      if (!document.hidden) void submit({ action: 'read' }, true);
    }, 1250);
    return () => clearTimeout(poll);
  }, [view, busy]);
  const sources = page.startsWith('connections');
  const online = view && !stale && healthy;
  const latest =
    view &&
    Object.entries(view.jobs)
      .filter(([, job]) => job.finished)
      .sort((a, b) => (b[1].finished ?? 0) - (a[1].finished ?? 0))[0];
  return (
    <div className="daybook">
      {page === 'today' && (
        <a className="sample-link" href="?sample">
          View sample release review →
        </a>
      )}
      <div className="day-heading">
        <div className="day-tabs">
          {Object.entries({ today: 'Today', routines: 'Routines', connections: 'Connections' }).map(
            ([path, name]) => (
              <button
                type="button"
                key={path}
                aria-pressed={page === path || (sources && path === 'connections')}
                onClick={() => go(path)}
              >
                {name}
              </button>
            ),
          )}
        </div>
        {view && (
          <button
            type="button"
            disabled={busy}
            className="day-live"
            onClick={() => submit({ action: 'read' })}
          >
            {online ? <i className="dot" /> : <CloudOff />}
            {stale ? 'Stale · retry' : online ? 'Heartbeat current' : 'Check heartbeat'}
            <RefreshCw />
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      {view && (
        <details className="freshness">
          <summary>
            {stale ? 'Stale data · refresh failed · ' : ''}Last refreshed{' '}
            {new Date(refreshed).toLocaleTimeString()}
          </summary>
          <p>Worker heartbeat · {view.beat ? localTime(view.beat) : 'None recorded'}</p>
          <p>
            Latest completed job ·{' '}
            {latest
              ? names[latest[0] as keyof typeof names] + ' · ' + localTime(latest[1].finished!)
              : 'None recorded'}
          </p>
        </details>
      )}
      {locked && missingVault ? (
        <p role="alert">
          The private vault is unavailable. Restart Raisha with RAISHA_VAULT set to your original private
          directory.
        </p>
      ) : locked ? (
        <Unlock busy={busy} submit={submit} />
      ) : !view ? (
        error ? (
          <button type="button" className="outlined" onClick={() => submit({ action: 'read' })}>
            Retry
          </button>
        ) : (
          <p role="status">Opening agenda…</p>
        )
      ) : sources ? (
        <section className="day-narrow">
          <h1>Connections</h1>
          {page.startsWith('connections/failed') && !view.connected.gmail && <GoogleNotice page={page} />}
          <InboxSources {...{ view, busy, submit }} workspace={d} />
        </section>
      ) : page === 'routines' ? (
        <section className="day-narrow">
          <h1>Routines</h1>
          <p>
            The worker checks for due work every ten seconds while this computer is awake. You can close the
            browser.
          </p>
          <Routines {...{ view, busy, submit }} />
          <Activity view={view} />
        </section>
      ) : (
        <Today {...{ d, view, busy, submit, go }} />
      )}
    </div>
  );
}
