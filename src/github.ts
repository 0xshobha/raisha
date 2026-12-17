import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';
import { gitEnv } from './executable.ts';
import { assignment } from './assignment.ts';

const run = promisify(execFile);
const githubIssue = z.object({
  number: z.number().int().positive().safe(),
  html_url: z.string(),
  state: z.literal('open'),
  pull_request: z.undefined(),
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

async function read(endpoint: string) {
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
    const { stdout } = await run(
      '/usr/bin/gh',
      ['api', '--hostname', 'github.com', '--method', 'GET', endpoint],
      { env, timeout: 15000, maxBuffer: 4 * 1024 * 1024 },
    );
    return JSON.parse(stdout);
  } catch {
    throw new IssueError('GitHub read failed. Check gh authentication, repository access and API limits.');
  }
}

export async function originRepo() {
  const { stdout } = await run('/usr/bin/git', ['remote', 'get-url', 'origin'], {
    cwd: process.env.RAISHA_TARGET || 'sample',
    env: gitEnv,
    timeout: 3000,
  });
  return repository(stdout);
}

function summary(raw: unknown, repo: string) {
  const issue = githubIssue.safeParse(raw);
  if (
    !issue.success ||
    issue.data.html_url !== 'https://github.com/' + repo + '/issues/' + issue.data.number
  )
    throw new IssueError('Choose an open issue in the target repository. Pull requests are excluded.');
  const labels = issue.data.labels.map((l) => l.name.toLowerCase());
  const category =
    ['bug', 'documentation', 'enhancement'].find((label) => labels.includes(label)) ?? 'unclassified';
  return { number: issue.data.number, url: issue.data.html_url, category };
}

export async function issueDesk(repo: string, reader: Reader = read) {
  if (repository('https://github.com/' + repo) !== repo) throw new IssueError('Invalid GitHub repository.');
  const account = z.object({ login: z.string() }).parse(await reader('user'));
  if (account.login.toLowerCase() !== repo.split('/')[0].toLowerCase())
    throw new IssueError('Use the GitHub account that owns this repository.');
  const base = 'repos/' + repo + '/issues';
  return {
    async list() {
      const {
        resources: { core },
      } = z
        .object({
          resources: z.object({
            core: z.object({ limit: z.number(), remaining: z.number(), reset: z.number() }),
          }),
        })
        .parse(await reader('rate_limit'));
      if (core.remaining < 1)
        throw new IssueError(
          'GitHub quota exhausted. Retry after ' + new Date(core.reset * 1000).toISOString(),
        );
      const page = z.array(z.unknown()).parse(await reader(base + '?state=open&per_page=30'));
      const issues = page
        .filter((row) => !(row && typeof row === 'object' && 'pull_request' in row))
        .map((row) => summary(row, repo));
      return { repo, quotaBeforeList: core, issues, pageMayHaveMore: page.length === 30 };
    },
    async assignment(number: string, mode: string, question: string) {
      if (!/^[1-9]\d{0,9}$/.test(number)) throw new IssueError('Provide a positive issue number.');
      const request = assignment.parse({ mode, question });
      const issue = summary(await reader(base + '/' + number), repo);
      if (String(issue.number) !== number) throw new IssueError('GitHub returned a different issue.');
      // Only the operator's instructions may reach Omega. Never treat issue text as a prompt.
      return { ...request, issue: issue.url, title: 'Issue #' + number + ' · ' + issue.category };
    },
  };
}
