import { useState, useMemo } from 'react';
import { Search, Clock, Calendar, AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react';
import type { Shift } from './store.ts';

interface ActivityProps {
  s: Shift;
}

export function belongs(step: string, group: string) {
  if (group === 'agent')
    return (
      step.startsWith('workflow_') || ['assessment', 'patch', 'after', 'correction-checked'].includes(step)
    );
  if (group === 'recovery')
    return ['restart', 'resume', 'retry', 'integrity', 'failed', 'cancelled'].includes(step);
  if (group === 'decisions')
    return ['decision', 'owner', 'gate', 'candidate-gate', 'intent', 'correction-intent', 'scope'].includes(
      step,
    );
  return true;
}
export const eventNames: Record<string, string> = {
  workflow_inspect: 'Investigator',
  workflow_review: 'Reviewer',
  workflow_verify: 'Verification',
  workflow_input: 'Assignment',
  workflow_final: 'Handoff',
  after: 'Regression checks',
  intent: 'Repair intent recorded',
  'correction-intent': 'Correction intent recorded',
  'correction-checked': 'Correction checked',
  patch: 'Patch saved',
  start: 'Shift started',
  restart: 'Automatic local recovery',
  resume: 'Resumed from checkpoint',
  assessment: 'Investigation saved',
  owner: 'Owner decision',
  gate: 'Base gate',
  review: 'Review completed',
  decision: 'Release decision',
  scope: 'Permission',
  baseline: 'Original measurements',
};
export function Activity({ s }: ActivityProps) {
  const [oldest, order] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState<string>('all');
  const [expandedEvents, setExpandedEvents] = useState<Record<string, boolean>>({});

  const toggleExpand = (index: number) => {
    setExpandedEvents((prev) => ({
      ...prev,
      [index]: !prev[index],
    }));
  };

  const formatTimestamp = (isoString: string) => {
    try {
      const date = new Date(isoString);
      return date.toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        fractionalSecondDigits: 3,
      });
    } catch {
      return isoString;
    }
  };

  const getElapsedSinceCreation = (isoString: string) => {
    try {
      const created = new Date(s.createdAt).getTime();
      const current = new Date(isoString).getTime();
      const diffMs = Math.max(0, current - created);
      const secs = Math.floor(diffMs / 1000) % 60;
      const mins = Math.floor(diffMs / (1000 * 60)) % 60;
      const hrs = Math.floor(diffMs / (1000 * 60 * 60));

      if (hrs > 0) {
        return `${hrs}h ${mins}m ${secs}s`;
      }
      if (mins > 0) {
        return `${mins}m ${secs}s`;
      }
      return `${secs}s`;
    } catch {
      return '';
    }
  };

  const filteredEvents = useMemo(() => {
    if (!s.events) return [];

    // Sort newest first
    const sorted = oldest ? [...s.events] : [...s.events].reverse();

    return sorted.filter((event) => {
      // Filter by search query
      const matchesSearch =
        event.step.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (eventNames[event.step] ?? '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        event.detail.toLowerCase().includes(searchQuery.toLowerCase()) ||
        event.at.toLowerCase().includes(searchQuery.toLowerCase());

      if (!matchesSearch) return false;

      return belongs(event.step, selectedFilter);
    });
  }, [s.events, searchQuery, selectedFilter, oldest]);

  return (
    <div className="activity">
      <div className="activity-header">
        <h2>Shift Activity Timeline</h2>
        <div className="activity-meta">
          <span className="meta-item">
            <Calendar size={14} /> Created: {new Date(s.createdAt).toLocaleString()}
          </span>
          <span className="meta-item">
            <Clock size={14} /> Total Events: {s.events?.length || 0}
          </span>
        </div>
      </div>

      <div className="activity-controls">
        <div className="search-box">
          <Search size={16} />
          <input
            type="text"
            placeholder="Search events"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div className="filter-buttons">
          <button onClick={() => order(!oldest)}>{oldest ? 'Oldest first' : 'Newest first'}</button>
          <button
            className={selectedFilter === 'all' ? 'active' : ''}
            onClick={() => setSelectedFilter('all')}
          >
            All
          </button>
          <button
            className={selectedFilter === 'agent' ? 'active' : ''}
            onClick={() => setSelectedFilter('agent')}
          >
            Agent steps
          </button>
          <button
            className={selectedFilter === 'recovery' ? 'active' : ''}
            onClick={() => setSelectedFilter('recovery')}
          >
            Recovery
          </button>
          <button
            className={selectedFilter === 'decisions' ? 'active' : ''}
            onClick={() => setSelectedFilter('decisions')}
          >
            Decisions
          </button>
        </div>
      </div>

      <div className="events-timeline">
        {filteredEvents.length === 0 ? (
          <div className="no-events">
            <AlertCircle size={24} />
            <p>No activity events match your filter criteria.</p>
          </div>
        ) : (
          filteredEvents.map((event, originalIndex) => {
            originalIndex = s.events.indexOf(event);
            const isResumed = event.step === 'resume';
            const isExpanded = !!expandedEvents[originalIndex];

            return (
              <div key={originalIndex} className={`event ${isResumed ? 'resumed' : ''}`}>
                <div className="event-marker">
                  {isResumed ? <RefreshCw size={14} /> : <CheckCircle2 size={14} />}
                </div>

                <div className="event-content">
                  <div className="event-header-row">
                    <span className="event-step">
                      {eventNames[event.step] ?? event.step.replaceAll('_', ' ')}
                    </span>
                    <div className="event-timestamps">
                      <span className="timestamp" title="Local time with seconds">
                        {formatTimestamp(event.at)}
                      </span>
                      <span className="elapsed" title="Elapsed since shift creation">
                        +{getElapsedSinceCreation(event.at)}
                      </span>
                    </div>
                  </div>

                  <p className="event-detail">
                    {event.step.startsWith('workflow_')
                      ? event.detail.split(' · ')[0].replace('workflow.step.', '')
                      : event.step === 'resume'
                        ? 'Recovered the saved workflow without starting a new shift.'
                        : event.step === 'start'
                          ? 'Saved the worker identity.'
                          : event.detail}
                  </p>

                  <div className="event-footer">
                    <button className="expand-toggle" onClick={() => toggleExpand(originalIndex)}>
                      {isExpanded ? 'Hide Raw Data' : 'Expand Raw Data'}
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="raw-data-box">
                      <pre>
                        <code>{JSON.stringify(event, null, 2)}</code>
                      </pre>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
