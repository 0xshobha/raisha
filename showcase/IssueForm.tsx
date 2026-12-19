import { useRef, useState } from 'react';
import { inspectIssue, inspectText } from './issue';

export function Issue() {
  const [paste, setPaste] = useState(false);
  const revision = useRef(0);
  const [message, say] = useState('');
  const [report, show] = useState<Awaited<ReturnType<typeof inspectIssue>>>();
  const [busy, wait] = useState(false);
  function reset() {
    revision.current++;
    say('');
    show(undefined);
    wait(false);
  }
  async function check(value: string) {
    reset();
    const id = revision.current;
    wait(true);
    if (!paste) say('Reading public issue…');
    try {
      const result = paste
        ? { ...inspectText(value), url: '', title: 'Pasted report', state: 'draft' }
        : await inspectIssue(value);
      if (id !== revision.current) return;
      show(result);
      say('');
    } catch (error) {
      if (id === revision.current)
        say(
          error instanceof Error && error.constructor === Error
            ? error.message
            : 'Cannot reach GitHub. Check your connection or try again.',
        );
    } finally {
      if (id === revision.current) wait(false);
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void check(
          String(e.currentTarget.querySelector<HTMLInputElement | HTMLTextAreaElement>('#issue')!.value),
        );
      }}
    >
      <div className="issue-mode">
        <label htmlFor="issue">{paste ? 'Check a draft' : 'Check a public bug report'}</label>
        <button
          type="button"
          onClick={() => {
            reset();
            setPaste(!paste);
          }}
        >
          {paste ? 'Use GitHub URL' : 'Paste text'}
        </button>
      </div>
      <div className={paste ? 'issue-entry pasted' : 'issue-entry'}>
        {paste ? (
          <textarea
            rows={5}
            required
            id="issue"
            aria-describedby="scope"
            maxLength={65536}
            spellCheck={false}
            onChange={reset}
            placeholder={'Steps to reproduce: …\nExpected: …\nActual: …\nEnvironment: …'}
          />
        ) : (
          <input
            id="issue"
            type="url"
            required
            maxLength={200}
            onChange={reset}
            placeholder="https://github.com/owner/repo/issues/123"
            aria-describedby="scope"
          />
        )}
        <button type="submit" className="cta" disabled={busy}>
          Check issue
        </button>
      </div>
      <div id="scope">
        {' '}
        {paste
          ? 'Stays in your browser. Add a Markdown table with Input, Expected and Actual columns to test a conversion.'
          : 'Reads public reports directly from GitHub. No repository code runs.'}
      </div>
      <div role="status">
        {message}
        {report && (
          <div className="issue-result">
            {report.url ? (
              <a href={report.url} target="_blank" rel="noreferrer">
                {report.title} ↗
              </a>
            ) : (
              <strong>Draft · checked in this browser</strong>
            )}
            <h3>
              {report.state === 'closed'
                ? 'Closed · confirm the bug still occurs'
                : report.missing.length
                  ? 'Ask for ' + report.missing.join(', ').toLowerCase()
                  : 'Reproduce the steps locally'}
            </h3>
            {report.evidence.map(({ name, excerpt }) => (
              <div key={name}>
                <strong>{name}</strong> · {excerpt || 'No labeled section found'}
              </div>
            ))}
            {report.measurement && (
              <div className="issue-check">
                <strong>Conversion check · final row reserved</strong>
                <div>{report.measurement.message}</div>
                {'source' in report.measurement && report.measurement.source && (
                  <>
                    <code>{report.measurement.formula}</code>
                    <br />
                    <a
                      download="conversion.test.mjs"
                      href={
                        'data:text/javascript;charset=utf-8,' + encodeURIComponent(report.measurement.source)
                      }
                    >
                      Download Node test ↓
                    </a>
                  </>
                )}
              </div>
            )}
            <a
              download="issue-checklist.json"
              href={
                'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(report, null, 2))
              }
            >
              Download checklist ↓
            </a>
          </div>
        )}
      </div>
    </form>
  );
}
