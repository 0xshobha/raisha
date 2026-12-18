import { useState } from 'react';
import type { check } from '../service/check';
import { examples } from '../service/examples';
export function Contract() {
  const [selected, select] = useState<number>(0);
  const example = examples[selected];
  const sample: string = example.csv;
  const [rows, setRows] = useState<string>(sample);
  const active = examples.find((item) => item.csv === rows.trim());

  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ReturnType<typeof check>>();
  const [error, setError] = useState('');
  function edit(value: string) {
    setRows(value);
    setResult(undefined);
    setError('');
  }
  async function submit(value = rows) {
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      const response = await fetch('/api/check', {
        method: 'POST',
        headers: { 'Content-Type': 'text/csv' },
        body: value,
        credentials: 'omit',
        signal: AbortSignal.timeout(10000),
      });
      const data = await response.json();
      if (!response.ok) setError(data.message || 'Check your rows.');
      else setResult(data);
    } catch {
      setError('Could not reach the checking service. Your rows are still here. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section id="contract">
      <small>Extra tool · numerical checks · no AI</small>
      <h2>Test your own conversion rule</h2>
      <div className="scenarios" aria-label="Run an example" role="group">
        {examples.map((item, i) => (
          <button
            key={item.id}
            disabled={busy}
            aria-pressed={active === item}
            onClick={() => {
              select(i);
              edit(item.csv);
              void submit(item.csv);
            }}
          >
            {item.title}
          </button>
        ))}
      </div>
      <h3>{active?.question ?? 'Check your own numbers'}</h3>
      <div>{active?.unit ?? 'Enter 3–50 rows.'} · The last row tests the rule.</div>
      <div className="workbench">
        <div>
          <label htmlFor="rows">Input, expected, observed</label>
          <textarea
            id="rows"
            rows={4}
            disabled={busy}
            spellCheck={false}
            maxLength={2048}
            value={rows}
            onChange={(e) => edit(e.target.value)}
            aria-describedby="limits"
          />
          <div id="limits">
            Nonnegative integers only. Send public test data only. The service processes rows in memory.
          </div>
          <div className="actions">
            <button className="cta" disabled={busy} onClick={() => submit()}>
              {busy ? 'Checking…' : 'Check conversion'}
            </button>
            <button disabled={busy} onClick={() => edit(rows === sample ? '' : sample)}>
              {rows === sample ? 'Clear' : 'Use example'}
            </button>
          </div>
        </div>
        <div role="status" className="answer">
          {error ||
            (result ? (
              <>
                <strong>
                  {result.formula
                    ? 'Proposed rule'
                    : result.failures
                      ? 'Hold for review'
                      : 'No change needed'}
                </strong>
                {result.formula && <code>{result.formula}</code>}
                <p>
                  {result.failures} original {result.failures === 1 ? 'mismatch' : 'mismatches'}.{' '}
                  {result.message}
                </p>
                {active && (
                  <div className="listen">
                    <audio
                      key={active.id}
                      controls
                      preload="metadata"
                      aria-label={active.title + ' sample briefing'}
                      src={'/voices/' + active.id + '.ogg'}
                    />
                    <details>
                      <summary>
                        {active.id === 'delivery' ? 'Recorded seven-test review' : 'Example briefing'} ·
                        transcript
                      </summary>
                      {active.speech}
                    </details>
                  </div>
                )}
                {result.formula && (
                  <>
                    <a
                      className="link"
                      download="conversion.test.mjs"
                      href={'data:text/javascript;charset=utf-8,' + encodeURIComponent(result.source)}
                    >
                      Download Node test ↓
                    </a>
                    <div>
                      Run <code>node conversion.test.mjs</code>. Add <code>--original</code> to replay the
                      supplied observations.
                    </div>
                  </>
                )}
              </>
            ) : (
              <>
                <strong>Which rounding rule fits?</strong>
                <p>Try 61 seconds. One minute or two? A single boundary case can settle the question.</p>
                Divisors of 60, 100, 1,000, 3,600 and 60,000 with rounding up, down or to nearest. Also checks
                seconds to milliseconds.
              </>
            ))}
        </div>
      </div>
    </section>
  );
}
