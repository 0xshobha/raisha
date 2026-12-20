import { renderToStaticMarkup } from 'react-dom/server';
import type { replayEvidence } from './verify-audit.ts';

const css = `
*{box-sizing:border-box}
body{margin:0;background:#f6f5ef;color:#172f2c;font:16px/1.5 system-ui,sans-serif}
main{max-width:1030px;margin:auto;padding:4vw 5vw}
header,section{display:flex;justify-content:space-between;align-items:center;gap:1em;flex-wrap:wrap}
header{border-bottom:1px solid #b8c4bd;padding-bottom:1em}
header b{letter-spacing:.15em;font-size:14px}
strong{background:#ffdfac;color:#593700;border-radius:5px;padding:5px 12px}
strong.good{background:#c3eadd;color:#054439}
h1{font-size:clamp(31px,5vw,55px);line-height:1.1;letter-spacing:-.045em;margin: .65em 0 .25em}
p{margin:.6em 0 1.3em}
section{background:#103b35;color:white;padding:1.6em 2em;border-radius:16px}
section b{display:block;font-size:clamp(32px,5vw,56px);letter-spacing:-.045em;line-height:1.25}
section div:last-child b{color:#97edd3}
ol{display:flex;gap:3px;list-style:none;padding:0;margin:1.5em 0 .5em}
li{flex:1;height:24px;border-radius:3px;background:#d7dcd7}
.ok{background:#09795f}.miss{background:#bb5414}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;text-align:right}
th,td{padding:.6em .25em;border-bottom:1px solid #cdd5ce}
th:first-child,td:first-child{text-align:left}
caption{text-align:left;font-weight:bold;font-size:21px;padding-top:1em}
footer{margin:2em 0;overflow-wrap:anywhere}
code{display:block;margin-bottom:1em}
@media(max-width:580px){section{padding:1em}table{font-size:12px}ol{gap:2px}}
@media print{body{font-size:11px}section{color:inherit;background:white;padding:0}section div:last-child b{color:inherit}ol{display:none}tr{break-inside:avoid}}
`;
const utc = (value: string) => new Date(value).toISOString().slice(0, 19).replace('T', ' ');
const count = (n: number) => n.toLocaleString('en-US');

export function auditReport({ report: r, intervals }: ReturnType<typeof replayEvidence>) {
  const clean = intervals.filter((i) => i.candidate === 0).length;
  const minutes = Math.floor(r.elapsedMs / 60000);
  const state = r.complete
    ? 'Complete'
    : r.status === 'stalled'
      ? 'Incomplete · stalled'
      : 'Incomplete snapshot';
  return (
    '<!doctype html>' +
    renderToStaticMarkup(
      <html lang="en">
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <meta
            httpEquiv="Content-Security-Policy"
            content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"
          />
          <title>{`Raisha · ${state} · Delivery replay`}</title>
          <style>{css}</style>
        </head>
        <body>
          <main>
            <header>
              <b>RAISHA · OFFLINE REPLAY</b>
              <strong className={r.complete && !r.candidateMisses ? 'good' : ''}>
                {state} · {r.reviewed}/29 batches
              </strong>
            </header>
            <h1>
              {r.candidateMisses
                ? 'Keep the patch on hold'
                : 'One patch, replayed across ' + count(r.replayedInputs) + ' inputs'}
            </h1>
            <p>
              Each input is a duration in seconds. The estimate should round up to the next whole minute when
              needed. Errors count incorrect outputs from the same function.
            </p>
            <section>
              <div>
                Inputs replayed<b>{count(r.replayedInputs)}</b>
              </div>
              <div>
                Original errors<b>{count(r.originalMisses)}</b>
              </div>
              <div>
                Proposed fix errors<b>{count(r.candidateMisses)}</b>
              </div>
            </section>
            <ol aria-label="Batch outcomes">
              {Array.from({ length: 29 }, (_, i) => {
                const batch = intervals[i];
                const label = !batch
                  ? 'Awaiting review'
                  : batch.candidate
                    ? 'Errors remain'
                    : 'No candidate errors';
                return (
                  <li
                    key={i}
                    className={!batch ? '' : batch.candidate ? 'miss' : 'ok'}
                    title={`Batch ${i + 1} · ${label}`}
                  />
                );
              })}
            </ol>
            <header>
              <span>
                {clean} of {r.reviewed} reviewed batches had zero candidate errors
              </span>
              <b>
                {Math.floor(minutes / 60)}h {minutes % 60}m logged
              </b>
            </header>
            <p>
              The regression test failed on the original and passed on the proposed fix. Cloud gate not
              checked by this replay. Check the exact candidate commit before making a release decision.
            </p>
            {r.gateRecord && (
              <aside>
                <h2>Recorded candidate check</h2>
                <strong className={r.complete && !r.gateRecord.held ? 'good' : ''}>
                  {r.gateRecord.humanReview} for human review · {r.gateRecord.held} held
                </strong>
                <p>
                  {r.gateRecord.matched} of {r.reviewed} batches recorded a pass for the same commit. Repeated
                  reads of one check count as one analysis.
                </p>
                <div style={{ overflowWrap: 'anywhere' }}>
                  Candidate<code>{r.gateRecord.candidate}</code>Recorded source
                  <code>{r.gateRecord.source}</code>
                </div>
                <details>
                  <summary>Inspect each recorded decision</summary>
                  <ol style={{ display: 'block' }}>
                    {r.gateRecord.batches.map((b, i) => (
                      <li style={{ height: 'auto', background: 'transparent' }} key={intervals[i].from}>
                        Batch {i + 1} · {b.checkedAt ? utc(b.checkedAt) + ' UTC' : 'No check time'} ·{' '}
                        {b.state} · {b.decision}
                      </li>
                    ))}
                  </ol>
                </details>
              </aside>
            )}
            <table>
              <caption>Reviewed batches · 300 inputs each</caption>
              <thead>
                <tr>
                  <th>Review time (UTC)</th>
                  <th>Seconds</th>
                  <th>Original errors</th>
                  <th>Fix errors</th>
                </tr>
              </thead>
              <tbody>
                {intervals.map((i) => (
                  <tr key={i.from}>
                    <td>{utc(i.at)}</td>
                    <td>
                      {i.from}–{i.to}
                    </td>
                    <td>{i.original}</td>
                    <td>{i.candidate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <footer>
              Log window (UTC) · {utc(r.started)} to {utc(r.last)} · {r.retries} retries
              <p>
                Replay checks the recorded measurements. It cannot authenticate the clock or identify who ran
                the agents.
              </p>
              Base revision<code>{r.base}</code>Proposal SHA-256<code>{r.proposalSha256}</code>Log SHA-256
              <code>{r.logSha256}</code>
            </footer>
          </main>
        </body>
      </html>,
    )
  );
}
