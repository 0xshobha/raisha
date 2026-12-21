import { useState } from 'react';
import { logName, previousLog, replayNight } from './replay';

type Result = Awaited<ReturnType<typeof replayNight>>;
const repo = 'https://github.com/0xshobha/raisha';
const steps = [
  ['01', 'Omega', 'Investigate', '1,800 seconds displayed as 1,800 minutes', './review.html'],
  [
    '02',
    'Tirion',
    'Patch an isolated copy',
    'Round up to minutes. Leave the undocumented client alone.',
    repo + '/commit/1c40191fb9104808e12ff47b1235a6e89405e882',
  ],
  [
    '03',
    'Raisha',
    'Test both versions',
    'Regression failed before the fix. All seven cases passed after.',
    repo + '/blob/main/runs/verify.mjs',
  ],
  [
    '04',
    'Omega',
    'Resume at review',
    'New process, same checkpoint, one patch. Held for analysis.',
    repo + '/blob/main/runs/restart.md',
  ],
  [
    '05',
    'SonarQube',
    'Check the proposal',
    '1c40191 passed separately. The owner decides whether to merge.',
    repo + '/runs/155236232531',
  ],
];

function Timeline({ result }: { result: Result }) {
  const [index, select] = useState(result.retry ?? result.batches.length - 1);
  const row = result.batches[index];
  return (
    <div className="nightResult">
      <strong role="status">
        Log fingerprint matched · {result.original.toLocaleString('en-US')} original errors →{' '}
        {result.proposed} proposal errors
      </strong>
      <label htmlFor="batch">
        Review {index + 1} of {result.batches.length} · {row.at.slice(11, 19)} UTC{' '}
        {index === result.retry ? '· Investigator retried once' : ''}
      </label>
      <input
        type="range"
        id="batch"
        min={0}
        max={result.batches.length - 1}
        value={index}
        onChange={(e) => select(Number(e.target.value))}
      />
      <div aria-live="polite">
        Inputs {row.from}–{row.from + 299} seconds · {row.original} original errors · {row.proposed} proposal
        errors
        <br />
        Base gate pending. {row.reason}.
      </div>
      {result.retry !== undefined ? (
        <button onClick={() => select(result.retry ?? 0)}>Show retry</button>
      ) : (
        <p>Candidate 1c40191 matched · human review only</p>
      )}
    </div>
  );
}

function Audit({ current }: { current: boolean }) {
  const name = current ? logName : previousLog;
  const [result, setResult] = useState<Result>();
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle');
  async function run() {
    setState('busy');
    try {
      const r = await fetch('/' + name, {
        credentials: 'omit',
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw Error();
      setResult(await replayNight(await r.arrayBuffer(), name));
      setState('idle');
    } catch {
      setState('error');
    }
  }
  return (
    <div className="nightSheet">
      <div>
        <small>Separate overnight audit</small>
        <h3>7 hours · 29 reviews</h3>
        <p>{current ? '20 Dec 2026 · 12:11 → 19:11 UTC' : '18 Dec 19:24 → 19 Dec 02:24 UTC · 2026'}</p>
        <a download href={'/' + name}>
          Download timestamped log ↓
        </a>
      </div>
      <div>
        <p>
          {current
            ? '29 reads of one SonarQube analysis. Omega recommended human review each time. Replay 8,700 synthetic inputs against the same saved patch.'
            : 'The first audit kept the candidate check pending. The investigator retried once.'}
        </p>
        {!result && (
          <button className="cta" disabled={state === 'busy'} onClick={run}>
            {state === 'busy' ? 'Checking log…' : 'Replay 8,700 inputs'}
          </button>
        )}
        {state === 'error' && <p role="alert">Replay unverified. Check the log or retry.</p>}
      </div>
      {result && <Timeline result={result} />}
    </div>
  );
}

export function Night() {
  const [current, choose] = useState(true);
  return (
    <>
      <small>Delivery ETA · recorded repair</small>
      <h2>One patch, five handoffs.</h2>
      <ol className="handoffs">
        {steps.map(([n, tool, action, outcome, url]) => (
          <li key={n}>
            <span>{n}</span>
            <b>{tool}</b>
            <a href={url}>{action} ↗</a>
            <span>{outcome}</span>
          </li>
        ))}
      </ol>
      <Audit current={current} key={String(current)} />
      <button className="link" onClick={() => choose(!current)}>
        {current ? 'Previous experiment · 18–19 Dec' : 'Return to 20 Dec'}
      </button>
    </>
  );
}
