import { useState } from 'react';
import different from '../runs/receipts/different-commit.json';
import matching from '../runs/receipts/same-commit.json';
import trace from '../src/sample-restart.json';
import { readRun } from '../src/check-run.ts';

const repo = 'https://github.com/0xshobha/raisha';
const source = repo + '/blob/c2780227889dc382c0f6c6d58333b9d3d43c2f5b/';
const record = source + 'runs/';
const checks = [different, matching];
const patch = matching.candidate;
const short = (sha: string) => sha.slice(0, 7);
type Live = Awaited<ReturnType<typeof readRun>>;

function Verdict({ receipt }: { receipt: typeof matching }) {
  const [live, show] = useState<Live | 'busy'>();
  const busy = live === 'busy';
  async function verify() {
    show('busy');
    show(await readRun(patch, receipt.source, '0xshobha_raisha'));
  }
  const result = busy ? undefined : (live ?? receipt.gate);
  const revision = result?.checkedRevision;
  const allowed =
    result?.state === 'passed' &&
    revision === patch &&
    receipt.reviewer === 'REVIEW' &&
    receipt.patchSha256 === matching.patchSha256;
  const explanation =
    revision && revision !== patch
      ? 'SonarQube checked ' + short(revision) + '. That result cannot clear ' + short(patch) + '.'
      : allowed
        ? 'The full commit matches. Omega recommended review. Only the maintainer can merge.'
        : result?.reason;
  return (
    <div className="verdict" data-pass={allowed}>
      <div role="status">
        <small>
          {live ? 'Live GitHub lookup' : 'Omega record · ' + receipt.gate.checkedAt.slice(11, 16) + ' UTC'}
        </small>
        <h3>{busy ? 'Checking…' : allowed ? 'Human review' : 'Hold'}</h3>
        <p>{busy ? 'Reading the public SonarQube check…' : explanation}</p>
      </div>
      <div className="proofLinks">
        <button onClick={verify} disabled={busy}>
          {live ? 'Check again' : 'Verify on GitHub'}
        </button>
        <a href={receipt.source}>Sonar check ↗</a>
        <a href={record + 'receipts/' + (receipt === matching ? 'same' : 'different') + '-commit.json'}>
          Omega record ↗
        </a>
      </div>
    </div>
  );
}

export function Decision() {
  const [index, select] = useState(0);
  return (
    <>
      <small>20 Dec · Two recorded reviews</small>
      <h2>Which green check counts?</h2>
      <p>
        Keep Tirion’s patch{' '}
        <a className="link" href={repo + '/commit/' + patch}>
          {short(patch)}
        </a>{' '}
        fixed. Choose a SonarQube result and see what Omega decided.
      </p>
      <div className="decisionGrid">
        <div className="pickCheck" role="group" aria-label="Recorded SonarQube checks">
          {checks.map((check, i) => (
            <button key={check.source} aria-pressed={index === i} onClick={() => select(i)}>
              <span>
                {i === 0 ? 'Main' : 'Candidate'} <code>{short(check.gate.checkedRevision)}</code>
              </span>
              <b>✓ Passed</b>
            </button>
          ))}
        </div>
        <Verdict key={index} receipt={checks[index]} />
      </div>
    </>
  );
}

export function Restart() {
  const [i, step] = useState(0);
  const [first, stop, last] = trace.filter((row) => row.action);
  const event = [first, stop, last][i];
  return (
    <>
      <small>17 Dec · Recorded restart</small>
      <h2>One crash. One patch.</h2>
      <div className="restartTape">
        <div role="status">
          <b>
            {event.at.slice(11, 19)} UTC · {event.id}
          </b>
          <h3>
            {['Worker ' + first.pid + ' started', 'Stopped at review', 'Worker ' + last.pid + ' resumed'][i]}
          </h3>
          <p>
            {i === 0
              ? 'Omega opened the delivery review.'
              : i === 1
                ? 'SIGKILL after Tirion’s patch was saved. Checkpoint · ' + stop.checkpoint?.[0]
                : 'Resumed at review. ' +
                  last.counts?.patch +
                  ' patch, ' +
                  last.counts?.resume +
                  ' resume. Held for cloud analysis.'}
          </p>
          {event.hash && <code>Patch · {event.hash.slice(0, 14)}</code>}
        </div>
        <div>
          <button className="cta" onClick={() => step((i + 1) % 3)}>
            {['Show interruption', 'Show recovery', 'Replay from start'][i]}
          </button>
          <p>
            Replay only. Run <code>pnpm demo:restart</code> for a local drill with a fixture model.
          </p>
          <a className="link" href={source + 'src/sample-restart.json#L64-L92'}>
            Inspect recorded events ↗
          </a>
        </div>
      </div>
    </>
  );
}
