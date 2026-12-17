import { useState, useMemo } from 'react';
import {
  FileText,
  ChevronRight,
  ChevronDown,
  Search,
  Copy,
  Check,
  Download,
  Filter,
  FileCode,
} from 'lucide-react';

interface ChangesProps {
  patch: string;
  hash: string;
}

interface Hunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  content: string[];
}

interface FileDiff {
  oldPath: string;
  newPath: string;
  isNew: boolean;
  isDeleted: boolean;
  hunks: Hunk[];
  additions: number;
  removals: number;
}

export function Changes({ patch, hash }: ChangesProps) {
  const [collapsedFiles, setCollapsedFiles] = useState<Record<string, boolean>>({});
  const [showChangesOnly, setShowChangesOnly] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [copyError, setCopyError] = useState(false);
  const [copiedHash, setCopiedHash] = useState<boolean>(false);
  const [copiedPatch, setCopiedPatch] = useState<boolean>(false);

  // Parse unified diff string into structured FileDiff objects
  const files = useMemo(() => {
    if (!patch || typeof patch !== 'string') return [];

    const fileDiffs: FileDiff[] = [];
    const filePatches = patch.split(/(?=^--- (?:a\/|\/dev\/null))/m);

    for (const fp of filePatches) {
      if (!fp.trim()) continue;

      const lines = fp.split('\n');
      let oldPath = '';
      let newPath = '';
      let isNew = false;
      let isDeleted = false;
      const hunks: Hunk[] = [];
      let currentHunk: Hunk | null = null;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        if (line.startsWith('--- ')) {
          if (line === '--- /dev/null') {
            isNew = true;
            oldPath = '/dev/null';
          } else {
            oldPath = line.replace('--- a/', '').replace('--- ', '');
          }
        } else if (line.startsWith('+++ ')) {
          if (line === '+++ /dev/null') {
            isDeleted = true;
            newPath = '/dev/null';
          } else {
            newPath = line.replace('+++ b/', '').replace('+++ ', '');
          }
        } else if (line.startsWith('@@ ')) {
          if (currentHunk) {
            hunks.push(currentHunk);
          }
          const match = line.match(/@@ -(\d+),?(\d*) \+(\d+),?(\d*) @@/);
          if (match) {
            currentHunk = {
              oldStart: parseInt(match[1], 10),
              oldLines: match[2] ? parseInt(match[2], 10) : 1,
              newStart: parseInt(match[3], 10),
              newLines: match[4] ? parseInt(match[4], 10) : 1,
              content: [],
            };
          }
        } else if (currentHunk) {
          if (line.startsWith('+') || line.startsWith('-') || line.startsWith(' ')) {
            currentHunk.content.push(line);
          } else if (line.startsWith('\\ No newline')) {
            // ignore
          } else if (
            !line.startsWith('diff') &&
            !line.startsWith('index') &&
            !line.startsWith('---') &&
            !line.startsWith('+++')
          ) {
            // Sometimes context lines or trailing stuff can appear, push if inside hunk and starts with valid diff char
            // Actually standard diff lines always start with '+', '-', or ' '
          }
        }
      }

      if (currentHunk) {
        hunks.push(currentHunk);
      }

      // If paths weren't found via --- / +++, try fallback parsing from diff header
      if (!oldPath && !newPath) {
        const headerMatch = lines[0]?.match(/a\/(.+?) b\/(.+)/);
        if (headerMatch) {
          oldPath = headerMatch[1];
          newPath = headerMatch[2];
        } else {
          oldPath = 'unknown';
          newPath = 'unknown';
        }
      }

      if (oldPath === '/dev/null' && newPath) oldPath = newPath;
      if (newPath === '/dev/null' && oldPath) newPath = oldPath;

      // Calculate total additions and removals
      let additions = 0;
      let removals = 0;

      for (const hunk of hunks) {
        for (const l of hunk.content) {
          if (l.startsWith('+')) additions++;
          else if (l.startsWith('-')) removals++;
        }
      }

      fileDiffs.push({
        oldPath,
        newPath,
        isNew,
        isDeleted,
        hunks,
        additions,
        removals,
      });
    }

    return fileDiffs;
  }, [patch]);

  // Compute overall stats
  const totalStats = useMemo(() => {
    let additions = 0;
    let removals = 0;
    for (const f of files) {
      additions += f.additions;
      removals += f.removals;
    }
    return { additions, removals, filesCount: files.length };
  }, [files]);

  const toggleFile = (path: string) => {
    setCollapsedFiles((prev) => ({
      ...prev,
      [path]: !prev[path],
    }));
  };

  const handleCopyHash = async () => {
    if (!hash) return;
    try {
      await navigator.clipboard.writeText(hash);
      setCopyError(false);
    } catch {
      setCopyError(true);
      return;
    }
    setCopiedHash(true);
    setTimeout(() => setCopiedHash(false), 2000);
  };

  const handleCopyPatch = async () => {
    if (!patch) return;
    try {
      await navigator.clipboard.writeText(patch);
      setCopyError(false);
    } catch {
      setCopyError(true);
      return;
    }
    setCopiedPatch(true);
    setTimeout(() => setCopiedPatch(false), 2000);
  };

  const handleDownloadPatch = () => {
    if (!patch) return;
    const blob = new Blob([patch], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${hash ? hash.slice(0, 7) : 'changes'}.diff`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const shortHash = hash ? hash.slice(0, 7) : '';

  if (!patch || files.length === 0) {
    return (
      <div className="changes">
        <div className="tools">
          <div className="tools-left">
            <span className="file-badge">No changes to display</span>
          </div>
        </div>
        <div className="code empty-state">
          <FileText size={48} className="empty-icon" />
          <p>No diff patch provided or patch is empty.</p>
        </div>
      </div>
    );
  }

  // Filter files / hunks / lines based on searchQuery and showChangesOnly
  const filteredFiles = files
    .map((file) => {
      const displayPath = file.newPath !== '/dev/null' ? file.newPath : file.oldPath;

      // Filter hunks
      const filteredHunks = file.hunks
        .map((hunk) => {
          let oldNumber = hunk.oldStart,
            newNumber = hunk.newStart;
          const q = searchQuery.toLowerCase().trim();
          const content = hunk.content
            .map((line) => ({
              line,
              oldLineNum: line.startsWith('+') ? null : oldNumber++,
              newLineNum: line.startsWith('-') ? null : newNumber++,
            }))
            .filter(
              ({ line }) =>
                (!showChangesOnly || !line.startsWith(' ')) &&
                (displayPath.toLowerCase().includes(q) || line.toLowerCase().includes(q)),
            );
          return { ...hunk, content };
        })
        .filter((h) => h.content.length);
      return { ...file, displayPath, filteredHunks };
    })
    .filter((f) => f.filteredHunks.length);
  return (
    <div className="changes">
      {copyError && <p role="alert">Clipboard unavailable. Select the text instead.</p>}
      <div className="tools">
        <div className="tools-left">
          <button className="hash-badge" onClick={handleCopyHash} title="Copy full hash">
            <FileCode />
            {shortHash}
            {copiedHash ? <Check /> : <Copy />}
          </button>
          <div className="stats-badge">
            {totalStats.filesCount} files <span className="file-add">+{totalStats.additions}</span>{' '}
            <span className="file-rem">−{totalStats.removals}</span>
          </div>
        </div>
        <div className="tools-right">
          <div className="search-box">
            <Search />
            <input
              aria-label="Filter diff"
              placeholder="Filter lines or files"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <button
            className={showChangesOnly ? 'active' : ''}
            aria-pressed={showChangesOnly}
            onClick={() => setShowChangesOnly(!showChangesOnly)}
          >
            <Filter />
            Changes only
          </button>
          <button title="Copy patch" onClick={handleCopyPatch}>
            {copiedPatch ? <Check /> : <Copy />}
            {copiedPatch ? 'Copied' : 'Copy'}
          </button>
          <button title="Download .diff" onClick={handleDownloadPatch}>
            <Download />
            .diff
          </button>
        </div>
      </div>
      {filteredFiles.length === 0 && <p>No changes match the current filter.</p>}
      {filteredFiles.map((file) => (
        <div key={file.displayPath} className="file-section">
          <button
            className="file-header"
            onClick={() => toggleFile(file.displayPath)}
            aria-expanded={!collapsedFiles[file.displayPath]}
          >
            <span className="file-title-left">
              {collapsedFiles[file.displayPath] ? <ChevronRight /> : <ChevronDown />}
              {file.displayPath}
              {file.isNew && <span className="badge">new</span>}
            </span>
            <span className="file-title-right">
              <span className="file-add">+{file.additions}</span>
              <span className="file-rem">−{file.removals}</span>
            </span>
          </button>
          {!collapsedFiles[file.displayPath] && (
            <div className="file-body">
              {file.filteredHunks.map((hunk, index) => (
                <div key={index}>
                  <div className="hunk-header">
                    @@ -{hunk.oldStart},{hunk.oldLines} +{hunk.newStart},{hunk.newLines} @@
                  </div>
                  <table className="hunk-table">
                    <tbody>
                      {hunk.content.map(({ line, oldLineNum, newLineNum }, i) => (
                        <tr
                          key={i}
                          className={
                            line.startsWith('+')
                              ? 'line-row added'
                              : line.startsWith('-')
                                ? 'line-row removed'
                                : 'line-row'
                          }
                        >
                          <td className="gutter">{oldLineNum}</td>
                          <td className="gutter">{newLineNum}</td>
                          <td className="code-marker">{line[0]}</td>
                          <td className="code-content">
                            <pre>{line.slice(1)}</pre>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
