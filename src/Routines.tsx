import { useState } from 'react';
import { nextRunLabel, routineTime } from './time.ts';
import {
  briefingLabel,
  names,
  feeds,
  defaultSchedule,
  type AgendaView,
  type Feed,
} from './agenda-types.ts';

type Submit = (data: object) => Promise<boolean>;
function RoutineTime({
  kind,
  current,
  busy,
  submit,
}: {
  kind: string;
  current: typeof defaultSchedule;
  busy: boolean;
  submit: Submit;
}) {
  const [time, setTime] = useState(current.time);
  const [weekdays, setWeekdays] = useState(current.weekdays);
  const changed = time !== current.time || weekdays !== current.weekdays;
  return (
    <form
      className="routine-actions day-schedule"
      onSubmit={(e) => {
        e.preventDefault();
        if (changed && !busy) void submit({ action: 'schedule', job: kind, time, weekdays });
      }}
    >
      <label>
        Time (IST)
        <input
          required
          type="time"
          value={time}
          disabled={busy}
          onChange={(e) => setTime(e.target.value)}
        />
      </label>
      <label>
        Repeat
        <select
          value={weekdays ? 'weekdays' : 'daily'}
          disabled={busy}
          onChange={(e) => setWeekdays(e.target.value === 'weekdays')}
        >
          <option value="daily">Every day</option>
          <option value="weekdays">Mon to Fri</option>
        </select>
      </label>
      {changed && (
        <button className="outlined" disabled={!time || busy} type="submit">
          Save schedule
        </button>
      )}
    </form>
  );
}
export function Routines({ view, submit, busy }: { view: AgendaView; submit: Submit; busy: boolean }) {
  const kinds = ['brief', 'plan', 'check', ...feeds] as const;

  return (
    <div>
      {kinds.map((kind) => {
        const job = view.jobs[kind];
        const isFeed = feeds.some((f) => f === kind);
        if (isFeed && !view.connected[kind as Feed]) return null;
        const name = names[kind];
        const now = Date.now();
        const isBrief = kind === 'brief';
        const isPlan = kind === 'plan';
        const isCheck = kind === 'check';

        let description = '';
        if (isBrief) {
          description = 'Summarize open tasks and pending reviews locally.';
        } else if (isPlan) {
          description = 'Omega shares workload counts with Gemini for a plan. Model charges may apply.';
        } else if (isCheck) {
          description = 'System sandbox checks the current authorized target hourly and pauses on change';
        } else if (isFeed) {
          description = 'Import to tasks every ' + job.period + ' minutes.';
        }

        const schedule = job.schedule ?? defaultSchedule;
        const nextRun = nextRunLabel(job, now);
        const isPending = !!job.lease && job.lease.until > now;
        const { retryAt } = job;
        const waiting = !!retryAt && retryAt > now;
        const verify = kind === 'telegram' && !view.alerts.verified;

        return (
          <article key={kind} className="day-routine">
            <div className="routine-header">
              <strong>{name}</strong>
              {description && <span className="routine-desc">{description}</span>}
            </div>
            <div className="routine-meta">
              <span>{job.enabled ? 'On' : 'Off'}</span>
              {job.finished && (
                <span>
                  {isBrief ? briefingLabel(job.briefOrigin) : 'Last success'} {routineTime(job.finished)}
                </span>
              )}
              {nextRun && <span>{nextRun}</span>}
              {isPending && <span>{job.lease?.cancelled ? 'Stopping…' : 'Running…'}</span>}
              {waiting && <span>Manual retry after {routineTime(retryAt)}</span>}
            </div>
            {(isPlan || isBrief) && (
              <RoutineTime
                key={kind + schedule.time + String(schedule.weekdays)}
                kind={kind}
                current={schedule}
                busy={busy || !!isPending}
                submit={submit}
              />
            )}
            {verify && <p>Import your own private Telegram message before enabling a schedule.</p>}
            {isBrief && job.scheduledBrief && (
              <details>
                <summary>Last scheduled briefing</summary>
                <p>
                  Due {routineTime(job.scheduledBrief.due)} · Saved{' '}
                  {routineTime(job.scheduledBrief.finished)}
                  {job.scheduledBrief.partial && ' with incomplete imports'}
                  {job.scheduledBrief.refreshed &&
                    ' · Updated ' + routineTime(job.scheduledBrief.refreshed)}
                </p>
              </details>
            )}
            {job.result && <p>{job.result}</p>}
            {job.error && (
              <p role="status" className="routine-error">
                {job.error}
              </p>
            )}
            {isPlan && !view.model && <p>Set GEMINI_API_KEY in the local service to use the planner.</p>}
            <div className="routine-actions">
              <button
                type="button"
                className="outlined"
                disabled={busy || waiting || isPending || (isPlan && !view.model)}
                onClick={() =>
                  submit(
                    isFeed ? { action: 'sync', feed: kind } : { action: 'routine', job: kind, op: 'run' },
                  )
                }
              >
                Run now
              </button>
              <button
                type="button"
                disabled={busy || (!job.enabled && !isPending && (verify || (isPlan && !view.model)))}
                onClick={() =>
                  submit({
                    action: 'routine',
                    job: kind,
                    op: job.enabled || isPending ? 'pause' : 'enable',
                  })
                }
              >
                {job.enabled ? 'Pause' : isPending ? 'Stop' : 'Enable'}
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}
