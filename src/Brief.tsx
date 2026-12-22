import { SampleGate } from './SampleGate.tsx';
import trace from './sample-restart.json';
import { unconfirmed } from './recovery.ts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  ChevronDown,
  GitBranch,
  LockKeyhole,
  Clock3,
  History,
  FileCode2,
  ShieldCheck,
  ShieldAlert,
  CircleCheck,
  CircleDashed,
  FileText,
  Headphones,
  MessageSquare,
  Plus,
  PenLine,
  RotateCcw,
  Square,
  Send,
  MicVocal,
} from 'lucide-react';
import type { Shift } from './store.ts';
import type { Workspace, Meta } from './workspace.ts';
import Player from './Player.tsx';
import { Dawn } from './Dawn.tsx';
import { Activity } from './Activity.tsx';
import { Changes } from './Changes.tsx';
import { Checks } from './Checks.tsx';
import { briefing } from './briefing.ts';
import { answer } from './evidence.ts';

const time = (d: string) =>
  new Date(d).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
const display = (n: number) => (Number.isSafeInteger(n) ? n.toLocaleString() : String(n));
const tabs = ['overview', 'changes', 'checks', 'activity'] as const;
type Props = {
  s: Shift;
  m?: Meta;
  d?: Workspace;
  audio?: string;
  name: string;
  busy?: boolean;
  update?: (action: string, body?: object, message?: string) => Promise<boolean>;
  go?: (path: string) => void;
};
export function reviewHeadline(
  s: Shift,
  checksPassed: boolean,
  correctedExample: boolean,
  reviewed = Boolean(s.review),
) {
  if (s.invalid) return 'Saved evidence changed';
  if (s.candidateGate?.state === 'failed') return 'SonarQube flagged this patch. Keep it on hold.';
  if (s.patch && checksPassed && correctedExample && reviewed && ['held', 'review'].includes(s.state)) {
    return s.candidateGate?.state === 'passed'
      ? '30 minutes for 1,800 seconds. Ready for review.'
      : '30 minutes instead of 1,800. Cloud review pending.';
  }
  return s.decision || 'Reviewing the recorded measurements';
}
export default function Brief({ s, m, d, name, busy, update, go, audio }: Props) {
  const [tab, view] = useState<(typeof tabs)[number]>('overview');
  const [note, write] = useState('');
  const [edit, setEdit] = useState(false);
  const [title, setTitle] = useState(name);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const renameButtonRef = useRef<HTMLButtonElement | null>(null);

  const restoreFocus = useRef(false);
  const startRename = () => {
    setTitle(name);
    setEdit(true);
  };
  const finishRename = () => {
    restoreFocus.current = true;
    setEdit(false);
  };
  const saveRename = async (e: FormEvent) => {
    e.preventDefault();
    if (!busy && (await update?.('meta', { name: title }, 'Title updated'))) finishRename();
  };

  useEffect(() => {
    if (edit) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      renameButtonRef.current?.focus();
    }
  }, [edit]);
  const [q, ask] = useState('');
  const [result, reply] = useState<ReturnType<typeof answer>>();
  const [transcript, read] = useState(Boolean(audio));
  const running = ['running', 'queued'].includes(s.state),
    active = d?.active.includes(s.id);
  const uncertain = unconfirmed(s);
  const hasReview = (!!s.review || !!audio) && ['held', 'review'].includes(s.state) && !s.invalid;
  const stale = !!d && d.digest !== s.digest;
  const before = s.baseline ?? [],
    after = s.after ?? [],
    fail = before.filter((b) => b.actual !== b.expected);
  const highlighted = fail.find((b) => b.input === 1800) ?? fail[0] ?? before[0];
  const changed =
    highlighted && after.find((r) => r.input === highlighted.input && r.expected === highlighted.expected);
  const passed = (after.length ? after : before).filter((b) => b.actual === b.expected).length;
  const resumes = s.events.filter((e) => e.step === 'resume').length;
  const patchCount = s.events.filter((e) => e.step === 'patch').length;
  const checkOK =
    !!s.regression?.green &&
    s.regression.red &&
    after.length > 0 &&
    passed === after.length &&
    after.length === before.length &&
    before.every((row, i) => after[i].input === row.input && after[i].expected === row.expected);
  const gate = s.patch ? s.candidateGate : s.gate;
  const gateOK = !s.invalid && gate?.state === 'passed';
  const audit = d?.audits.find((a) => a.id === s.id);
  const sample = s.sample !== false;
  const measured =
    s.sample === true &&
    s.source === 'estimate.mjs' &&
    !!s.patch &&
    !s.invalid &&
    hasReview &&
    checkOK &&
    highlighted?.input === 1800 &&
    highlighted.actual === 1800 &&
    changed?.actual === 30;
  const start = trace[0],
    kill = trace.find((row) => row.action === 'SIGKILL'),
    restart = trace.at(-1);
  const matched =
    measured &&
    start.id === s.id &&
    trace.some((row) => row.revision === s.revision) &&
    kill?.hash === s.hash &&
    restart?.hash === s.hash &&
    patchCount === 1 &&
    resumes === 1;
  const archived = matched && !gate;
  const pending = archived
    ? '17 Dec · No candidate analysis at review time. Passed on 18 Dec.'
    : 'Awaiting SonarQube analysis';
  const badge = running
    ? active
      ? 'In progress'
      : 'Interrupted'
    : s.invalid
      ? 'Evidence changed'
      : s.owner === 'keep'
        ? 'Kept'
        : s.owner === 'discard'
          ? 'Set aside'
          : s.state === 'held'
            ? 'Needs review'
            : s.state === 'review'
              ? 'Ready for review'
              : s.state;
  const readout = reviewHeadline(
    s,
    checkOK,
    sample && highlighted?.input === 1800 && highlighted.actual === 1800 && changed?.actual === 30,
    hasReview,
  );
  const send = (question: string) => {
    ask(question);
    reply(answer(s, question));
  };
  const facts = [
    {
      title: 'Original measurements',
      detail: before.length ? `${fail.length} of ${before.length} cases failed` : 'Waiting for measurements',
      ok: before.length > 0 && fail.length === 0,
    },
    {
      title: s.patch ? 'Regression test' : 'Scope',
      detail: s.patch
        ? checkOK
          ? 'Failed before · passed after'
          : 'Proof incomplete'
        : s.mode === 'repair'
          ? 'No confirmed patch'
          : 'Read only',
      ok: s.patch ? checkOK : s.mode !== 'repair',
    },
    {
      title: s.patch ? 'Candidate gate' : 'Base gate',
      detail: gate?.reason ?? (s.patch ? pending : 'Waiting for analysis'),
      ok: gateOK,
    },
  ];
  return (
    <>
      {measured && (
        <section className="verdict">
          <span>Delivery estimate · 1,800 seconds</span>
          <h2>
            1,800 min observed <wbr />→ 30 min expected
          </h2>
          <strong>
            {!gate && s.state === 'held'
              ? matched
                ? '17 Dec · On hold · local checks passed · patch quality check unverified at the time'
                : 'On hold · local checks passed · patch quality check unverified'
              : readout}
          </strong>
          <p>
            Regression failed on the original and passed on the proposal. {passed}/{after.length} checks
            passed.
          </p>
          {archived && <SampleGate />}
          <p>Legacy client unchanged · unit undocumented</p>
          {matched && (
            <details>
              <summary>Restart evidence · one patch</summary>
              <p>
                Short rehearsal only · run {s.id} · base {s.revision?.slice(0, 7)}
              </p>
              <p>
                Omega investigator → verification → reviewer. Stopped at {kill?.at} during{' '}
                {kill?.checkpoint?.join(', ')}. Restart recorded at {restart?.at}.
              </p>
              <p>
                PID {start.pid} → {restart?.pid} · same patch hash · {restart?.counts?.patch} patch ·{' '}
                {resumes} resume
              </p>
              <code>{s.hash}</code>
              <p>
                <a href="https://github.com/0xshobha/raisha/commit/03ad8998e44d9489efa24bd7fdb1f48e0702ca5c">
                  Historical main 03ad899
                </a>{' '}
                passed Sonar way on December 17. That result covered only 03ad899. Check the{' '}
                <a href="https://sonarcloud.io/summary/overall?id=0xshobha_raisha&amp;branch=main">
                  exact revision
                </a>{' '}
                separately.
              </p>
            </details>
          )}
        </section>
      )}
      <div className="heading">
        <div className="titleLine">
          {edit && update ? (
            <form onSubmit={saveRename}>
              <input
                ref={titleInputRef}
                value={title}
                aria-label="Title"
                required
                maxLength={85}
                minLength={2}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    finishRename();
                  }
                }}
              />
              <button type="submit" disabled={busy || title.trim().length < 2} className="primary">
                Save
              </button>
              <button type="button" onClick={finishRename}>
                Cancel
              </button>
            </form>
          ) : (
            <h1>
              {name}
              {update && (
                <button type="button" ref={renameButtonRef} aria-label="Rename shift" onClick={startRename}>
                  <PenLine />
                </button>
              )}
            </h1>
          )}
          <span className={'badge ' + (s.state === 'held' && !s.owner ? 'amber' : '')}>
            {s.state === 'held' && !s.owner ? <CircleDashed /> : <Clock3 />}
            {badge}
          </span>
        </div>
        <div className="sub">
          <span>
            <GitBranch />
            {sample ? 'Delivery sample' : s.source}
          </span>
          <code>{s.revision.slice(0, 8) || 'Unversioned'}</code>
          <span>
            <Clock3 />
            {time(s.createdAt)}
          </span>
          {resumes > 0 && (
            <button onClick={() => view('activity')}>
              <History />
              Recovered {resumes}×
            </button>
          )}
        </div>
      </div>
      {stale && (
        <p className="alert">
          Source changed or unavailable. The saved evidence belongs to an earlier snapshot.
        </p>
      )}
      {s.invalid && (
        <p className="alert">Evidence changed. Start a fresh review before using these results.</p>
      )}
      <div className="layout">
        <div className="content">
          <section className="audioCard">
            <Dawn />
            <div className="voiceText">
              <div className="eyeline">
                {hasReview ? (
                  <>
                    <Headphones />
                    {archived ? 'Original briefing · 17 Dec 2026' : 'Morning briefing'}
                  </>
                ) : (
                  <>
                    <MicVocal />
                    {running ? 'Shift in progress' : 'Local review'}
                  </>
                )}
              </div>
              <h2>
                {running
                  ? active
                    ? s.events.at(-1)?.step.replaceAll('_', ' ')
                    : uncertain
                      ? 'Repair outcome unknown'
                      : 'Resume this shift from its checkpoint'
                  : archived
                    ? '30 minutes instead of 1,800. Held at review time.'
                    : readout}
              </h2>
              {hasReview ? (
                <Player key={briefing(s)} id={s.id} audio={audio} />
              ) : (
                <p>
                  {s.failure ||
                    (running
                      ? !active && uncertain
                        ? 'Close this shift to hold the isolated files for inspection. No edit will be repeated.'
                        : 'You can safely leave this page.'
                      : 'Open the checks below for the measured results.')}
                </p>
              )}
            </div>
          </section>
          {hasReview && (
            <div className="transcript">
              <button aria-expanded={transcript} onClick={() => read(!transcript)}>
                <FileText />
                {transcript ? 'Hide' : 'Show'} transcript <ChevronDown />
              </button>
              {transcript && <p>{briefing(s)}</p>}
            </div>
          )}
          <div className="tabs">
            {tabs.map((t) => (
              <button key={t} aria-pressed={tab === t} onClick={() => view(t)}>
                {t}
                {t !== 'overview' && (
                  <span>
                    {t === 'activity' ? s.events.length : t === 'changes' ? (s.patch ? 2 : 0) : before.length}
                  </span>
                )}
              </button>
            ))}
          </div>
          {tab === 'changes' &&
            (s.patch && s.hash ? (
              <Changes patch={s.patch} hash={s.hash} />
            ) : (
              <div className="panel">This shift has no recorded patch.</div>
            ))}
          {tab === 'checks' && <Checks s={s} />}
          {tab === 'activity' && <Activity s={s} />}
          {tab === 'overview' && (
            <>
              {highlighted && (
                <section className="comparison">
                  <div className="split">
                    <h2>Contract checks</h2>
                    <button className="text" onClick={() => view('checks')}>
                      All {before.length} cases
                      <ChevronRight />
                    </button>
                  </div>
                  <div className="resultbox">
                    <div className="sampleline">
                      <code>
                        {sample ? 'estimateMinutes' : s.source}({highlighted.input})
                      </code>
                      <span>
                        Expected {highlighted.expected}
                        {sample ? ' min' : ''}
                      </span>
                    </div>
                    <div className="compare">
                      <div>
                        <small>Original</small>
                        <strong className={highlighted.actual !== highlighted.expected ? 'bad' : ''}>
                          {display(highlighted.actual)}
                          {sample && <em>min</em>}
                        </strong>
                      </div>
                      <ArrowRight />
                      <div>
                        <small>{changed ? 'Proposed' : 'Expected'}</small>
                        <strong className={changed?.actual === highlighted.expected ? 'good' : ''}>
                          {display(changed?.actual ?? highlighted.expected)}
                          {sample && <em>min</em>}
                        </strong>
                      </div>
                      <div className="score">
                        <small>{changed ? 'Patch' : 'Original'} checks</small>
                        <strong>
                          {passed}
                          <em>/ {before.length}</em>
                        </strong>
                      </div>
                    </div>
                  </div>
                </section>
              )}
              {s.patch && (
                <section>
                  <div className="split">
                    <h2>Proposed change</h2>
                    <button className="text" onClick={() => view('changes')}>
                      Full diff
                      <ChevronRight />
                    </button>
                  </div>
                  <div className="overviewDiff">
                    <div>
                      <FileCode2 />
                      {s.source}
                    </div>
                    {s.patch
                      .split('--- /dev/null')[0]
                      .split('\n')
                      .filter((l) => /^[+-](?![+-])/.test(l))
                      .slice(0, 6)
                      .map((l, i) => (
                        <pre key={i} className={l[0] === '+' ? 'add' : 'del'}>
                          {l}
                        </pre>
                      ))}
                  </div>
                  {sample && (
                    <p className="legacy">
                      <LockKeyhole />
                      Legacy client unchanged. Its time unit is undocumented.
                    </p>
                  )}
                </section>
              )}
              {audit && go && (
                <button className="auditLink" onClick={() => go('audit')}>
                  <History />
                  Overnight audit · {audit.tested} inputs · {audit.status}
                  <ChevronRight />
                </button>
              )}
              <section className="ask">
                <h2>Search recorded evidence</h2>
                <p>Rule-based answers from this shift. Model notes are separate.</p>
                <div className="chips">
                  {['Why is this held?', 'What changed?', 'Did it restart?'].map((x) => (
                    <button key={x} onClick={() => send(x)}>
                      {x}
                    </button>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    send(q);
                  }}
                >
                  <input
                    aria-label="Ask about recorded evidence"
                    placeholder="Ask about a check, file or restart"
                    value={q}
                    onChange={(e) => {
                      ask(e.target.value);
                      reply(undefined);
                    }}
                    maxLength={180}
                    required
                  />
                  <button type="submit" aria-label="Ask">
                    <Send />
                  </button>
                </form>
                {result && (
                  <div role="status">
                    <p>{result.message}</p>
                    <small>
                      Source · {result.tab} · {s.id}
                    </small>
                    {hasReview && !audio && (
                      <div className="spoken">
                        <Player key={q} id={s.id} question={q} />
                      </div>
                    )}
                    {result.tab !== 'overview' && (
                      <button className="text" onClick={() => view(result.tab)}>
                        See {result.tab}
                        <ChevronRight />
                      </button>
                    )}
                  </div>
                )}
              </section>
              <details>
                <summary>Assignment</summary>
                {s.question ? (
                  <p>{s.question}</p>
                ) : (
                  <p>
                    Review the delivery estimate using the documented time unit. The original message is
                    private.
                  </p>
                )}
                {s.issue && (
                  <a href={s.issue} target="_blank" rel="noreferrer">
                    Open issue <ArrowUpRight />
                  </a>
                )}
                {s.parent && go && <button onClick={() => go(s.parent!)}>View parent shift</button>}
                <code>Snapshot {s.digest}</code>
              </details>
              {s.assessment && (
                <details>
                  <summary>Investigator notes</summary>
                  <pre>{s.assessment}</pre>
                </details>
              )}
              {s.review && (
                <details>
                  <summary>Reviewer notes · model interpretation</summary>
                  <pre>{s.review}</pre>
                </details>
              )}
            </>
          )}
        </div>
        <div className="rail">
          <section className="panel decision">
            <div className="split">
              <h2>{archived ? 'Original decision · 17 Dec' : 'Release decision'}</h2>
              {gateOK ? <ShieldCheck className="good" /> : <ShieldAlert className="warn" />}
            </div>
            {facts.map((f) => (
              <div className="fact" key={f.title}>
                {f.ok ? <CircleCheck className="good" /> : <CircleDashed className="warn" />}
                <div>
                  <strong>{f.title}</strong>
                  <p>{f.detail}</p>
                </div>
              </div>
            ))}
            {gate?.url && (
              <a href={gate.url} target="_blank" rel="noreferrer">
                Open analysis <ArrowUpRight />
              </a>
            )}
            {s.patch && (
              <details>
                <summary>Gate details</summary>
                <p>Base · {s.gate?.reason}</p>
                <p>
                  Proposal ·{' '}
                  {s.candidateGate?.reason ?? (archived ? pending : 'No analysis linked to this patch.')}
                </p>
                {gate?.analysisId && (
                  <p>
                    Analysis <code>{gate.analysisId}</code>
                  </p>
                )}
                {gate?.checkedAt && <p>Checked {time(gate.checkedAt)}</p>}
                <code>{s.hash}</code>
              </details>
            )}
            {update &&
              running &&
              active &&
              s.mode !== 'local' &&
              !s.intent &&
              !s.assessment &&
              !s.events.some((e) => e.step === 'workflow_verify') && (
                <button
                  disabled={busy}
                  className="outlined wide"
                  onClick={() => update('pause', {}, 'Pause requested before verification')}
                >
                  Pause before verification
                </button>
              )}
            {update && running && active && s.mode === 'repair' && !s.intent && (
              <button
                className="primary"
                disabled={busy}
                onClick={() => update('restrict', {}, 'Read-only request recorded')}
              >
                Switch to read only
              </button>
            )}
            {update && active && (
              <button className="outlined wide" disabled={busy} onClick={() => update('cancel')}>
                <Square />
                Stop shift
              </button>
            )}
            {update && !active && (running || s.state === 'failed' || s.state === 'paused') && (
              <button
                className="primary"
                disabled={busy}
                onClick={() => update(uncertain ? 'hold' : 'resume')}
              >
                <RotateCcw />
                {uncertain ? 'Close without retrying' : 'Resume shift'}
              </button>
            )}
            {update &&
              !uncertain &&
              s.patch &&
              !s.invalid &&
              !s.owner &&
              ['held', 'review'].includes(s.state) && (
                <>
                  <button
                    className="primary"
                    disabled={busy || stale}
                    onClick={() => update('keep', {}, 'Kept for local review')}
                  >
                    Keep for review
                  </button>
                  <button
                    className="outlined wide"
                    disabled={busy || stale}
                    onClick={() => update('discard', {}, 'Proposal set aside')}
                  >
                    Set aside
                  </button>
                  <small>Your decision stays local.</small>
                </>
              )}
            {s.owner && <p>{s.owner === 'keep' ? 'Kept for local review' : 'Set aside'} · No merge</p>}
          </section>
          {resumes > 0 && (
            <button className="recovery" onClick={() => view('activity')}>
              <History />
              <div>
                <strong>Recovered from checkpoint</strong>
                <p>
                  {resumes} {resumes === 1 ? 'resume' : 'resumes'} · {patchCount} saved{' '}
                  {patchCount === 1 ? 'patch' : 'patches'}
                </p>
              </div>
              <ChevronRight />
            </button>
          )}
          {go && !running && (
            <button className="outlined wide" onClick={() => go(stale ? 'new' : 'new/' + s.id)}>
              <Plus />
              {stale ? 'New shift' : 'Start follow-up'}
            </button>
          )}
          {update && m && (
            <section className="notes">
              <h3>
                <MessageSquare />
                Review notes
              </h3>
              {m.notes.map((n) => (
                <div key={n.at}>
                  <p>{n.text}</p>
                  <small>{time(n.at)}</small>
                </div>
              ))}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (await update('meta', { note }, 'Note saved')) write('');
                }}
              >
                <textarea
                  aria-label="Review note"
                  placeholder="Add a private note…"
                  rows={2}
                  value={note}
                  maxLength={700}
                  onChange={(e) => write(e.target.value)}
                />
                {note && (
                  <button type="submit" className="outlined" disabled={busy || !note.trim()}>
                    Save note
                  </button>
                )}
              </form>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
