import React, { useState, useMemo } from 'react';
import type { Shift } from './store.ts';
import { csv } from './evidence.ts';
import {
  CheckCircle2,
  XCircle,
  ChevronDown,
  ChevronRight,
  Download,
  Filter,
  ArrowUpDown,
} from 'lucide-react';

interface ChecksProps {
  s: Shift;
}

type FilterTab = 'all' | 'originally_failed' | 'still_failing' | 'fixed' | 'regressed';

export function comparisonRows(s: Pick<Shift, 'baseline' | 'after'>) {
  const pending = [...(s.after ?? [])];
  const pairs = (s.baseline ?? []).map((b) => {
    const i = pending.findIndex((a) => a.input === b.input && a.expected === b.expected);
    const a = i < 0 ? undefined : pending.splice(i, 1)[0];
    return { ...b, originalActual: b.actual, proposalActual: a?.actual ?? null };
  });
  return [...pairs, ...pending.map((a) => ({ ...a, originalActual: null, proposalActual: a.actual }))].map(
    (row, id) => {
      const { expected, originalActual: b, proposalActual: a } = row;
      const originallyFailed = b !== null && b !== expected;
      const paired = b !== null && a !== null;
      return {
        ...row,
        id,
        originallyFailed,
        passed: (a ?? b) === expected,
        stillFailing: paired && originallyFailed && a !== expected,
        regressed: paired && !originallyFailed && a !== expected,
        fixed: paired && originallyFailed && a === expected,
        unchanged: paired && !originallyFailed && a === expected,
      };
    },
  );
}

export function Checks({ s }: ChecksProps) {
  const [filter, setFilter] = useState<FilterTab>('all');
  const [sortAsc, setSortAsc] = useState(true);
  const [expandedRows, setExpandedRows] = useState<Record<number, boolean>>({});

  const rows = useMemo(() => comparisonRows(s), [s.baseline, s.after]);
  // Filter rows
  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (filter === 'originally_failed') return r.originallyFailed;
      if (filter === 'still_failing') return r.stillFailing;
      if (filter === 'regressed') return r.regressed;
      if (filter === 'fixed') return r.fixed;
      return true;
    });
  }, [rows, filter]);

  // Sort rows by input
  const sortedRows = useMemo(() => {
    return [...filteredRows].sort((a, b) => {
      return sortAsc ? a.input - b.input : b.input - a.input;
    });
  }, [filteredRows, sortAsc]);

  const toggleRow = (id: number) => {
    setExpandedRows((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleDownloadCsv = () => {
    const csvContent = csv(s);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `checks-report-${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="checks">
      <div className="tools">
        <div className="filter-group">
          <Filter className="lucide" size={16} />
          <button
            className={`checks-btn ${filter === 'all' ? 'active' : ''}`}
            onClick={() => setFilter('all')}
          >
            All ({rows.length})
          </button>
          <button
            className={`checks-btn ${filter === 'originally_failed' ? 'active' : ''}`}
            onClick={() => setFilter('originally_failed')}
          >
            Originally failed ({rows.filter((r) => r.originallyFailed).length})
          </button>
          {s.after && (
            <>
              {' '}
              <button
                className={`checks-btn ${filter === 'still_failing' ? 'active' : ''}`}
                onClick={() => setFilter('still_failing')}
              >
                Still failing ({rows.filter((r) => r.stillFailing).length})
              </button>
              <button
                className={`checks-btn ${filter === 'fixed' ? 'active' : ''}`}
                onClick={() => setFilter('fixed')}
              >
                Fixed ({rows.filter((r) => r.fixed).length})
              </button>
              <button
                className={filter === 'regressed' ? 'checks-btn active' : 'checks-btn'}
                onClick={() => setFilter('regressed')}
              >
                Regressed ({rows.filter((r) => r.regressed).length})
              </button>
            </>
          )}
        </div>

        <div className="action-group">
          <button className="checks-btn" onClick={() => setSortAsc(!sortAsc)} title="Sort by input">
            <ArrowUpDown size={14} /> Input {sortAsc ? 'ASC' : 'DESC'}
          </button>
          <button className="checks-btn primary" onClick={handleDownloadCsv} title="Download CSV report">
            <Download size={14} /> Export CSV
          </button>
        </div>
      </div>

      <div className="tableWrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: '40px' }}></th>
              <th>Input</th>
              <th>Expected</th>
              <th>Original</th>
              <th>Proposal</th>
              <th>Status</th>
              <th>Category</th>
            </tr>
          </thead>
          <tbody>
            {sortedRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="empty-state">
                  No checks match the selected filter.
                </td>
              </tr>
            ) : (
              sortedRows.map((row) => {
                const isExpanded = !!expandedRows[row.id];
                return (
                  <React.Fragment key={row.id}>
                    <tr className="clickable-row">
                      <td>
                        <button
                          onClick={() => toggleRow(row.id)}
                          aria-label={'Details for ' + row.input}
                          aria-expanded={!!isExpanded}
                        >
                          {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        </button>
                      </td>
                      <td>
                        <code>{row.input}</code>
                      </td>
                      <td>
                        <code>{row.expected}</code>
                      </td>
                      <td>
                        <code>{row.originalActual !== null ? row.originalActual : 'N/A'}</code>
                      </td>
                      <td>
                        <code>{row.proposalActual ?? '—'}</code>
                      </td>
                      <td>
                        {row.passed ? (
                          <span className="good">
                            <CheckCircle2 size={14} /> Pass
                          </span>
                        ) : (
                          <span className="bad">
                            <XCircle size={14} /> Fail
                          </span>
                        )}
                      </td>
                      <td>
                        {row.fixed && <span className="checks-chip fixed">Fixed</span>}
                        {row.stillFailing && <span className="checks-chip failing">Still failing</span>}
                        {row.regressed && <span className="bad">Regressed</span>}
                        {row.proposalActual === null && 'Original only'}
                        {row.originalActual === null && 'Proposal only'}
                        {row.unchanged && <span className="checks-chip passed">Passed</span>}
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="detail-row">
                        <td colSpan={7}>
                          <div className="detail-content">
                            <strong>
                              Input {row.input} · expected {row.expected}
                            </strong>
                            <p>
                              Original {row.originalActual ?? 'not measured'} · Proposal{' '}
                              {row.proposalActual ?? 'not measured'}
                            </p>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {s.regression && (s.regression.before || s.regression.after) && (
        <details>
          <summary>Regression test logs</summary>
          <h3>Original</h3>
          <pre>{s.regression.before}</pre>
          <h3>Proposal</h3>
          <pre>{s.regression.after}</pre>
        </details>
      )}
    </div>
  );
}
