import { z } from 'zod';
import type { checkGate } from './gate.ts';
type Gate = Awaited<ReturnType<typeof checkGate>> & { completedAt?: string; checkedRevision?: string };
export const runUrl = /^https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/runs\/([1-9]\d{0,15})$/;
const runSchema = z.object({
  id: z.number().int().safe(),
  app: z.object({ id: z.literal(12526), slug: z.literal('sonarqubecloud') }),
  name: z.literal('SonarCloud Code Analysis'),
  head_sha: z.string().regex(/^[a-f0-9]{40}$/),
  status: z.literal('completed'),
  conclusion: z.string(),
  completed_at: z.string().datetime(),
  details_url: z.string().url(),
  output: z.object({ title: z.string() }),
});

function matchesProject(details: string, key: string) {
  const url = new URL(details);
  return (
    url.origin === 'https://sonarcloud.io' &&
    url.pathname === '/dashboard' &&
    url.searchParams.getAll('id').length === 1 &&
    url.searchParams.get('id') === key
  );
}

// A GitHub check can only count for its exact revision and project.
export async function readRun(
  sha: string,
  source: string,
  project: string | undefined,
  fetcher: typeof fetch = fetch,
): Promise<Gate> {
  const match = runUrl.exec(source);
  if (!match) throw Error('Expected a GitHub check URL');
  const pending = (reason: string): Gate => ({ state: 'pending', reason });
  if (!project?.trim()) return pending('No SonarQube project connected');
  const [, repo, id] = match;
  try {
    const response = await fetcher('https://api.github.com/repos/' + repo + '/check-runs/' + id, {
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
    });
    if (!response.ok) return pending('Check unavailable · HTTP ' + response.status);
    const run = runSchema.safeParse(await response.json()).data;
    if (!run || String(run.id) !== id || !matchesProject(run.details_url, project))
      return pending('Missing or unverified SonarQube check');
    const proof = {
      url: source,
      checkedAt: new Date().toISOString(),
      completedAt: run.completed_at,
      checkedRevision: run.head_sha,
    };
    if (run.head_sha !== sha) return { ...proof, ...pending('SonarQube checked a different commit') };
    if (run.conclusion === 'success' && run.output.title === 'Quality Gate passed')
      return { ...proof, state: 'passed', reason: 'SonarQube passed this commit only' };
    if (run.conclusion === 'failure') return { ...proof, state: 'failed', reason: 'SonarQube check failed' };
    return pending('No conclusive quality gate result');
  } catch {
    return pending('Could not read the SonarQube check');
  }
}
