import { names, feeds, type AgendaView, type Feed } from './agenda-types.ts';

export function Routines({
  view,
  submit,
  busy,
}: {
  view: AgendaView;
  submit: (data: object) => Promise<boolean>;
  busy: boolean;
}) {
  const kinds = ['brief', 'plan', 'check', ...feeds] as const;

  return (
    <div>
      {kinds.map((kind) => {
        const job = view.jobs[kind];
        const isFeed = feeds.some((f) => f === kind);
        if (isFeed && !view.connected[kind as Feed]) return null;
        const name = names[kind];
        const formatTime = (ts?: number) => {
          if (!ts) return 'Never';
          return new Date(ts).toLocaleString('en-IN', {
            timeZone: 'Asia/Kolkata',
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          });
        };

        const isBrief = kind === 'brief';
        const isPlan = kind === 'plan';
        const isCheck = kind === 'check';

        let description = '';
        if (isBrief) {
          description = 'Daily 08:00 IST local summary';
        } else if (isPlan) {
          description =
            'At 08:00 IST, Omega shares workload counts with Gemini for a plan. Model charges may apply.';
        } else if (isCheck) {
          description = 'System sandbox checks the current authorized target hourly and pauses on change';
        } else if (isFeed) {
          description = 'Import to tasks every ' + job.period + ' minutes.';
        }

        const nextRun = job.enabled ? formatTime(job.next) : null;
        const isPending = job.lease && job.lease.until > Date.now();

        return (
          <article key={kind} className="day-routine">
            <div className="routine-header">
              <strong>{name}</strong>
              {description && <span className="routine-desc">{description}</span>}
            </div>
            <div className="routine-meta">
              <span>{job.enabled ? 'On' : 'Off'}</span>
              {job.finished && <span>Last success {formatTime(job.finished)}</span>}
              {nextRun && <span>Next {nextRun} IST</span>}
              {isPending && <span>Running…</span>}
            </div>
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
                disabled={busy || isPending || (isPlan && !view.model)}
                onClick={() => submit({ action: 'routine', job: kind, op: 'run' })}
              >
                Run now
              </button>
              <button
                type="button"
                disabled={busy || (!job.enabled && isPlan && !view.model)}
                onClick={() =>
                  submit({ action: 'routine', job: kind, op: job.enabled ? 'pause' : 'enable' })
                }
              >
                {job.enabled ? 'Pause' : 'Enable'}
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}
