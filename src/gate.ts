import { z } from 'zod';

type GateResult = {
  state: 'passed' | 'failed' | 'pending';
  reason: string;
  url?: string;
  analysisId?: string;
  checkedAt?: string;
  checkedRevision?: string;
};
const pending = (reason: string): GateResult => ({ state: 'pending', reason });
const latestSchema = z.object({
  analyses: z.array(z.object({ key: z.string().optional(), revision: z.string().optional() })),
});
const gateSchema = z.object({
  projectStatus: z.object({ status: z.string(), conditions: z.array(z.unknown()).optional() }),
});
const number = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^-?\d+(?:\.\d+)?$/)
      .transform(Number),
  ])
  .pipe(z.number().finite());
const condition = z.object({
  status: z.enum(['ERROR', 'WARN', 'FAILED']),
  metricKey: z.string().regex(/^[\w.-]{1,90}$/),
  actualValue: number,
  errorThreshold: number,
  comparator: z.enum(['LT', 'GT', 'EQ', 'NE']),
});
function violations(values: unknown[] = []) {
  const operators = { LT: '<', GT: '>', EQ: '=', NE: '≠' };
  return values
    .flatMap((value) => {
      const c = condition.safeParse(value);
      if (!c.success) return [];
      const { metricKey, actualValue, errorThreshold, comparator } = c.data;
      return [metricKey + ' ' + actualValue + ' ' + operators[comparator] + ' ' + errorThreshold];
    })
    .slice(0, 6);
}

export async function checkGate(
  project: string | undefined,
  revision: string,
  branch = 'main',
  fetcher: typeof fetch = fetch,
): Promise<GateResult> {
  if (!project?.trim()) {
    return { state: 'pending', reason: 'No SonarQube project connected' };
  }
  if (!revision) return pending('No source revision available');
  if (!/^[0-9a-f]{40}$/.test(revision)) {
    return { state: 'failed', reason: 'Invalid revision hash format' };
  }

  const searchUrl = `https://sonarcloud.io/api/project_analyses/search?project=${encodeURIComponent(project)}&branch=${encodeURIComponent(branch)}&ps=1`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  const fetchWithAuth = async (url: string) => {
    return fetcher(url, {
      signal: controller.signal,
      redirect: 'error',
      cache: 'no-store',
      headers: process.env.SONAR_TOKEN ? { Authorization: `Bearer ${process.env.SONAR_TOKEN}` } : undefined,
    });
  };

  const latest = async () => {
    const response = await fetchWithAuth(searchUrl);
    if (!response.ok) return pending('SonarQube analysis request returned HTTP ' + response.status);
    const result = latestSchema.safeParse(await response.json());
    const entry = result.data?.analyses[0];
    if (!entry) return pending('No analysis found for project and branch');
    if (entry.revision !== revision)
      return pending('Latest analysis revision does not match expected revision');
    if (!entry.key?.trim()) return pending('Analysis ID unavailable');
    return entry.key;
  };
  try {
    const analysisId = await latest();
    if (typeof analysisId !== 'string') return analysisId;
    const statusRes = await fetchWithAuth(
      'https://sonarcloud.io/api/qualitygates/project_status?analysisId=' + encodeURIComponent(analysisId),
    );
    if (!statusRes.ok) return pending('SonarQube quality gate request returned HTTP ' + statusRes.status);
    const gate = gateSchema.safeParse(await statusRes.json()).data?.projectStatus;
    if (!gate || !['OK', 'ERROR', 'WARN', 'FAILED'].includes(gate.status))
      return pending('No final quality gate status was reported');
    const current = await latest();
    if (typeof current !== 'string') return current;
    if (current !== analysisId) return pending('Latest analysis changed while checking the quality gate');
    const url =
      'https://sonarcloud.io/dashboard?id=' +
      encodeURIComponent(project) +
      '&branch=' +
      encodeURIComponent(branch);
    const details = { url, analysisId, checkedRevision: revision, checkedAt: new Date().toISOString() };
    if (gate.status === 'OK') return { ...details, state: 'passed', reason: 'Quality gate passed' };
    return {
      ...details,
      state: 'failed',
      reason: ['Quality gate status ' + gate.status, ...violations(gate.conditions)].join(' · '),
    };
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') return pending('SonarQube request timed out');
    if (err instanceof SyntaxError) return pending('SonarQube returned invalid JSON');
    return pending('SonarQube is unreachable');
  } finally {
    clearTimeout(timeoutId);
  }
}
