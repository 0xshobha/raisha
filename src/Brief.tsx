import { briefing } from './briefing.ts';
import { useState } from 'react';
import type { Shift } from './store.ts';
import { Download, Volume2, ArrowUpRight } from 'lucide-react';
interface BriefProps {
  s: Shift;
  action: (name: 'keep' | 'discard' | 'cancel' | 'resume' | 'restrict' | 'narrow') => void;
  busy: boolean;
  active?: boolean;
}

export default function Brief({ s, action, busy, active }: BriefProps) {
  const [downloading, setDownloading] = useState(false);

  const handleDownloadPatch = () => {
    if (!s.patch) return;
    setDownloading(true);
    try {
      const blob = new Blob([s.patch], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `shift-${s.id}-${s.revision || 'patch'}.diff`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(false);
    }
  };

  const [withdrawn, setWithdrawn] = useState(false);
  const running = s.state === 'running' || s.state === 'queued';
  const [audioFailed, setAudioFailed] = useState(false);
  const count = (s.after ?? s.baseline ?? []).filter((r) => r.expected === r.actual).length;
  const ready = !!s.review && ['held', 'review'].includes(s.state);
  return (
    <article className="brief">
      <div className="eyebrow">
        {s.sample !== false ? 'Delivery sample' : 'Contract review'} · {s.mode} · {s.state}
      </div>
      <h1>{s.decision || (active ? 'Checking the release…' : 'Resume the interrupted shift')}</h1>
      <blockquote>{s.question}</blockquote>
      {s.failure && <p role="alert">{s.failure}</p>}
      {running && (
        <div className="actions">
          <p aria-live="polite">{s.events.at(-1)?.step.replaceAll('_', ' ')}</p>
          <button onClick={() => action(active ? 'cancel' : 'resume')} disabled={busy}>
            {active ? 'Stop shift' : 'Resume shift'}
          </button>
        </div>
      )}
      {active && s.mode === 'repair' && !s.intent && (
        <button
          disabled={busy || withdrawn}
          onClick={() => {
            setWithdrawn(true);
            action('restrict');
          }}
        >
          {withdrawn ? 'Requested read only' : 'Switch to read only'}
        </button>
      )}
      {s.state === 'failed' && (
        <button disabled={busy} onClick={() => action('resume')}>
          Retry from checkpoint
        </button>
      )}
      {ready && (
        <section className="story">
          <div className="listen">
            <Volume2 size={19} />
            <strong>Morning briefing</strong>
            {audioFailed ? (
              <span>Audio unavailable. Read the transcript below.</span>
            ) : (
              <audio
                aria-label="Morning briefing"
                controls
                preload="metadata"
                onError={() => setAudioFailed(true)}
                src={`/api/shifts/${s.id}/voice`}
              />
            )}
          </div>
          <p>{briefing(s)}</p>
        </section>
      )}
      {s.patch && (
        <p className="hold">
          {s.candidateGate
            ? 'Candidate gate · ' + s.candidateGate.state + ' · ' + s.candidateGate.revision.slice(0, 8)
            : 'No candidate analysis yet. The patch stays local.'}
        </p>
      )}
      {!running && (
        <div className="actions">
          {s.owner ? (
            <strong>{s.owner === 'keep' ? 'Kept for review' : 'Set aside'}</strong>
          ) : (
            s.patch &&
            ['held', 'review'].includes(s.state) && (
              <>
                <button disabled={busy} className="primary" onClick={() => action('keep')}>
                  Keep for review
                </button>
                <button disabled={busy} onClick={() => action('discard')}>
                  Set aside
                </button>
              </>
            )
          )}
          <button disabled={busy} onClick={() => action('narrow')}>
            Start follow-up <ArrowUpRight size={15} />
          </button>
        </div>
      )}
      {s.baseline && (
        <section className="metrics">
          <h2>
            Contract checks{' '}
            <span>
              {count} of {s.baseline.length} passed
            </span>
          </h2>
          <table>
            <thead>
              <tr>
                <th>Input</th>
                <th>Expected</th>
                <th>Original</th>
                {s.after && <th>Patch</th>}
              </tr>
            </thead>
            <tbody>
              {s.baseline.map((b, i) => (
                <tr key={i}>
                  <td>{b.input}</td>
                  <td>{b.expected}</td>
                  <td className={b.actual === b.expected ? 'good' : 'bad'}>
                    {b.actual}
                    {b.actual !== b.expected ? ' ×' : ''}
                  </td>
                  {s.after && (
                    <td className={s.after[i].actual === b.expected ? 'good' : 'bad'}>
                      {s.after[i].actual} {s.after[i].actual === b.expected ? '✓' : '×'}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {s.patch && (
        <details>
          <summary>Tirion patch · {s.source}</summary>
          <button onClick={handleDownloadPatch} disabled={downloading}>
            <Download size={16} /> Save diff
          </button>
          <pre>{s.patch}</pre>
          <code>SHA-256 {s.hash}</code>
        </details>
      )}
      {s.regression && (
        <details>
          <summary>
            Regression test ·{' '}
            {s.regression.red && s.regression.green ? 'failed before, passed after' : 'inconclusive'}
          </summary>
          <h3>Original</h3>
          <pre>{s.regression.before}</pre>
          <h3>Candidate</h3>
          <pre>{s.regression.after}</pre>
        </details>
      )}
      {s.candidateGate && (
        <details>
          <summary>Candidate analysis · {s.candidateGate.state}</summary>
          <p>{s.candidateGate.reason}</p>
          <code>{s.candidateGate.revision}</code>
          {s.candidateGate.url && <a href={s.candidateGate.url}>Open SonarQube</a>}
        </details>
      )}
      {s.review && (
        <details>
          <summary>Reviewer’s interpretation · may contain errors</summary>
          <pre>{s.review}</pre>
        </details>
      )}
      {s.assessment && (
        <details>
          <summary>Investigator’s notes</summary>
          <pre>{s.assessment}</pre>
        </details>
      )}
      <details>
        <summary>Base SonarQube gate · {s.gate?.state ?? 'waiting'}</summary>
        <p>{s.gate?.reason}</p>
        {s.gate?.url && <a href={s.gate.url}>Open analysis</a>}
        <p>Base revision · {s.revision || 'unversioned'}</p>
        <code>Snapshot {s.digest}</code>
      </details>
      <details>
        <summary>Shift history · {s.events.length} events</summary>
        <code>{s.id}</code>
        <ol className="timeline">
          {s.events.map((e, i) => (
            <li key={i}>
              <time>{e.at}</time> <strong>{e.step}</strong> {e.detail}
            </li>
          ))}
        </ol>
      </details>
    </article>
  );
}
