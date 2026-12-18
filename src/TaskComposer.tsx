import React, { useState } from 'react';
import type { Task } from './agenda-types.ts';
import { ist, morning } from './time.ts';
const wall = (due: number) => new Date(due + ist).toISOString().slice(0, 16);

export function TaskComposer({
  task,
  submit,
  cancel,
}: {
  task?: Task;
  submit: (data: object) => Promise<boolean>;
  cancel?: () => void;
}) {
  const [version] = useState(task?.version);
  const conflict = task?.version !== version;
  const [title, setTitle] = useState(task?.title ?? '');
  const [showDetails, setShowDetails] = useState(
    Boolean(task?.due || task?.note || task?.repeat || task?.starred),
  );
  const [due, setDue] = useState(task?.due ? wall(task.due) : '');
  const [note, setNote] = useState(task?.note ?? '');
  const [repeat, setRepeat] = useState(task?.repeat ?? 'once');
  const [starred, setStarred] = useState(task?.starred ?? false);
  const [busy, setBusy] = useState(false);

  const quick = (when: number) => {
    setDue(wall(when));
    setShowDetails(true);
  };
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (conflict || !title.trim() || title.length > 280) return;

    let dueEpoch: number | null = null;
    if (due) {
      dueEpoch = Date.parse(due + ':00+05:30');
    }

    if (repeat !== 'once' && !dueEpoch) {
      return;
    }

    setBusy(true);
    const data = {
      ...(task ? { action: 'edit', id: task.id, version } : { action: 'add' }),
      title,
      note,
      due: dueEpoch,
      repeat,
      starred,
    };
    const success = await submit(data);
    setBusy(false);

    if (success) {
      if (task) {
        cancel?.();
      } else {
        setTitle('');
        setDue('');
        setNote('');
        setRepeat('once');
        setStarred(false);
        setShowDetails(false);
      }
    }
  };

  return (
    <form className="task-form" onSubmit={handleSubmit}>
      {conflict && (
        <p className="routine-error" role="alert">
          This task changed elsewhere. Copy any edits you want to keep, then cancel and reopen it.
        </p>
      )}
      <div className="task-row">
        <input
          type="text"
          className="task-title-input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          aria-label="Task title"
          placeholder="What do you need to remember?"
          required
          maxLength={280}
          disabled={busy}
        />
        <button
          type="button"
          className="task-toggle-btn"
          aria-expanded={showDetails}
          onClick={() => setShowDetails(!showDetails)}
          disabled={busy}
        >
          {showDetails ? 'Less' : 'Details'}
        </button>
        <button
          type="submit"
          className="task-primary-btn primary"
          disabled={busy || conflict || !title.trim() || (repeat !== 'once' && !due)}
        >
          {task ? 'Save' : 'Add'}
        </button>
        {cancel && (
          <button type="button" className="task-cancel-btn" onClick={cancel} disabled={busy}>
            Cancel
          </button>
        )}
      </div>

      <div className="task-quick-row">
        <button
          type="button"
          className="task-quick-btn"
          onClick={() => quick(Date.now() + 3600000)}
          disabled={busy}
        >
          In 1 hour
        </button>
        <button
          type="button"
          className="task-quick-btn"
          onClick={() => quick(morning(Date.now(), 0) + 28800000)}
          disabled={busy}
        >
          Tomorrow at 8 IST
        </button>
      </div>

      {repeat !== 'once' && !due && <p role="status">Set a due time for this repeating task.</p>}
      {showDetails && (
        <div className="task-details">
          <div className="task-field">
            <label>
              Due (IST)
              <input
                type="datetime-local"
                className="task-due-input"
                value={due}
                onChange={(e) => setDue(e.target.value)}
                disabled={busy}
              />
            </label>
          </div>

          <div className="task-field">
            <textarea
              aria-label="Private task note"
              className="task-note-input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Note (up to 1200 chars)"
              maxLength={1200}
              disabled={busy}
            />
          </div>

          <div className="task-field">
            <label>
              Recurrence
              <select
                className="task-repeat-select"
                value={repeat}
                onChange={(e) => setRepeat(e.target.value as Task['repeat'])}
                disabled={busy}
              >
                <option value="once">Once</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="hourly">Hourly</option>
                <option value="weekdays">Weekdays</option>
              </select>
            </label>
          </div>

          <div className="task-field checkbox">
            <label>
              <input
                type="checkbox"
                className="task-starred-checkbox"
                checked={starred}
                onChange={(e) => setStarred(e.target.checked)}
                disabled={busy}
              />
              Starred
            </label>
          </div>
        </div>
      )}
    </form>
  );
}
