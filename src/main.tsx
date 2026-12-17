import React, { useState, useEffect, FormEvent } from 'react';
import {
  Plus,
  AlertCircle,
  Clock,
  ShieldAlert,
  ChevronRight,
  RefreshCw,
  FileCode,
  Layers,
} from 'lucide-react';
import { createRoot } from 'react-dom/client';
import './style.css';
const example =
  'An ETA of 1,800 seconds shows 1,800 minutes instead of 30. Check the documented client and leave the legacy client untouched.';
import Brief from './Brief.tsx';
import type { Shift } from './store.ts';

interface ShiftsApiResponse {
  shifts: Shift[];
  active: string[];
  sample: boolean;
  model: boolean;
  source: string;
  cases: number;
}

type ActionType = 'keep' | 'discard' | 'resume' | 'cancel' | 'restrict' | 'narrow';

export default function Main() {
  const [data, setData] = useState<ShiftsApiResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<boolean>(false);

  // New shift form state
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [question, setQuestion] = useState<string>(example);
  const [mode, setMode] = useState<'local' | 'inspect' | 'repair'>('local');
  const [parentId, setParentId] = useState<string | undefined>(undefined);
  const [submitBusy, setSubmitBusy] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Fetch shifts from /api/shifts
  const fetchShifts = async (signal?: AbortSignal) => {
    try {
      const res = await fetch('/api/shifts', { signal });
      if (!res.ok) {
        throw new Error(`Failed to load shifts: ${res.statusText}`);
      }
      const json: ShiftsApiResponse = await res.json();
      setData(json);
      setError(null);
      return json;
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') {
        setError(err.message || 'Network error loading shifts');
      }
      return null;
    } finally {
      setLoading(false);
    }
  };

  // Initial load & hash navigation listener
  useEffect(() => {
    const controller = new AbortController();
    fetchShifts(controller.signal);

    const handleHashChange = () => {
      const hash = window.location.hash.replace('#', '');
      if (hash) {
        setSelectedId(hash);
        setIsCreating(false);
      } else {
        setSelectedId(null);
        setIsCreating(true);
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => {
      controller.abort();
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, []);

  // Poll every 2s when active shifts exist
  useEffect(() => {
    if (!data?.shifts.some((s) => s.state === 'queued' || s.state === 'running')) return;
    const controller = new AbortController();
    const interval = setInterval(() => {
      fetchShifts(controller.signal);
    }, 2000);

    return () => {
      controller.abort();
      clearInterval(interval);
    };
  }, [data?.shifts]);

  // Set initial selection or form state based on loaded shifts + hash
  useEffect(() => {
    if (!data) return;
    const hash = window.location.hash.replace('#', '');
    if (hash) {
      setSelectedId(hash);
      setIsCreating(false);
    } else if (data.shifts.length > 0 && !selectedId && !isCreating) {
      // Default to latest shift if no hash
      const latest = data.shifts[0];
      window.location.hash = latest.id;
    } else if (data.shifts.length === 0 && !isCreating) {
      if (!data.sample) setQuestion('');
      setIsCreating(true);
    }
  }, [data]);

  const handleSelectShift = (id: string) => {
    window.location.hash = id;
    setSelectedId(id);
    setIsCreating(false);
  };

  const handleNewShiftClick = () => {
    window.location.hash = '';
    setSelectedId(null);
    setIsCreating(true);
    setParentId(undefined);
    setSubmitError(null);
    setQuestion(data?.sample ? example : '');
    setMode('local');
  };

  // Handle shift actions: keep, discard, resume, cancel, narrow
  const handleAction = async (action: ActionType) => {
    if (!selectedId || !data) return;
    const shift = data.shifts.find((s) => s.id === selectedId);
    if (!shift) return;

    if (action === 'narrow') {
      // Prefill new form from selected question, mode inspect, parent id
      setQuestion(shift.question);
      setSubmitError(null);
      setMode(data.model ? 'inspect' : 'local');
      setParentId(shift.id);
      window.location.hash = '';
      setSelectedId(null);
      setIsCreating(true);
      return;
    }

    setActionBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/shifts/${selectedId}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        throw new Error(`Action '${action}' failed: ${res.statusText}`);
      }
      await fetchShifts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The action could not be completed');
    } finally {
      setActionBusy(false);
    }
  };

  // Submit new shift form
  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (question.length < 5 || question.length > 600) {
      setSubmitError('Question must be between 5 and 600 characters.');
      return;
    }
    setSubmitBusy(true);
    setSubmitError(null);

    try {
      const payload: { question: string; mode: string; parent?: string } = { question, mode };
      if (parentId) {
        payload.parent = parentId;
      }

      const res = await fetch('/api/shifts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        throw new Error(`Failed to start shift: ${res.statusText}`);
      }

      const newShift: Shift = await res.json();
      const updated = await fetchShifts();

      // Select the newly returned shift id
      if (newShift && newShift.id) {
        window.location.hash = newShift.id;
        setSelectedId(newShift.id);
        setIsCreating(false);
      } else if (updated && updated.shifts.length > 0) {
        const latest = updated.shifts[0];
        window.location.hash = latest.id;
        setSelectedId(latest.id);
        setIsCreating(false);
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to start shift');
    } finally {
      setSubmitBusy(false);
    }
  };

  const selectedShift = data?.shifts.find((s) => s.id === selectedId) || null;
  const isActive = selectedShift ? data?.active.includes(selectedShift.id) : false;

  const modelAvailable = data?.model ?? false;

  return (
    <div className="raisha-app widescreen-container">
      {/* Editorial Header */}
      <header className="raisha-header">
        <div className="raisha-brand">
          <svg className="sunrise-svg" viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
            <path
              d="M4 22h24M8 18c0-4.4 3.6-8 8-8s8 3.6 8 8M16 6V3M6.5 9.5l-2-2M25.5 9.5l2-2"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              fill="none"
            />
          </svg>
          <span className="wordmark">Raisha</span>
          <span className="subtitle">Overnight release review</span>
        </div>
        <div className="header-actions">
          <button className="new-shift-btn" onClick={handleNewShiftClick} type="button">
            <Plus size={16} /> New shift
          </button>
        </div>
      </header>

      {/* Main Two-Column Layout */}
      <div className="raisha-main-layout">
        {/* Narrow Aside: Shift history */}
        <aside className="shift-history-aside">
          <div className="aside-header">
            <h2>Shift History</h2>
          </div>

          {loading && !data && <div className="aside-loading">Loading shifts...</div>}

          {error && !data && (
            <div className="aside-error">
              <AlertCircle size={14} /> {error}
              <button onClick={() => fetchShifts()} className="retry-btn">
                Retry
              </button>
            </div>
          )}

          <div className="shift-list">
            {data?.shifts.map((shift) => {
              const isSel = shift.id === selectedId && !isCreating;
              const isAct = data.active.includes(shift.id);
              const dateStr = new Date(shift.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              });

              return (
                <button
                  type="button"
                  key={shift.id}
                  className={`shift-item ${isSel ? 'selected' : ''} ${isAct ? 'active-shift' : ''}`}
                  onClick={() => handleSelectShift(shift.id)}
                >
                  <div className="shift-item-top">
                    <span className="shift-mode-tag">{shift.mode}</span>
                    <span className={`state-pill state-${shift.state}`}>
                      {isAct && <span className="pulse-dot"></span>}
                      {shift.state}
                    </span>
                  </div>
                  <p className="shift-item-question">{shift.question}</p>
                  <div className="shift-item-footer">
                    <span className="shift-time">
                      <Clock size={12} /> {dateStr}
                    </span>
                    <ChevronRight size={14} className="chevron" />
                  </div>
                </button>
              );
            })}
            {data?.shifts.length === 0 && !loading && (
              <div className="empty-history">
                No shifts recorded yet. Start your first overnight review.
              </div>
            )}
          </div>
        </aside>

        {/* Right Main Area */}
        <main className="raisha-content-area">
          {error && data && (
            <div className="banner-error">
              <AlertCircle size={16} /> {error}
            </div>
          )}

          {isCreating ? (
            <div className="new-shift-card">
              <div className="form-header">
                <h2>What should Raisha check?</h2>
                <div className="context-pills">
                  {data?.source && (
                    <span className="context-pill">
                      <FileCode size={14} /> <code>{data.source}</code>
                    </span>
                  )}
                  {data?.cases !== undefined && (
                    <span className="context-pill">
                      <Layers size={14} /> {data.cases} contract cases
                    </span>
                  )}
                  {data?.sample && <span className="context-pill sample-badge">Sample mode</span>}
                </div>
              </div>

              <form onSubmit={handleCreateSubmit} className="new-shift-form">
                <div className="field-group">
                  <label htmlFor="question-input">
                    Assignment <span className="char-count">{question.length}/600</span>
                  </label>
                  <textarea
                    id="question-input"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    minLength={5}
                    maxLength={600}
                    required
                    rows={4}
                    placeholder="Enter what Raisha should check..."
                  />
                  <small className="field-help">
                    Only the configured file is in scope. Raisha never merges changes.
                  </small>
                </div>

                <div className="field-group">
                  <label>Permission</label>
                  <div className="radio-options">
                    <label className={`radio-label ${mode === 'local' ? 'checked' : ''}`}>
                      <input
                        type="radio"
                        name="mode"
                        value="local"
                        checked={mode === 'local'}
                        onChange={() => setMode('local')}
                      />
                      <div className="radio-content">
                        <strong>Local</strong>
                        <span>Checks only (no model required)</span>
                      </div>
                    </label>

                    <label
                      className={`radio-label ${!modelAvailable ? 'disabled' : ''} ${mode === 'inspect' ? 'checked' : ''}`}
                    >
                      <input
                        type="radio"
                        name="mode"
                        value="inspect"
                        checked={mode === 'inspect'}
                        onChange={() => modelAvailable && setMode('inspect')}
                        disabled={!modelAvailable}
                      />
                      <div className="radio-content">
                        <strong>Inspect</strong>
                        <span>Investigate with Omega {!modelAvailable && '(model offline)'}</span>
                      </div>
                    </label>

                    <label
                      className={`radio-label ${!modelAvailable ? 'disabled' : ''} ${mode === 'repair' ? 'checked' : ''}`}
                    >
                      <input
                        type="radio"
                        name="mode"
                        value="repair"
                        checked={mode === 'repair'}
                        onChange={() => modelAvailable && setMode('repair')}
                        disabled={!modelAvailable}
                      />
                      <div className="radio-content">
                        <strong>Repair</strong>
                        <span>Propose a patch with Tirion {!modelAvailable && '(model offline)'}</span>
                      </div>
                    </label>
                  </div>
                </div>

                {mode !== 'local' && (
                  <div className="consent-box">
                    <ShieldAlert size={18} className="consent-icon" />
                    <span>
                      {mode === 'repair'
                        ? 'Omega and Tirion receive the assignment, measurements and authorized sample files.'
                        : 'Omega receives the assignment, contract and measurements.'}
                    </span>
                  </div>
                )}

                {parentId && (
                  <div className="parent-indicator">
                    <span>
                      Based on shift <code>{parentId}</code>
                    </span>
                    <button type="button" onClick={() => setParentId(undefined)} className="clear-parent">
                      Clear parent
                    </button>
                  </div>
                )}

                {submitError && (
                  <div className="form-error">
                    <AlertCircle size={16} /> {submitError}
                  </div>
                )}

                <div className="form-actions">
                  <button
                    type="submit"
                    className="submit-shift-btn"
                    disabled={submitBusy || question.trim().length < 5 || Boolean(data?.active.length)}
                  >
                    {submitBusy
                      ? 'Starting shift…'
                      : data?.active.length
                        ? 'Another shift is running'
                        : 'Start shift'}
                  </button>
                </div>
              </form>
            </div>
          ) : selectedShift ? (
            <Brief
              key={selectedShift.id}
              s={selectedShift}
              action={handleAction}
              busy={actionBusy}
              active={isActive}
            />
          ) : (
            <div className="empty-selection">
              <p>Select a shift from history or start a new one.</p>
              <button className="new-shift-btn" onClick={handleNewShiftClick}>
                <Plus size={16} /> New shift
              </button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Main />);
