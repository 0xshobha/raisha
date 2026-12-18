import { check } from '../service/check';
const fields = [
  [
    'Steps to reproduce',
    /^(?:steps to reproduce|reproduction steps|reproduction|how to reproduce|repro steps)$/i,
  ],
  ['Expected result', /^expected(?: results?| behavio[u]r| outcome| output)?$/i],
  ['Actual result', /^(?:actual|observed)(?: results?| behavio[u]r| outcome| output)?$/i],
  ['Environment', /^(?:environment|versions?|system info(?:rmation)?|platform)$/i],
] as const;

function tableRow(line: string) {
  const text = line.trim();
  return text.includes('|')
    ? text
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((cell) => cell.trim())
    : [];
}
function measurements(lines: string[]) {
  const tables = lines.flatMap((line, i) => {
    const labels = tableRow(line);
    if (labels.length !== 3) return [];
    const header = labels.join(',').toLowerCase();
    if (!['input,expected,actual', 'input,expected,observed'].includes(header)) return [];
    const divider = tableRow(lines[i + 1] ?? '');
    if (divider.length !== 3 || !divider.every((v) => /^:?-{3,}:?$/.test(v))) return [];
    return [i + 2];
  });
  if (!tables.length) return;
  if (tables.length > 1) return { message: 'Multiple tables found. Check one table at a time.' };
  const rows: string[] = [];
  for (let i = tables[0]; i < lines.length && lines[i].includes('|'); i++) {
    const cells = tableRow(lines[i]);
    if (cells.length !== 3 || !cells.every((v) => /^\d{1,10}$/.test(v)))
      return { message: 'Check the table. Each row needs three nonnegative integers.' };
    rows.push(cells.join(','));
  }
  try {
    return check(rows.join('\n'));
  } catch (error) {
    return { message: error instanceof Error ? error.message : 'Invalid measurement table.' };
  }
}

function visibleLines(body: string) {
  let fence = '';
  return body
    .replaceAll(/<!--[\s\S]*?-->/g, '')
    .split('\n')
    .map((line) => {
      const trimmed = line.trimStart();
      if (fence) {
        if (trimmed.startsWith(fence) && !trimmed.slice(fence.length).trim()) fence = '';
        return '';
      }
      fence = /^(?:`{3,}|~{3,})/.exec(trimmed)?.[0] ?? '';
      return fence ? '' : line;
    });
}
export function inspectText(body: string) {
  if (!body.trim() || body.length > 65536) throw Error('Enter a report up to 65,536 characters.');
  const lines = visibleLines(body);
  const evidence = sections(lines);
  return {
    evidence,
    missing: evidence.filter((row) => !row.excerpt).map((row) => row.name),
    measurement: measurements(lines),
  };
}
function sections(lines: string[]) {
  const notes = fields.map(() => [] as string[]);
  let active = -1;
  for (const line of lines) {
    if (line.includes('|')) continue;
    const clean = line
      .trim()
      .replace(/^#+\s*/, '')
      .replaceAll('**', '');
    const colon = clean.indexOf(':');
    const name = colon < 0 ? clean : clean.slice(0, colon).trim();
    const index = fields.findIndex(([, pattern]) => pattern.test(name));
    if (index >= 0 || line.trimStart().startsWith('#')) active = index;
    const value = index < 0 ? clean : colon < 0 ? '' : clean.slice(colon + 1).trim();
    if (active >= 0 && value && !/^(?:_?no response_?|n\/?a|tbd|none|\x60{3}.*)$/i.test(value))
      notes[active].push(value);
  }
  return fields.map(([name], i) => ({ name, excerpt: notes[i].join(' ').slice(0, 220) }));
}

export async function inspectIssue(input: string, request = fetch) {
  const match = /^https:\/\/github\.com\/([\w-]{1,39})\/([\w.-]{1,100})\/issues\/([1-9]\d{0,9})\/?$/i.exec(
    input.trim(),
  );
  if (!match || /^\.+$/.test(match[2])) throw Error('Paste a public GitHub issue URL ending in /issues/123.');
  const path = match[1] + '/' + match[2] + '/issues/' + match[3];
  const response = await request('https://api.github.com/repos/' + path, {
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  });
  if ([403, 429].includes(response.status)) throw Error('GitHub limited this request. Try again later.');
  if (!response.ok) throw Error('GitHub could not provide this public issue. Check the link.');
  const data = await response.json();
  if (data?.pull_request) throw Error('That is a pull request. Choose a bug report instead.');
  const url = 'https://github.com/' + path;
  if (
    data?.html_url?.toLowerCase() !== url.toLowerCase() ||
    data.number !== Number(match[3]) ||
    typeof data.title !== 'string' ||
    !['open', 'closed'].includes(data.state) ||
    !(data.body === null || typeof data.body === 'string')
  )
    throw Error('GitHub returned a different or incomplete record.');
  const report = inspectText(data.body?.trim() || '<!-- empty -->');
  return {
    url,
    title: data.title,
    state: data.state,
    ...report,
  };
}
