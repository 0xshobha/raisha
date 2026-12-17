import { routineTime } from './time.ts';
import { useState, useEffect, useRef } from 'react';

interface GoalDraftProps {
  submit: (input: object) => Promise<boolean>;
  busy: boolean;
  close: () => void;
}

export function GoalDraft({ submit, busy, close }: GoalDraftProps) {
  const [goal, setGoal] = useState('');
  const [titles, setTitles] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDrafting, setIsDrafting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const handleDraft = async () => {
    if (!goal.trim()) return;
    setIsDrafting(true);
    setError(null);
    try {
      request.current = new AbortController();
      const res = await fetch('/api/goal', {
        signal: request.current.signal,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal }),
      });
      if (!res.ok) {
        if (res.status === 429) {
          const { retryAt } = await res.json();
          if (Number.isSafeInteger(retryAt) && retryAt > 0 && retryAt < 8640000000000000) {
            setError('Daily planning quota reached. Try after ' + routineTime(retryAt) + '.');
            return;
          }
        }
        setError(
          res.status === 429
            ? 'Wait ten seconds before another draft.'
            : 'Could not draft tasks. Check the model connection and try again.',
        );
        return;
      }
      const data = await res.json();
      if (
        data &&
        Array.isArray(data.titles) &&
        data.titles.every((item: unknown) => typeof item === 'string')
      ) {
        setTitles(data.titles);
      } else {
        throw new Error('Invalid response format');
      }
    } catch {
      setError('No task list returned. Try again.');
    } finally {
      setIsDrafting(false);
    }
  };

  const handleTitleChange = (index: number, value: string) => {
    if (!titles) return;
    const updated = [...titles];
    updated[index] = value;
    setTitles(updated);
  };

  const handleRemove = (index: number) => {
    if (!titles) return;
    setTitles(titles.filter((_, i) => i !== index));
  };

  const handleSave = async () => {
    if (!titles || titles.length === 0) return;
    setIsSaving(true);
    setError(null);
    try {
      const success = await submit({ action: 'import', text: JSON.stringify(titles) });
      if (success) {
        close();
      } else {
        setError('Could not save tasks. Your draft is still here.');
      }
    } catch {
      setError('Could not save tasks.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="day-import">
      {error && (
        <div role="alert" className="routine-error">
          {error}
        </div>
      )}

      {titles === null ? (
        <div>
          <p>
            Only this goal goes to Gemini via Omega. Model charges may apply. Review the list before saving.
          </p>
          <textarea
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            maxLength={450}
            aria-label="Your goal"
            placeholder="What would you like to accomplish?"
            rows={3}
            disabled={busy || isDrafting}
          />
          <div className="routine-actions">
            <button
              type="button"
              className="primary"
              onClick={handleDraft}
              disabled={busy || isDrafting || !goal.trim()}
            >
              {isDrafting ? 'Drafting…' : 'Draft tasks'}
            </button>
            <button type="button" className="outlined" onClick={close} disabled={busy}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div>
          <h3>Review and edit tasks</h3>
          {titles.map((title, index) => (
            <div key={index} className="draft-row">
              <textarea
                rows={2}
                aria-label={'Step ' + (index + 1)}
                value={title}
                maxLength={160}
                onChange={(e) => handleTitleChange(index, e.target.value)}
                disabled={busy || isSaving}
              />
              <button
                type="button"
                className="outlined"
                onClick={() => handleRemove(index)}
                disabled={busy || isSaving}
              >
                Remove
              </button>
            </div>
          ))}
          <div className="routine-actions">
            <button
              type="button"
              className="primary"
              onClick={handleSave}
              disabled={busy || isSaving || titles.length === 0 || titles.some((t) => !t.trim())}
            >
              {isSaving ? 'Saving…' : 'Save tasks'}
            </button>
            <button
              type="button"
              className="outlined"
              onClick={() => setTitles(null)}
              disabled={busy || isSaving}
            >
              Edit goal
            </button>
            <button type="button" className="outlined" onClick={close} disabled={busy || isSaving}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
