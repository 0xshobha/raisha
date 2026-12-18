import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';
import { gitEnv } from './executable.ts';
import { assignment } from './assignment.ts';
import type { Shift } from './store.ts';

const run = promisify(execFile);
const githubIssue = z.object({
  number: z.number().int().positive().safe(),
  html_url: z.string(),
  state: z.literal('open'),
  pull_request: z.undefined(),
  title: z.string().optional(),
  labels: z.array(z.object({ name: z.string() })),
});
type Reader = (endpoint: string) => Promise<unknown>;

export class IssueError extends Error {}

export function repository(remote: string) {
  const match =
    /^(?:https:\/\/(?:[\w-]+@)?github\.com\/|git@github\.com:)([a-zA-Z0-9-]{1,39})\/([\w.-]{1,100})$/.exec(
      remote.trim(),
    );
  const name = match?.[2].replace(/\.git$/i, '');
  if (!match || !name || /^\.+$/.test(name))
    throw new IssueError('Use a GitHub origin for your authorized checkout.');
  return match[1] + '/' + name;
}

async function github(endpoint: string, payload?: string) {
  // gh handles its own credential store. Never request a token from it or log provider errors.
  const env: NodeJS.ProcessEnv = {
    PATH: '/usr/bin:/bin',
    GH_PROMPT_DISABLED: '1',
    GH_NO_UPDATE_NOTIFIER: '1',
  };
  for (const key of [
    'HOME',
    'GH_CONFIG_DIR',
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'XDG_CONFIG_HOME',
    'XDG_RUNTIME_DIR',
    'DBUS_SESSION_BUS_ADDRESS',
  ]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  try {
    const response = run(
      '/usr/bin/gh',
      [
        'api',
        '--hostname',
        'github.com',
        '--method',
        payload ? 'POST' : 'GET',
        endpoint,
        ...(payload ? ['--input', '-'] : []),
      ],
      { env, timeout: 15000, maxBuffer: 4 * 1024 * 1024 },
    );
    if (payload) response.child.stdin?.end(payload);
    return JSON.parse((await response).stdout);
  } catch {
    if (payload) throw new IssueError('Draft outcome unknown. Inspect open pull requests before retrying.');
    throw new IssueError('GitHub read failed. Check gh authentication, repository access and API limits.');
  }
}

const read: Reader = (endpoint) => github(endpoint);

export async function originRepo() {
  const { stdout } = await run('/usr/bin/git', ['remote', 'get-url', 'origin'], {
    cwd: process.env.RAISHA_TARGET || 'sample',
    env: gitEnv,
    timeout: 3000,
  });
  return repository(stdout);
}

function parseIssue(raw: unknown, repo: string) {
  const issue = githubIssue.safeParse(raw);
  if (
    !issue.success ||
    issue.data.html_url !== 'https://github.com/' + repo + '/issues/' + issue.data.number
  )
    throw new IssueError('Choose an open issue in the target repository. Pull requests are excluded.');
  const labels = issue.data.labels.map((l) => l.name.toLowerCase());
  const category =
    ['bug', 'documentation', 'enhancement'].find((label) => labels.includes(label)) ?? 'unclassified';
  const title = issue.data.title?.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ');
  return { summary: { number: issue.data.number, url: issue.data.html_url, category }, labels, title };
}

const quotaSchema = z.object({
  resources: z.object({
    core: z.object({
      limit: z.number().int().nonnegative(),
      remaining: z.number().int().nonnegative(),
      reset: z.number().int().nonnegative().max(8640000000000),
    }),
  }),
});
type Issue = ReturnType<typeof parseIssue>;
type Review = Pick<Shift, 'id' | 'issue' | 'state' | 'digest'>;
const urgency = [
  ['p0', 'critical', 'urgent', 'priority: critical'],
  ['p1', 'high priority', 'priority: high'],
  ['p2', 'priority: medium'],
  ['p3', 'low priority', 'priority: low'],
];
function priority(issue: Issue) {
  const rank = urgency.findIndex((group) => group.some((label) => issue.labels.includes(label)));
  return rank < 0 ? 'unmarked' : 'p' + rank;
}
function triageRows(items: Issue[], reviews: Review[], digest: string) {
  const groups = new Map<string, number[]>();
  for (const { title, summary } of items) {
    if (!title) continue;
    const numbers = groups.get(title) ?? [];
    numbers.push(summary.number);
    groups.set(title, numbers);
  }
  return items
    .map((issue) => {
      const { summary, title, labels } = issue;
      const previous = reviews.find((s) => s.issue === summary.url);
      const matches = title ? (groups.get(title) ?? []) : [];
      const blocked = labels.includes('blocked') || labels.includes('on hold');
      return {
        ...summary,
        priority: priority(issue),
        blocked,
        possibleDuplicates: matches.filter((n) => n !== summary.number).sort((a, b) => a - b),
        recentShift: previous
          ? { id: previous.id, state: previous.state, sameContract: previous.digest === digest }
          : null,
      };
    })
    .sort(
      (a, b) =>
        Number(a.blocked) - Number(b.blocked) ||
        a.priority.localeCompare(b.priority) ||
        Number(b.category === 'bug') - Number(a.category === 'bug') ||
        a.number - b.number,
    );
}

export async function issueDesk(repo: string, reader: Reader = read) {
  if (repository('https://github.com/' + repo) !== repo) throw new IssueError('Invalid GitHub repository.');
  const account = z.object({ login: z.string() }).parse(await reader('user'));
  if (account.login.toLowerCase() !== repo.split('/')[0].toLowerCase())
    throw new IssueError('Use the GitHub account that owns this repository.');
  const base = 'repos/' + repo + '/issues';
  async function quota() {
    const {
      resources: { core },
    } = quotaSchema.parse(await reader('rate_limit'));
    if (core.remaining < 1)
      throw new IssueError(
        'GitHub quota exhausted. Retry after ' + new Date(core.reset * 1000).toISOString(),
      );
    return core;
  }
  async function readPage(number: number) {
    const suffix = number === 1 ? '' : '&page=' + number;
    const page = z
      .array(z.unknown())
      .max(30)
      .parse(await reader(base + '?state=open&per_page=30' + suffix));
    const items = page
      .filter((row) => !(row && typeof row === 'object' && 'pull_request' in row))
      .map((row) => parseIssue(row, repo));
    return { items, full: page.length === 30 };
  }
  return {
    async list() {
      const core = await quota();
      const { items, full } = await readPage(1);
      return { repo, quotaBeforeList: core, issues: items.map((i) => i.summary), pageMayHaveMore: full };
    },
    async triage(reviews: Review[], digest: string) {
      const core = await quota();
      const found = new Map<number, Issue>();
      const cap = Math.min(5, core.remaining);
      let pages = 0,
        full = true;
      while (full && pages < cap) {
        const page = await readPage(++pages);
        for (const item of page.items) found.set(item.summary.number, item);
        full = page.full;
      }
      return {
        repo,
        quotaBeforeList: core,
        pages,
        pageMayHaveMore: full,
        issues: triageRows([...found.values()], reviews, digest),
      };
    },
    async assignment(number: string, mode: string, question: string) {
      if (!/^[1-9]\d{0,9}$/.test(number)) throw new IssueError('Provide a positive issue number.');
      const request = assignment.parse({ mode, question });
      const issue = parseIssue(await reader(base + '/' + number), repo).summary;
      if (String(issue.number) !== number) throw new IssueError('GitHub returned a different issue.');
      // Only the operator's instructions may reach Omega. Never treat issue text as a prompt.
      return { ...request, issue: issue.url, title: 'Issue #' + number + ' · ' + issue.category };
    },
  };
}

// The caller must already have published an isolated branch. Never push or merge here.
export async function draftRequest(
  repo: string,
  s: Shift,
  branch: string,
  sha: string,
  approval: string,
  reader: Reader = read,
  send: (path: string, payload: string) => Promise<unknown> = github,
) {
  const gate = s.candidateGate;
  if (
    !/^[a-f0-9]{40}$/.test(sha) ||
    !/^raisha\/[a-zA-Z0-9_-]+$/.test(branch) ||
    approval !== '--approve-draft=' + repo + '@' + sha ||
    s.invalid ||
    s.owner !== 'keep' ||
    s.state !== 'review' ||
    !s.review ||
    gate?.revision !== sha ||
    gate?.branch !== branch ||
    gate?.state !== 'passed' ||
    !gate.analysisId
  )
    throw new IssueError(
      'Draft requires a kept review, matching quality gate and explicit repository and commit approval.',
    );
  const desk = await issueDesk(repo, reader);
  const number = s.issue?.split('/').at(-1);
  if (!number || s.issue !== 'https://github.com/' + repo + '/issues/' + number)
    throw new IssueError('Select an open issue from this repository.');
  await desk.assignment(number, 'local', 'Check draft scope');
  const base = 'repos/' + repo;
  const head = repo.split('/')[0] + ':' + branch;
  const existing = await reader(base + '/pulls?state=open&head=' + encodeURIComponent(head));
  if (!Array.isArray(existing) || existing.length)
    throw new IssueError('Check existing pull requests for this branch.');
  const tip = async (ref: string) =>
    z.object({ sha: z.string() }).parse(await reader(base + '/commits/' + encodeURIComponent(ref))).sha;
  if ((await tip('main')) !== s.revision || (await tip(branch)) !== sha)
    throw new IssueError('Remote branch moved. Repeat verification.');
  const body = JSON.stringify({
    base: 'main',
    head: branch,
    draft: true,
    title: 'Review numerical correction for #' + number,
    body:
      'Related to #' +
      number +
      '. Regression and contract checks passed locally. SonarQube checked ' +
      sha +
      '. Review the proposed diff before merging.',
  });
  const result = z
    .object({
      draft: z.literal(true),
      number: z.number().int().positive(),
      head: z.object({ sha: z.string() }),
      base: z.object({ sha: z.string() }),
    })
    .safeParse(await send(base + '/pulls', body));
  if (!result.success || result.data.head.sha !== sha || result.data.base.sha !== s.revision)
    throw new IssueError('Draft response or revisions changed. Inspect GitHub before retrying.');
  return 'https://github.com/' + repo + '/pull/' + result.data.number;
}
