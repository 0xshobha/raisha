import { useState } from 'react';
import type { check } from '../service/check';
const sample = '60,1,60\n61,2,61\n1800,30,1800';
export function Contract() {
  const [rows, setRows] = useState(sample);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ReturnType<typeof check>>();
  const [error, setError] = useState('');
  function edit(value: string) {
    setRows(value);
    setResult(undefined);
    setError('');
  }
  async function submit() {
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      const response = await fetch('/api/check', {
        method: 'POST',
        headers: { 'Content-Type': 'text/csv' },
        body: rows,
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
      <small>Conversion checks · no AI</small>
      <h2>Test your own numbers.</h2>
      <p>
        Paste three to fifty examples. Raisha checks common unit conversions and saves the last row for a
        separate test.
      </p>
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
            <button className="cta" disabled={busy} onClick={submit}>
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
                <strong>{result.failures} original mismatches</strong>
                <p>{result.message}</p>
                {result.formula && (
                  <>
                    <code>{result.formula}</code>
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
                Divisors of 60, 100, 1,000, 3,600 and 60,000 with rounding up, down or to nearest.
              </>
            ))}
        </div>
      </div>
    </section>
  );
}
