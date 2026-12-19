import incident from '../src/sample-incident.json';
import { CheckHistory } from './CheckHistory';
import { SampleGate } from '../src/SampleGate.tsx';
import { useState } from 'react';
import { Bug, RotateCcw, ShieldCheck, Timer } from 'lucide-react';
import trace from '../src/sample-restart.json';
import sample from '../src/sample-review.json';
import type { Snapshot } from '../service/quality';
import { triage } from './triage';
const repo = 'https://github.com/0xshobha/raisha';
const attempts =
  'b7c248a,checkout,1,fail\nb7c248a,checkout,2,pass\nb7c248a,invoice,1,fail\nb7c248a,invoice,2,fail';
function Failures() {
  const [rows, edit] = useState(attempts);
  const [report, show] = useState(triage(attempts));
  const [error, warn] = useState('');
  function update(value: string) {
    edit(value);
    warn('');
    try {
      show(triage(value));
    } catch (e) {
      show([]);
      warn((e as Error).message);
    }
  }
  return (
    <div className="workbench">
      <div>
        <small>CI triage · synthetic input</small>
        <h3>Would a rerun hide the failure?</h3>
        <label htmlFor="attempts">Revision, test, attempt, result</label>
        <textarea
          id="attempts"
          value={rows}
          rows={5}
          maxLength={8192}
          spellCheck={false}
          onChange={(e) => update(e.target.value)}
        />
        <button onClick={() => update(attempts)}>Reset example</button> · Processed in this browser
      </div>
      <div role="status" className="answer">
        {error ||
          report.map((r) => (
            <div key={r.key}>
              <strong>{r.key}</strong>
              <p>
                {r.failed} failed · {r.passed} passed
                <br />
                {r.decision}
              </p>
            </div>
          ))}
        {!error && (
          <a
            download="triage.json"
            href={'data:application/json,' + encodeURIComponent(JSON.stringify(report, null, 2))}
          >
            Save triage report ↓
          </a>
        )}
      </div>
    </div>
  );
}
function Incident() {
  const { old, fixed } = incident;
  return (
    <details>
      <summary>Why a separate overnight run stopped counting</summary>
      <div className="workbench">
        <div>
          <small>18 Dec · historical TypeScript replay</small>
          <h3>{(incident.gapMs / 60000).toFixed(2)} minutes missing</h3>
          <p>
            Both versions marked this run interrupted after {old.passes} reviews. Only{' '}
            {old.tested.toLocaleString('en-US')} inputs counted. The original error hid the gap.
          </p>
          <a className="link" href={repo + '/compare/' + old.revision + '...' + fixed.revision}>
            Inspect the parser fix ↗
          </a>
        </div>
        <div className="answer">
          <strong>Before · {old.revision.slice(0, 7)}</strong>
          <p>{old.reason}</p>
          <strong>After · {fixed.revision.slice(0, 7)}</strong>
          <p>{fixed.reason}</p>
          <a href={repo + '/blob/main/runs/verify-incident.ts'}>Reproduce with the minimal fixture ↗</a>
        </div>
      </div>
    </details>
  );
}

export function Recovery() {
  const [duplicate, toggle] = useState(false);
  const [first, stop, last] = trace.filter((item) => item.action);
  const shift = sample.shift;
  const count = shift.events.filter((e) => e.step === 'patch').length + Number(duplicate);
  const same = trace.every((e) => e.id === shift.id) && stop.hash === last.hash && last.hash === shift.hash;
  const valid =
    same &&
    count === 1 &&
    last.counts?.patch === count &&
    last.counts.resume === 1 &&
    first.pid !== last.pid &&
    stop.checkpoint?.[0] === 'review' &&
    last.review;
  return (
    <div className="workbench">
      <div>
        <small>Recorded restart · {shift.id}</small>
        <h3>Did the worker write twice?</h3>
        <p>
          PID {first.pid} → SIGKILL → PID {last.pid}
          <br />
          Saved checkpoint · {stop.checkpoint?.join(', ')}
        </p>
        <button className="cta" aria-pressed={duplicate} onClick={() => toggle(!duplicate)}>
          {duplicate ? 'Restore recorded events' : 'Simulate a duplicate write'}
        </button>
      </div>
      <div role="status" className="answer">
        <small>{duplicate ? 'What-if · synthetic change' : 'Recorded events'}</small>
        <h3>{valid ? 'One patch survived' : 'Stop and reconcile'}</h3>
        <p>
          {count} patch {count === 1 ? 'event' : 'events'} ·{' '}
          {same ? 'same run and patch digest' : 'identity mismatch'}
        </p>
        {valid
          ? 'Review resumed. The proposal stayed on hold.'
          : 'Recovery evidence conflicts. Inspect the writes before retrying.'}
        <a href={repo + '/blob/main/runs/restart.md'}>Inspect restart record ↗</a>
      </div>
    </div>
  );
}
function rating(n?: number) {
  return n && Number.isInteger(n) && n <= 5 && n > 0 ? 'ABCDE'[n - 1] : 'Unreported';
}
export function Metrics({ data }: { data: Snapshot }) {
  const v = data.values;
  return (
    <div className="answer">
      <strong>
        {data.result === 'OK' ? 'Gate passed' : 'Gate did not pass'} · analysis of{' '}
        <a href={repo + '/commit/' + data.revision}>{data.revision.slice(0, 7)}</a>
      </strong>
      <dl>
        {Object.entries({
          Security: rating(v.security_rating),
          Reliability: rating(v.reliability_rating),
          Maintainability: rating(v.sqale_rating),
          'Open issues': v.open_issues,
          Hotspots: v.security_hotspots,
          Bugs: v.bugs,
          Vulnerabilities: v.vulnerabilities,
          'Code smells': v.code_smells,
          Coverage: v.coverage === undefined ? 'Unreported' : v.coverage + '%',
          Duplication:
            v.duplicated_lines_density === undefined ? 'Unreported' : v.duplicated_lines_density + '%',
        }).map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value ?? 'Unreported'}</dd>
          </div>
        ))}
      </dl>
      Checked {data.checked.slice(0, 19).replace('T', ' ')} UTC
      <a
        href={
          'https://sonarcloud.io/api/qualitygates/project_status?analysisId=' +
          encodeURIComponent(data.analysis)
        }
      >
        Inspect this analysis ↗
      </a>
    </div>
  );
}
async function checkHead(revision: string) {
  try {
    const response = await fetch('https://api.github.com/repos/0xshobha/raisha/commits/main', {
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    });
    if (response.ok) {
      const { sha } = await response.json();
      if (typeof sha === 'string' && /^[a-f0-9]{40}$/.test(sha))
        return sha === revision
          ? 'GitHub main matches this analysis.'
          : 'Hold. GitHub main is at ' + sha.slice(0, 7) + '. This analysis covers an older revision.';
    }
  } catch {
    // The separate SonarQube receipt is still useful during a GitHub outage.
  }
  return 'Hold. GitHub main could not be verified.';
}

function Quality() {
  const [data, store] = useState<Snapshot>();
  const [busy, loading] = useState(false);
  const [message, notify] = useState('Read the latest public main analysis from SonarQube.');
  async function refresh() {
    store(undefined);
    loading(true);
    notify('Checking analysis and revision…');
    try {
      const response = await fetch('/api/quality', {
        credentials: 'omit',
        signal: AbortSignal.timeout(11000),
      });
      if (!response.ok) throw new Error();
      const receipt: Snapshot = await response.json();
      notify(await checkHead(receipt.revision));
      store(receipt);
    } catch {
      notify('Unverified. No current analysis available. Try again in 30 seconds.');
    } finally {
      loading(false);
    }
  }
  return (
    <div className="workbench">
      <div>
        <small>SonarQube Cloud · Raisha</small>
        <h3>Which revision passed?</h3>
        <p>Main and the proposed patch need separate checks. A passing main never clears the proposal.</p>
        <button className="cta" disabled={busy} onClick={refresh}>
          {data ? 'Refresh analysis' : 'Check main'}
        </button>
        <p>
          <a href="https://sonarcloud.io/project/issues?id=0xshobha_raisha">Open findings ↗</a>
        </p>
      </div>
      <div role="status">
        <p>
          <strong>{message}</strong>
        </p>
        {data && <Metrics data={data} />}
      </div>
    </div>
  );
}
const choices = [
  ['Delivery fix', Timer],
  ['CI failures', Bug],
  ['Crash recovery', RotateCcw],
  ['Quality gate', ShieldCheck],
] as const;
export function Workflows() {
  const [selected, select] = useState(0);
  return (
    <>
      <small>Release review · four checks</small>
      <h2>What would block this release?</h2>
      <div className="scenarios" role="group" aria-label="Release checks">
        {choices.map(([name, Icon], i) => (
          <button key={name} aria-pressed={i === selected} onClick={() => select(i)}>
            <Icon size={20} aria-hidden />
            {name}
          </button>
        ))}
      </div>
      {
        [
          <div key="patch" className="workbench">
            <div>
              <small>Delivery estimate · sample</small>
              <h3>1,800 min → 30 min</h3>
              <p>
                Seconds were displayed as minutes. The legacy client stayed untouched because its unit was
                undocumented.
              </p>
              <a className="cta" href="#review">
                Compare both functions ↓
              </a>
            </div>
            <div className="answer">
              <small>17 Dec · Original verdict</small>
              <h3>On hold</h3>Local checks passed. The patch quality check was unverified.
              <SampleGate />
              <a href="./review.html">Open the diff and recorded decision →</a>
            </div>
          </div>,
          null,
          <div key="restart">
            <Recovery />
            <Incident />
          </div>,
          <Quality key="quality" />,
        ][selected]
      }
      <div hidden={selected !== 1}>
        <CheckHistory />
        <Failures />
      </div>
    </>
  );
}
