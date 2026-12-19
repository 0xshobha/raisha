import { useState } from 'react';
import { history } from './check-history';

export function CheckHistory() {
  const [rows, show] = useState<Awaited<ReturnType<typeof history>>>([]);
  const [status, set] = useState<'idle' | 'loading' | 'error'>('idle');
  async function compare() {
    show([]);
    set('loading');
    try {
      show(await history());
      set('idle');
    } catch {
      set('error');
    }
  }
  return (
    <div className="workbench">
      <div>
        <small>Raisha · GitHub checks · 17 Dec</small>
        <h3>Did the same code pass?</h3>
        <p>
          Compare two historical SonarQube checks from this repository. The later run used a different commit.
        </p>
        <button className="cta" disabled={status === 'loading'} onClick={compare}>
          {status === 'loading' ? 'Reading GitHub…' : 'Compare live records'}
        </button>
      </div>
      <div role="status" className="answer">
        {status === 'error' && <p>Unverified. Could not match both GitHub records. Try again later.</p>}
        {status === 'idle' && !rows.length && (
          <p>Fetch both records to check the app, revision, time and gate decision. No account needed.</p>
        )}
        {rows.map((row) => (
          <p key={row.sha}>
            <strong>{row.title}</strong>
            <br />
            <a href={row.url}>{row.sha.slice(0, 7)} ↗</a> · {row.at.slice(11, 19)} UTC
          </p>
        ))}
        {rows.length > 0 && (
          <a href={'https://github.com/0xshobha/raisha/compare/' + rows[0].sha + '...' + rows[1].sha}>
            Inspect the two changes ↗
          </a>
        )}
      </div>
    </div>
  );
}
