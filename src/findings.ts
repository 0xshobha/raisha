import { z } from 'zod';
import { checkGate } from './gate.ts';
import { create, target } from './assignment.ts';
import { IssueError } from './github.ts';

const severity = ['BLOCKER', 'CRITICAL', 'MAJOR', 'MINOR', 'INFO'] as const;
const finding = z.object({
  key: z.string().regex(/^[\w-]{1,100}$/),
  component: z.string(),
  rule: z.string().regex(/^[\w-]+:[\w-]+$/),
  severity: z.enum(severity),
  line: z.number().int().positive(),
  type: z.enum(['BUG', 'CODE_SMELL']),
  status: z.enum(['OPEN', 'REOPENED', 'CONFIRMED']),
});
const page = z.object({
  issues: z.array(z.unknown()).max(100),
  paging: z.object({ total: z.number().int().nonnegative() }),
});
type Scope = Pick<ReturnType<typeof target>, 'revision' | 'contractPath' | 'digest'> & { source: string };
export function sourceScope(): Scope {
  const { revision, contractPath, digest, config } = target();
  return { revision, contractPath, digest, source: config.source };
}
export async function findings(scope: Scope, project = process.env.SONAR_PROJECT_KEY, request = fetch) {
  if (!project || !/^[\w.:-]+$/.test(project) || !scope.revision || scope.contractPath === undefined)
    throw new IssueError('Configure SonarQube and a clean tracked contract folder.');
  const component = project + ':' + scope.contractPath + scope.source;
  const gate = () => checkGate(project, scope.revision, 'main', request);
  const before = await gate();
  if (!before.analysisId) throw new IssueError('No matching analysis for the local base revision.');
  const query = new URLSearchParams({
    componentKeys: component,
    branch: 'main',
    resolved: 'false',
    types: 'BUG,CODE_SMELL',
    ps: '100',
  });
  const response = await request('https://sonarcloud.io/api/issues/search?' + query, {
    signal: AbortSignal.timeout(10000),
    redirect: 'error',
    cache: 'no-store',
    headers: process.env.SONAR_TOKEN ? { Authorization: 'Bearer ' + process.env.SONAR_TOKEN } : undefined,
  });
  if (!response.ok) throw new IssueError('SonarQube issue search unavailable. Check Browse permission.');
  const data = page.parse(await response.json());
  const after = await gate();
  if (after.analysisId !== before.analysisId) throw new IssueError('Analysis changed during selection.');
  const items = data.issues
    .flatMap((value) => {
      const row = finding.safeParse(value);
      if (!row.success || row.data.component !== component) return [];
      const { key, rule, line, severity } = row.data;
      return [{ key, rule, line, severity }];
    })
    .sort(
      (a, b) =>
        severity.indexOf(a.severity) - severity.indexOf(b.severity) ||
        a.line - b.line ||
        a.key.localeCompare(b.key),
    );
  return {
    revision: scope.revision,
    analysisId: before.analysisId,
    items,
    more: data.paging.total > data.issues.length,
  };
}
export async function assignFinding(key: string, mode: string) {
  if (mode !== 'local' && mode !== 'inspect' && mode !== 'repair')
    throw new IssueError('Choose local, inspect or repair.');
  const scope = sourceScope();
  const list = await findings(scope);
  const selected = list.items.find((item) => item.key === key);
  if (!selected) throw new IssueError('No matching open finding in the authorized module.');
  // Only validated identifiers reach Omega. Provider messages and issue descriptions stay out.
  return create(
    {
      mode,
      title: 'SonarQube ' + selected.rule + ' · line ' + selected.line,
      question:
        'Investigate SonarQube ' +
        selected.rule +
        ' at line ' +
        selected.line +
        ' (finding ' +
        selected.key +
        '). Only address a reproduced contract mismatch. Preserve unrelated behavior.',
    },
    false,
    'cli',
    scope,
  );
}
