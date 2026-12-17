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

// Consume the declared hunk lengths before looking for the next file header.
// A source line can itself look like a paired "---" and "+++" header.
export function parsePatch(patch: string): FileDiff[] {
  const lines = patch.split('\n'),
    files: FileDiff[] = [];
  let file: FileDiff | undefined;
  for (let i = 0; i < lines.length;) {
    const line = lines[i++];
    if (!line || /^(diff --git |index |new file mode |deleted file mode )/.test(line)) continue;
    if (line.startsWith('--- ') && lines[i]?.startsWith('+++ ')) {
      const oldPath = line.slice(4).replace(/^a\//, ''),
        newPath = lines[i++].slice(4).replace(/^b\//, '');
      file = {
        oldPath,
        newPath,
        isNew: oldPath === '/dev/null',
        isDeleted: newPath === '/dev/null',
        hunks: [],
        additions: 0,
        removals: 0,
      };
      files.push(file);
      continue;
    }
    const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!match || !file) return [];
    const h: Hunk = {
      oldStart: +match[1],
      oldLines: Number(match[2] ?? 1),
      newStart: +match[3],
      newLines: Number(match[4] ?? 1),
      content: [],
    };
    let before = h.oldLines,
      after = h.newLines;
    while (before > 0 || after > 0) {
      const entry = lines[i++];
      if (!entry || ![' ', '+', '-'].includes(entry[0])) return [];
      if (entry[0] !== '+') before--;
      else file.additions++;
      if (entry[0] !== '-') after--;
      else file.removals++;
      if (before < 0 || after < 0) return [];
      h.content.push(entry);
      if (lines[i]?.startsWith('\\ No newline')) h.content.push(lines[i++]);
    }
    file.hunks.push(h);
  }
  return files.every((f) => f.hunks.length) ? files : [];
}
export function Changes({ patch, hash }: ChangesProps) {
  const [collapsedFiles, setCollapsedFiles] = useState<Record<string, boolean>>({});
  const [showChangesOnly, setShowChangesOnly] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [copyError, setCopyError] = useState(false);
  const [copiedHash, setCopiedHash] = useState<boolean>(false);
  const [copiedPatch, setCopiedPatch] = useState<boolean>(false);

  const files = useMemo(() => parsePatch(patch), [patch]);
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

  if (patch && !files.length)
    return (
      <section>
        <p>Showing the original diff. Its structure could not be verified.</p>
        <pre>{patch}</pre>
      </section>
    );
  if (!patch) {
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
              oldLineNum: /^[+\\]/.test(line) ? null : oldNumber++,
              newLineNum: /^[-\\]/.test(line) ? null : newNumber++,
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
