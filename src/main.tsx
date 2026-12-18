import { RaishaMark } from './RaishaMark.tsx';
import sampleReview from './sample-review.json';
import { destinations, Operations, useHeartbeat } from './Operations.tsx';
import type { Replay } from './replay.ts';
import { useState, useRef, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Archive,
  ChevronRight,
  Plus,
  MoonStar,
  CalendarDays,
  Search,
  Pin,
  AudioLines,
  Inbox,
  SquareTerminal,
  Settings2,
  PanelLeft,
  RefreshCw,
  CircleAlert,
  Check,
  Download,
  Link2,
  ArchiveRestore,
  X,
  Activity,
} from 'lucide-react';
import { auditFailure } from './morning.ts';
import { Daybook } from './Daybook.tsx';
import { Composer } from './Composer.tsx';
import { label, report } from './evidence.ts';
import Brief from './Brief.tsx';
import type { Workspace } from './workspace.ts';
import type { Shift } from './store.ts';
import '@fontsource-variable/inter/index.css';
import '@fontsource-variable/jetbrains-mono/index.css';
import './style.css';

const getPage = () => location.hash.slice(1);
const go = (to: string) => {
  location.hash = to;
};
export const stamp = (d: string, timeZone?: string) =>
  new Date(d).toLocaleString('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
export function saveText(text: string, name: string) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function AuditView({ d }: { d: Workspace }) {
  return (
    <section className="page">
      <div className="eyeline">
        <MoonStar /> Unattended work
      </div>
      <h1>Overnight audit</h1>
      {!d.audits.length && (
        <div className="panel">
          <p>No audit has started. A verified sample proposal is required.</p>
          <code>pnpm shift watch &lt;shift-id&gt;</code>
        </div>
      )}
      {d.audits.map((a) => (
        <article key={a.session} className="audit panel">
          <div className="split">
            <strong aria-live="polite">
              {stamp(a.started, 'Asia/Kolkata')} IST · {a.status}
            </strong>
            <button type="button" onClick={() => go(a.id)}>
              Open shift <ChevronRight />
            </button>
          </div>
          <h2>{a.tested.toLocaleString()} inputs checked</h2>
          <p>
            Run <code>{a.session}</code> ·{' '}
            {a.status === 'complete'
              ? 'Recorded finish · verify replay separately'
              : 'Partial · ' + (29 - a.passes) + ' batches outstanding'}
          </p>
          <p>
            Start {a.started} · {a.status === 'complete' ? 'End' : 'Last event'} {a.last} ·{' '}
            {Math.floor((Date.parse(a.last) - Date.parse(a.started)) / 60000)} min recorded
          </p>
          {a.reason && <p>{a.reason}</p>}
          <progress aria-label="Completed audit batches" value={a.passes} max="29" />
          <p>
            {a.passes} of 29 batches · {a.originalMisses.toLocaleString()} original failures ·{' '}
            {a.candidateMisses.toLocaleString()} proposal failures
          </p>
          <p>
            Last event {stamp(a.last, 'Asia/Kolkata')} IST · {a.retries}{' '}
            {a.retries === 1 ? 'model retry' : 'model retries'}. Each batch checks 300 new inputs.
          </p>
          {a.status === 'interrupted' && (
            <div className="audit-notice">
              <strong>Partial results saved</strong>
              {a.failedStep && <p>{auditFailure(a)}</p>}
              <p>Only reviewed batches count. Check provider availability before starting a fresh run.</p>
              <code>pnpm shift watch {a.id}</code>
            </div>
          )}
          {a.status === 'stalled' && (
            <p className="audit-notice">
              No updates for 20 minutes. Check whether the worker is still running before starting another
              audit.
            </p>
          )}
          {a.intervals.length > 0 ? (
            <div className="tableWrap">
              <table>
                <caption>Missed cases per batch · Time in IST</caption>
                <thead>
                  <tr>
                    <th scope="col">Time</th>
                    <th scope="col">Input (s)</th>
                    <th scope="col">Before</th>
                    <th scope="col">After</th>
                  </tr>
                </thead>
                <tbody>
                  {a.intervals.map((r) => (
                    <tr key={r.from}>
                      <td>
                        <time dateTime={r.at}>{stamp(r.at, 'Asia/Kolkata')}</time>
                      </td>
                      <td>
                        {r.from}–{r.to}
                      </td>
                      <td>{r.original}</td>
                      <td>{r.candidate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>No batch has finished review.</p>
          )}
          <button type="button" onClick={() => saveText(JSON.stringify(a, null, 2), a.session + '.json')}>
            <Download /> Export measurements
          </button>
        </article>
      ))}
    </section>
  );
}
function Setup({ d }: { d: Workspace }) {
  const entries = [
    ['Authorized target', d.source ? d.source + ' · ' + d.cases + ' cases' : d.error],
    ['Execution isolation', d.sandbox ? 'Bubblewrap found' : 'Missing Bubblewrap'],
    ['Investigation', d.model ? 'Gemini key present' : 'No model key'],
    ['Code repair', d.tirion ? 'Tirion found' : 'Tirion missing'],
    ['Voice', d.voice ? 'FFmpeg found' : 'FFmpeg missing'],
    ['Cloud gate', d.sonar ? 'SonarQube key configured' : 'No SonarQube project'],
  ];
  return (
    <section className="page">
      <h1>Workspace</h1>
      <div className="panel">
        <h2>Local capabilities</h2>
        <p>These are configuration checks. Each run records its own provider results.</p>
        {entries.map(([name, value]) => (
          <div key={name} className="setting">
            <strong>{name}</strong>
            <span>{value}</span>
          </div>
        ))}
        <button type="button" className="outlined" onClick={() => go('connections')}>
          Open inbox connections
        </button>
        <details>
          <summary>Read the current contract</summary>
          <pre>{d.contract || d.error}</pre>
        </details>
        <p>
          Imports are read-only. Enable replies separately in each private bot chat’s connection settings.
          Release briefings use a separate CLI command.
        </p>
      </div>
    </section>
  );
}

function App() {
  const [d, set] = useState<Workspace>();
  const [page, setPage] = useState(getPage);
  const [drawer, open] = useState(false);
  const [query, search] = useState('');
  const [filter, select] = useState('Inbox');
  const [busy, working] = useState(false);
  const [error, fail] = useState('');
  const [notice, say] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const navTrigger = useRef<HTMLButtonElement>(null);
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 1030px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1030px)');
    function resize() {
      setNarrow(mq.matches);
      open(false);
    }
    mq.addEventListener('change', resize);
    return () => mq.removeEventListener('change', resize);
  }, []);
  useEffect(() => {
    if (!drawer || !narrow) return;
    searchRef.current?.focus();
    const trigger = navTrigger.current;
    return () => trigger?.focus();
  }, [drawer, narrow]);
  const [stale, markStale] = useState(false);
  const health = useHeartbeat(Boolean(d?.active.length || d?.audits.some((a) => a.status === 'running')));
  const request = useRef(0);
  async function refresh() {
    const n = ++request.current;
    try {
      const r = await fetch('/api/shifts', { cache: 'no-store', signal: AbortSignal.timeout(12000) });
      if (!r.ok) throw Error();
      const data: Workspace = await r.json();
      if (request.current !== n) return;
      markStale(false);
      set(data);
      fail('');
      if (!getPage()) location.replace('#center');
    } catch {
      if (n === request.current) {
        markStale(true);
        fail('Cannot refresh missions. Cached data may be stale.');
      }
    }
  }
  useEffect(() => {
    function change() {
      const next = getPage();
      setPage(next);
      if (next === 'audit') void refresh();
      open(false);
      say('');
      fail('');
      window.scrollTo(0, 0);
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        open(false);
        search('');
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        open(window.matchMedia('(max-width: 1030px)').matches);
        requestAnimationFrame(() => searchRef.current?.focus());
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key === 'Enter' &&
        !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName ?? '')
      ) {
        e.preventDefault();
        go('new');
      }
    }
    window.addEventListener('hashchange', change);
    window.addEventListener('keydown', key);
    void refresh();
    return () => {
      window.removeEventListener('hashchange', change);
      window.removeEventListener('keydown', key);
    };
  }, []);
  const fast = d?.shifts.some((s) => s.state === 'running' || s.state === 'queued');
  useEffect(() => {
    const read = () => {
      if (!busy && !document.hidden) void refresh();
    };
    const timer = setInterval(read, fast ? 1750 : page === 'audit' ? 10000 : 30000);
    document.addEventListener('visibilitychange', read);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', read);
    };
  }, [fast, busy, page]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => say(''), 3200);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    document.title =
      'Raisha · ' +
      (({ today: 'Today', connections: 'Connections', routines: 'Routines' } as Record<string, string>)[
        page
      ] || 'Release review');
  }, [page]);
  const shift = d?.shifts.find((s) => s.id === page);
  async function update(action: string, body: object = {}, message = '') {
    if (busy || (action && !shift)) return false;
    working(true);
    fail('');
    try {
      const path = action && shift ? '/' + shift.id + '/' + action : '';
      const r = await fetch('/api/shifts' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await r.json();
      if (!r.ok) throw Error(result.error || 'Request failed');
      await refresh();
      if (!action) {
        select('Inbox');
        search('');
        go(result.id);
      } else if (message) say(message);
      return true;
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Request failed');
      return false;
    } finally {
      working(false);
    }
  }
  if (!d)
    return (
      <div className="loading">
        {error || 'Opening your shifts…'}
        {error && <button onClick={() => refresh()}>Retry</button>}
      </div>
    );
  const name = (s: Shift) => d.meta[s.id]?.name || label(s);
  const m = shift && d.meta[shift.id];
  const inGroup = (s: Shift, f: string) =>
    f === 'Archive'
      ? d.meta[s.id].archived
      : !d.meta[s.id].archived &&
        (f === 'Inbox' || (f === 'Pinned' ? d.meta[s.id].pinned : s.state === 'held' && !s.owner));
  const matches = d.shifts.filter(
    (x) =>
      inGroup(x, filter) &&
      [name(x), x.id, x.source, x.question, x.mode, x.state, x.issue]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const live = d.audits.find((a) => a.status === 'running');
  const create = page === 'new' || page.startsWith('new/');
  const personal =
    ['today', 'routines', 'connections'].includes(page) || /^connections\/failed(?:\/[a-z]+)?$/.test(page);
  const parent = page.startsWith('new/') ? d.shifts.find((s) => s.id === page.split('/')[1]) : undefined;
  const meta = (body: object, message: string) => update('meta', body, message);
  return (
    <div className={'shell' + (drawer ? ' open' : '')}>
      {drawer && <button className="veil" onClick={() => open(false)} aria-label="Close sidebar" />}
      <aside id="shift-navigation" aria-label="Shift navigation">
        <header>
          <div className="brand">
            <span>
              <RaishaMark />
            </span>
            Raisha
          </div>
          <button className="mobile" onClick={() => open(false)} aria-label="Close navigation">
            <X />
          </button>
        </header>
        <button
          className="primary new"
          onClick={() => {
            go('new');
            open(false);
          }}
        >
          <Plus />
          New shift<kbd>⌘ ↵</kbd>
        </button>
        <div className="finder">
          <Search />
          <input
            placeholder="Search shifts"
            aria-label="Search shifts"
            value={query}
            onChange={(e) => search(e.target.value)}
            ref={searchRef}
          />
          {query ? (
            <button aria-label="Clear search" onClick={() => search('')}>
              <X />
            </button>
          ) : (
            <kbd>⌘ K</kbd>
          )}
        </div>
        <nav>
          {Object.entries(destinations).map(([path, title]) => (
            <button
              key={path}
              className={page === path ? 'on' : ''}
              onClick={() => {
                if (path === 'missions') {
                  select('Inbox');
                  search('');
                }
                go(path);
                open(false);
              }}
            >
              {title}
            </button>
          ))}
          <button onClick={() => go('connections')} className={page === 'connections' ? 'on' : ''}>
            Connections
          </button>
          <button
            type="button"
            onClick={() => go('today')}
            className={personal && page !== 'connections' ? 'on' : ''}
          >
            <CalendarDays />
            Personal agenda
          </button>
          {(
            [
              ['Inbox', Inbox],
              ['Needs review', CircleAlert],
              ['Pinned', Pin],
              ['Archive', Archive],
            ] as const
          ).map(([f, Icon]) => (
            <button
              key={f}
              className={filter === f && page === 'missions' ? 'on' : ''}
              onClick={() => {
                select(f);
                go('missions');
                open(false);
                search('');
              }}
            >
              <Icon />
              {f}
              <span>{d.shifts.filter((s) => inGroup(s, f)).length}</span>
            </button>
          ))}
          <button onClick={() => go('audit')} className={page === 'audit' ? 'on' : ''}>
            <MoonStar />
            Overnight audit{live && <i className="dot" title="Running" />}
          </button>
        </nav>
        <div className="sectionLabel">{filter === 'Inbox' ? 'Recent shifts' : filter}</div>
        <div className="history">
          {matches.map((s) => (
            <button
              key={s.id}
              onClick={() => {
                go(s.id);
                open(false);
              }}
              className={page === s.id ? 'current' : ''}
            >
              <span className="itemTitle">
                {d.meta[s.id].pinned ? (
                  <Pin />
                ) : s.mode === 'repair' ? (
                  <SquareTerminal />
                ) : s.mode === 'inspect' ? (
                  <AudioLines />
                ) : (
                  <Activity />
                )}
                <b>{name(s)}</b>
              </span>
              <small>
                {stamp(s.createdAt)} ·{' '}
                {s.owner === 'keep' ? 'Kept' : s.owner === 'discard' ? 'Set aside' : s.state}
              </small>
            </button>
          ))}
          {!matches.length && (
            <p>{query ? 'No matches' : filter === 'Inbox' ? 'No shifts yet' : 'Nothing here yet'}</p>
          )}
        </div>
        <footer>
          <button onClick={() => go('setup')}>
            <Settings2 />
            Settings
          </button>
          <div className="local">
            <Activity /> {stale ? 'Stale' : health.status} ·{' '}
            {health.beat ? new Date(health.beat).toLocaleTimeString() : 'No heartbeat'}
          </div>
        </footer>
      </aside>
      <div className="work" inert={narrow && drawer}>
        <header className="topbar">
          <button
            ref={navTrigger}
            aria-controls="shift-navigation"
            aria-expanded={drawer}
            className="mobile"
            aria-label="Navigation"
            onClick={() => open(true)}
          >
            <PanelLeft />
          </button>
          <span className="smallBrand">Raisha</span>
          <span className="crumb">
            {personal ? 'Personal' : 'Shifts'} <ChevronRight />
          </span>
          <strong>
            {Object.hasOwn(destinations, page)
              ? destinations[page]
              : personal
                ? page === 'today'
                  ? 'Agenda'
                  : page === 'routines'
                    ? 'Routines'
                    : 'Connections'
                : create
                  ? 'New shift'
                  : page === 'audit'
                    ? 'Overnight audit'
                    : page === 'setup'
                      ? 'Workspace'
                      : (shift?.source ?? 'Review')}
          </strong>
          <div className="spacer" />
          {shift && m && (
            <>
              <button
                title={m.pinned ? 'Unpin' : 'Pin shift'}
                aria-pressed={!!m.pinned}
                onClick={() => meta({ pinned: !m.pinned }, m.pinned ? 'Unpinned' : 'Pinned')}
              >
                <Pin />
              </button>
              <button
                title="Copy local link"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(location.href);
                    say('Local link copied');
                  } catch {
                    fail('Clipboard unavailable. Copy the address from the browser.');
                  }
                }}
              >
                <Link2 />
              </button>
              <button
                title={m.archived ? 'Restore' : 'Archive'}
                disabled={fast && d.active.includes(shift.id)}
                onClick={() =>
                  meta({ archived: !m.archived }, m.archived ? 'Restored to inbox' : 'Archived')
                }
              >
                {m.archived ? <ArchiveRestore /> : <Archive />}
              </button>
              <button
                className="outlined"
                disabled={!!shift.invalid}
                title="Export report"
                onClick={() => saveText(report(shift), 'review-' + shift.id + '.md')}
              >
                <Download />
                <span>Export</span>
              </button>
            </>
          )}
          {!personal && (
            <button title="Refresh" aria-label="Refresh" onClick={() => refresh()}>
              <RefreshCw />
            </button>
          )}
        </header>
        {error && (
          <div className="alert" role="alert">
            {error}
            <button onClick={() => refresh()}>Retry</button>
          </div>
        )}
        {notice && (
          <div className="toast" role="status">
            <Check />
            {notice}
          </div>
        )}
        <main>
          {Object.hasOwn(destinations, page) ? (
            <Operations {...{ d, page, matches, filter, health, stale }} />
          ) : personal ? (
            <Daybook
              page={page}
              d={d}
              go={go}
              healthy={!stale && (health.status === 'Running' || health.status === 'Idle')}
            />
          ) : create ? (
            <section className="page">
              <h1>{parent ? 'Follow-up shift' : 'New shift'}</h1>
              <Composer key={page} data={d} parent={parent} start={(v) => update('', v)} busy={busy} />
            </section>
          ) : page === 'setup' ? (
            <>
              <Setup d={d} />
              <div className="page">
                <a className="sample-link" href="?sample">
                  View sample release review →
                </a>
                <p>
                  Install Node 24, pnpm 10, Bubblewrap and FFmpeg on Linux. Start with sample checks before
                  enabling providers.
                </p>
                <a href="https://github.com/0xshobha/raisha#run-locally">Setup instructions ↗</a>
              </div>
            </>
          ) : page === 'audit' ? (
            <AuditView d={d} />
          ) : shift && m ? (
            <Brief
              key={shift.id}
              s={shift}
              m={m}
              d={d}
              name={name(shift)}
              busy={busy}
              update={update}
              go={go}
            />
          ) : (
            <div className="panel">Select a saved shift or start a new one.</div>
          )}
        </main>
      </div>
    </div>
  );
}
function SavedReview({ shift: s, audio, exported }: Replay) {
  return (
    <div className="saved">
      <header className="topbar">
        <div className="brand">
          <span>
            <RaishaMark />
          </span>
          Raisha
        </div>
        <strong>Saved sample</strong>
        <div className="spacer" />
        <span className="crumb">{stamp(exported)} · Read only</span>
        <button
          className="outlined"
          title="Export report"
          onClick={() => saveText(report(s), 'review-' + s.id + '.md')}
        >
          <Download />
          <span>Export</span>
        </button>
      </header>
      <main>
        <Brief s={s} audio={audio} name={label(s)} />
      </main>
    </div>
  );
}
const saved = document.getElementById('raisha-record');
createRoot(document.getElementById('root')!).render(
  saved ? (
    <SavedReview {...JSON.parse(saved.textContent!)} />
  ) : location.search === '?sample' ? (
    <SavedReview {...(sampleReview as Replay)} />
  ) : (
    <App />
  ),
);
