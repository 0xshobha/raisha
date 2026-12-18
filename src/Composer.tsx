import React, { useState } from 'react';
import type { Workspace } from './workspace.ts';
import type { Shift } from './store.ts';

export function Composer({
  data,
  parent,
  start,
  busy,
}: {
  data: Workspace;
  parent?: Shift;
  start: (input: {
    title?: string;
    issue?: string;
    question: string;
    mode: 'local' | 'inspect' | 'repair';
    parent?: string;
  }) => void;
  busy: boolean;
}) {
  const [question, setQuestion] = useState(parent?.question ?? '');
  const [title, setTitle] = useState('');
  const [issue, setIssue] = useState('');
  const [mode, setMode] = useState<'local' | 'inspect' | 'repair'>('local');
  const [sampleLoaded, setSampleLoaded] = useState(false);
  const [showContract, setShowContract] = useState(false);

  React.useEffect(() => {
    if (data.sample && !sampleLoaded && !parent) {
      setQuestion(
        'The delivery estimate shows 1,800 minutes instead of 30. Check the documented client and leave the legacy integration unchanged.',
      );
      setTitle('Delivery estimate correction');
      setSampleLoaded(true);
    }
  }, [data.sample, sampleLoaded, parent]);

  const trimmedQuestion = question.trim();
  const validQuestion = trimmedQuestion.length >= 5 && trimmedQuestion.length <= 600;

  const trimmedTitle = title.trim();
  const validTitle = !trimmedTitle || (trimmedTitle.length >= 2 && trimmedTitle.length <= 85);

  const trimmedIssue = issue.trim();
  const validIssue =
    !trimmedIssue ||
    (/^https:\/\/[^\s]+$/.test(trimmedIssue) &&
      trimmedIssue.length <= 250 &&
      !trimmedIssue.includes('@') &&
      !trimmedIssue.includes('?') &&
      !trimmedIssue.includes('#'));

  const targetChanged = parent ? parent.digest !== data.digest : false;

  const hasActiveWorkers = data.active && data.active.length > 0;

  const disabled =
    busy ||
    !!data.error ||
    !data.sandbox ||
    (mode !== 'local' && !data.model) ||
    (mode === 'repair' && !data.tirion) ||
    !validQuestion ||
    !validTitle ||
    !validIssue ||
    targetChanged ||
    hasActiveWorkers;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled) return;
    start({
      ...(trimmedTitle ? { title: trimmedTitle } : {}),
      ...(trimmedIssue ? { issue: trimmedIssue } : {}),
      question: trimmedQuestion,
      mode,
      ...(parent ? { parent: parent.id } : {}),
    });
  };

  return (
    <form className="composer" onSubmit={handleSubmit}>
      <div className="field">
        <label htmlFor="composer-question">What should Raisha check?</label>
        <textarea
          id="composer-question"
          maxLength={600}
          rows={4}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Describe the task for this shift (5 to 600 characters)..."
          disabled={busy}
          aria-invalid={question.length > 0 && !validQuestion}
          aria-describedby="composer-question-hint"
        />
        <div id="composer-question-hint" className="hint">
          {question.length > 0 && !validQuestion
            ? 'Question is too short (minimum 5 characters).'
            : `${question.length} / 600`}
        </div>
      </div>

      <div className="field">
        <label htmlFor="composer-title">Title (optional)</label>
        <input
          id="composer-title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="A short name for this shift"
          maxLength={85}
          disabled={busy}
          aria-invalid={!validTitle}
          aria-describedby="composer-title-hint"
        />
        <div id="composer-title-hint" className="hint">
          {!validTitle ? 'Optional title is too short (minimum 2 characters).' : ''}
        </div>
      </div>

      <div className="field">
        <label htmlFor="composer-issue">Issue link (optional)</label>
        <input
          id="composer-issue"
          type="url"
          value={issue}
          onChange={(e) => setIssue(e.target.value)}
          aria-invalid={!validIssue}
          aria-describedby={!validIssue ? 'issue-hint' : undefined}
          placeholder="https://github.com/owner/project/issues/123"
          maxLength={250}
          disabled={busy}
        />
      </div>

      {!validIssue && (
        <div id="issue-hint" className="error">
          Use an HTTPS link without credentials, query or fragment.
        </div>
      )}
      <div className="field">
        <span id="modes-label">Permission</span>
        <div className="modes" role="group" aria-labelledby="modes-label">
          <button
            type="button"
            aria-pressed={mode === 'local'}
            className={mode === 'local' ? 'selected' : ''}
            onClick={() => setMode('local')}
            disabled={busy}
          >
            Local checks
          </button>
          <button
            type="button"
            aria-pressed={mode === 'inspect'}
            className={mode === 'inspect' ? 'selected' : ''}
            onClick={() => setMode('inspect')}
            disabled={!data.model || busy}
            title={!data.model ? 'Model capability disabled' : ''}
          >
            Investigate
          </button>
          <button
            type="button"
            aria-pressed={mode === 'repair'}
            className={mode === 'repair' ? 'selected' : ''}
            onClick={() => setMode('repair')}
            disabled={!data.model || !data.tirion || busy}
            title={!data.tirion ? 'Tirion repair capability disabled' : ''}
          >
            Propose a fix
          </button>
        </div>
      </div>

      <div className="field scope-summary">
        <h4>
          {data.source} · {data.cases} checks · {data.sample ? 'Delivery sample' : 'Configured directory'}
        </h4>
        {mode === 'local' && (
          <p>
            Measure the original against the contract. No model access. If configured, SonarQube checks the
            base revision.
          </p>
        )}
        {mode === 'inspect' && (
          <p>Omega sends your request, contract and measurements to the model. No file changes.</p>
        )}
        {mode === 'repair' && (
          <p>
            Omega and Tirion receive the request, measurements and authorized files. Only a separate copy
            may change.
          </p>
        )}

        <button type="button" className="toggle-contract" onClick={() => setShowContract(!showContract)}>
          {showContract ? 'Hide contract' : 'Show contract'}
        </button>

        {showContract && (
          <div className="contract-preview">
            <pre>{data.contract || 'No active workspace contract loaded.'}</pre>
          </div>
        )}
      </div>

      {targetChanged && (
        <div className="error">The source changed since the last shift. Start a new one.</div>
      )}

      {hasActiveWorkers && (
        <div className="error">Active workers are currently running. Please wait for them to finish.</div>
      )}

      {!data.sandbox && <p>Bubblewrap is unavailable.</p>}
      {!data.model && <p>Connect a model to investigate or repair.</p>}
      {data.error && <div className="error">{data.error}</div>}

      <button type="submit" className="primary" disabled={disabled}>
        {busy ? 'Starting shift…' : 'Start shift'}
      </button>
    </form>
  );
}
