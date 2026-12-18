import { useState, useEffect } from 'react';
import { ArrowUpRight, Radio, MoonStar } from 'lucide-react';
import type { Workspace } from './workspace.ts';
import type { Shift } from './store.ts';
import { eventNames, belongs } from './Activity.tsx';
import { label } from './evidence.ts';
import sample from './sample-review.json';
export const destinations: Record<string, string> = {
  center: 'Command center',
  missions: 'Missions',
  agents: 'Agents',
  activity: 'Activity',
  reports: 'Morning reports',
};
type Health = { status: 'Idle' | 'Running' | 'Stalled' | 'Offline' | 'Reconnecting'; beat?: number };
export function heartbeat(ok: boolean, beat: number, active: boolean): Health {
  if (!Number.isFinite(beat) || beat <= 0) return { status: 'Stalled' };
  return { status: ok ? (active ? 'Running' : 'Idle') : 'Stalled', beat };
}
export function useHeartbeat(active: boolean) {
  const [health, set] = useState<Health>({ status: 'Reconnecting' });
  useEffect(() => {
    let closed = false,
      timer: number,
      controller: AbortController | undefined;
    async function poll() {
      controller = new AbortController();
      const deadline = setTimeout(() => controller?.abort(), 5000);
      try {
        const response = await fetch('/api/health', { cache: 'no-store', signal: controller.signal });
        if (!response.ok && response.status !== 503) throw Error();
        const data = await response.json();
        if (!closed) set(heartbeat(response.ok && data.ok === true, data.beat, active));
      } catch {
        if (!closed)
          set((prev) => ({
            ...prev,
            status:
              prev.status === 'Reconnecting' || prev.status === 'Offline' ? 'Offline' : 'Reconnecting',
          }));
      } finally {
        clearTimeout(deadline);
        if (!closed) timer = window.setTimeout(poll, 10000);
      }
    }
    void poll();
    return () => {
      closed = true;
      controller?.abort();
      clearTimeout(timer);
    };
  }, [active]);
  return health;
}
function time(at: string | number) {
  return new Date(at).toLocaleString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    day: 'numeric',
    month: 'short',
  });
}
function events(s: Shift, agents: boolean) {
  return s.events
    .filter((e) => !agents || belongs(e.step, 'agent') || e.step === 'intent')
    .map((e) => ({ ...e, id: s.id, source: s.source }));
}
export function Operations({
  d,
  page,
  matches,
  filter,
  health,
  stale,
}: {
  d: Workspace;
  page: string;
  matches: Shift[];
  filter: string;
  health: Health;
  stale: boolean;
}) {
  const history = page === 'agents' || page === 'activity';
  const reports = page === 'reports';
  const inbox = page === 'missions';
  const visible = d.shifts.filter((s) => !d.meta[s.id]?.archived);
  const open = visible.filter(
    (s) => d.active.includes(s.id) || s.state === 'paused' || (s.state === 'held' && !s.owner),
  );
  const focus = open.find((s) => d.active.includes(s.id)) ?? open[0] ?? visible[0];
  const items = reports
    ? visible.filter((s) => s.review && !s.invalid && s.decision)
    : inbox
      ? matches
      : open;
  const audit = d.audits.find((a) => a.status === 'running') ?? d.audits[0];
  const lines = history
    ? visible
        .flatMap((s) => events(s, page === 'agents'))
        .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
        .slice(0, 60)
    : [];
  const example = sample.shift;
  return (
    <section className="ops">
      <div className="ops-head">
        <span>
          <MoonStar /> {destinations[page]}
        </span>
        <span>
          <Radio /> {stale ? 'Stale mission data' : health.status} ·{' '}
          {health.beat ? 'Heartbeat ' + time(health.beat) : 'Awaiting heartbeat'}
        </span>
      </div>
      {page === 'center' && (
        <>
          <article className="ops-focus">
            <small>
              {focus ? 'Mission · ' + focus.source : 'Recorded sample · ' + example.revision.slice(0, 7)}
            </small>
            <h1>
              {focus
                ? focus.invalid
                  ? 'Evidence changed'
                  : focus.decision || focus.failure || label(focus)
                : '1,800 min observed → 30 min expected'}
            </h1>
            <p>
              {focus
                ? focus.state +
                  ' · Last recorded step · ' +
                  (eventNames[focus.events.at(-1)?.step ?? ''] ?? focus.events.at(-1)?.step ?? 'Waiting')
                : 'On hold · 7/7 sample checks passed · patch quality check unverified'}
            </p>
            <div>
              {focus && (
                <a href={'#' + focus.id}>
                  Review mission <ArrowUpRight />
                </a>
              )}
              <a href="?sample">
                View sample release review <ArrowUpRight />
              </a>
            </div>
          </article>
          <div className="ops-trace">
            <h2>Overnight audit</h2>
            <a href="#audit">
              {audit ? audit.passes + '/29 batches · ' + audit.status : 'No run recorded'} <ArrowUpRight />
            </a>
          </div>
          {audit && (
            <p>
              {audit.session} · {audit.tested.toLocaleString()} inputs · {audit.candidateMisses} proposal
              failures
            </p>
          )}
          <details>
            <summary>Execution limits and stop conditions</summary>
            <p>
              Tirion gets up to 10 model requests and 180 seconds per attempt. One correction requires
              explicit permission. Unknown repair outcomes stop for review. Cost and actual token counts are
              unavailable.
            </p>
          </details>
        </>
      )}
      <h2>
        {history
          ? 'Recorded handoffs'
          : inbox
            ? filter
            : reports
              ? 'Completed reviews'
              : 'Active and awaiting review'}
      </h2>
      {history
        ? lines.map((e, i) => (
            <a className="ops-row" key={e.id + i} href={'#' + e.id}>
              <b>{eventNames[e.step] ?? e.step}</b>
              <span>
                {e.source} · {time(e.at)}
              </span>
            </a>
          ))
        : items.map((s) => (
            <a className="ops-row" key={s.id} href={'#' + s.id}>
              <b>
                {s.source} · {s.invalid ? 'Evidence changed' : s.decision || s.state}
              </b>
              <span>
                {s.revision.slice(0, 7) || 'Unversioned'} ·{' '}
                {Math.max(0, (Date.parse(s.updatedAt) - Date.parse(s.createdAt)) / 1000).toFixed(2)}s
                recorded
              </span>
            </a>
          ))}
      {!(history ? lines : items).length && <p>No matching {history ? 'events' : 'missions'}.</p>}
      <div className="ops-links">
        <a href="#new">New mission →</a>
        <a href="#setup">Check prerequisites →</a>
        <a href="#today">Personal agenda →</a>
      </div>
    </section>
  );
}
