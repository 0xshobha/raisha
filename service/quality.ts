import { z } from 'zod';

const project = '0xshobha_raisha';
const metrics = [
  'security_rating',
  'reliability_rating',
  'sqale_rating',
  'open_issues',
  'security_hotspots',
  'bugs',
  'vulnerabilities',
  'code_smells',
  'coverage',
  'duplicated_lines_density',
] as const;
const analysis = z.object({
  analyses: z
    .array(
      z.object({ key: z.string().min(1), revision: z.string().regex(/^[a-f0-9]{40}$/), date: z.string() }),
    )
    .nonempty(),
});
const measures = z.object({
  component: z.object({
    key: z.literal(project),
    measures: z.array(
      z.object({
        metric: z.enum(metrics),
        value: z
          .string()
          .regex(/^\d+(?:\.\d+)?$/)
          .transform(Number)
          .pipe(z.number().finite()),
      }),
    ),
  }),
});
const gate = z.object({ projectStatus: z.object({ status: z.enum(['OK', 'ERROR', 'WARN', 'FAILED']) }) });

export async function snapshot(request: typeof fetch = fetch) {
  const signal = AbortSignal.timeout(8000);
  async function read(path: string) {
    const r = await request('https://sonarcloud.io/api/' + path, {
      signal,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
    });
    if (!r.ok) throw new Error('SonarQube unavailable');
    return r.json();
  }
  async function latest() {
    return analysis.parse(await read('project_analyses/search?project=' + project + '&branch=main&ps=1'))
      .analyses[0];
  }
  const a = await latest();
  const [status, report] = await Promise.all([
    read('qualitygates/project_status?analysisId=' + encodeURIComponent(a.key)),
    read('measures/component?component=' + project + '&branch=main&metricKeys=' + metrics.join(',')),
  ]);
  const result = gate.parse(status).projectStatus.status;
  const values: Partial<Record<(typeof metrics)[number], number>> = {};
  for (const row of measures.parse(report).component.measures) {
    if (Object.hasOwn(values, row.metric)) throw new Error('Duplicate metric');
    values[row.metric] = row.value;
  }
  const end = await latest();
  if (a.key !== end.key || a.revision !== end.revision) throw new Error('Analysis changed');
  return {
    revision: a.revision,
    analysis: a.key,
    analyzed: new Date(a.date).toISOString(),
    checked: new Date().toISOString(),
    result,
    values,
  };
}
export type Snapshot = Awaited<ReturnType<typeof snapshot>>;

// Share a short-lived read across visitors. Never serve an expired pass on failure.
export function qualityReader(load = snapshot) {
  let current: Promise<Snapshot> | undefined;
  let expires = 0;
  return () => {
    if (!current || Date.now() >= expires) {
      expires = Date.now() + 30000;
      current = load();
    }
    return current;
  };
}
