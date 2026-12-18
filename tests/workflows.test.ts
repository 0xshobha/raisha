import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Metrics, Recovery, Workflows } from '../showcase/Workflows.tsx';
import { Contract } from '../showcase/Contract.tsx';
import { Desk } from '../showcase/Desk.tsx';

import test from 'node:test';
import assert from 'node:assert/strict';
import { qualityReader, snapshot } from '../service/quality.ts';
import { triage } from '../showcase/triage.ts';
import { site } from '../service/server.ts';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

test('CI groups by revision and test, distinguishing split results from repeated failures', () => {
  const result = triage(
    'abcdef1,a,1,fail\nabcdef1,a,2,pass\nabcdef1,b,1,fail\nabcdef1,b,2,fail\nabcdef2,a,1,pass\nabcdef3,a,2,fail',
  );
  assert.deepEqual(
    result.map((r) => [r.passed, r.failed]),
    [
      [1, 1],
      [0, 2],
      [1, 0],
      [0, 1],
    ],
  );
  assert.match(result[0].decision, /Inconsistent/);
  assert.match(result[1].decision, /Repeated/);
  assert.match(result[2].decision, /No failure/);
  assert.match(result[3].decision, /rerun/);
});
test('CI rejects duplicate attempts, malformed rows and oversized input', () => {
  const line = 'abcdef1,a,1,pass';
  for (const input of [
    line,
    line + '\n' + line,
    line + '\nxyz',
    line + '\nabcdef1,b,1,skip',
    (line + '\n').repeat(51),
  ])
    assert.throws(() => triage(input));
});
function fixture(
  options: { changed?: boolean; status?: string; metric?: string; project?: string } = {},
): typeof fetch {
  let count = 0;
  return async (url, init) => {
    assert.equal(init?.redirect, 'error');
    assert.equal(init?.credentials, 'omit');
    const path = String(url);
    assert.ok(path.startsWith('https://sonarcloud.io/api/'));
    if (path.includes('project_analyses'))
      return Response.json({
        analyses: [
          {
            key: options.changed && count++ ? 'second' : 'first',
            revision: 'a'.repeat(40),
            date: '2026-12-18T00:00:00Z',
          },
        ],
      });
    if (path.includes('measures'))
      return Response.json({
        component: {
          key: options.project ?? '0xshobha_raisha',
          measures: [{ metric: 'open_issues', value: options.metric ?? '0' }],
        },
      });
    assert.ok(path.endsWith('analysisId=first'));
    return Response.json({ projectStatus: { status: options.status ?? 'OK' } });
  };
}
test('quality snapshot keeps missing coverage separate from zero and reports gate failures', async () => {
  const result = await snapshot(fixture({ status: 'ERROR', metric: '3' }));
  assert.equal(result.result, 'ERROR');
  assert.equal(result.values.open_issues, 3);
  assert.equal(result.values.coverage, undefined);
  assert.equal((await snapshot(fixture())).values.open_issues, 0);
});
test('changing analysis, unexpected status, wrong project or invalid measure never produces a pass', async () => {
  for (const options of [{ changed: true }, { status: 'NONE' }, { project: 'elsewhere' }, { metric: 'NaN' }])
    await assert.rejects(snapshot(fixture(options)));
  await assert.rejects(snapshot(async () => new Response('', { status: 503 })));
});
test('simultaneous reads share one request and expired successes never hide an outage', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  let calls = 0;
  const read = qualityReader(async () => {
    if (calls++) throw new Error('offline');
    return snapshot(fixture());
  });
  const [a, b] = await Promise.all([read(), read()]);
  assert.equal(a, b);
  assert.equal(calls, 1);
  t.mock.timers.tick(30001);
  await assert.rejects(read(), /offline/);
});
test('site withholds stray build files and reports an unavailable provider without internal details', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'raisha-site-'));
  writeFileSync(join(dir, 'extra.html'), 'extra');
  const server = site(pathToFileURL(dir + '/'), async () => {
    throw new Error('internal');
  });
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = 'http://127.0.0.1:' + address.port;
  assert.equal((await fetch(base + '/extra.html')).status, 404);
  assert.equal((await fetch(base + '/api/quality', { method: 'POST' })).status, 405);
  const response = await fetch(base + '/api/quality');
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /internal/);
});

test('first render distinguishes the recorded hold, restart proof and supplemental numerical tool', () => {
  const first = renderToStaticMarkup(createElement(Workflows));
  for (const label of [
    'CI failures',
    'Delivery fix',
    'Quality gate',
    'Crash recovery',
    'On hold',
    '1,800 min → 30 min',
    'Inconsistent',
    'Repeated failure',
  ])
    assert.ok(first.includes(label), label);
  const replay = renderToStaticMarkup(createElement(Recovery));
  assert.match(replay, /One patch survived/);
  assert.match(replay, /1578437 → SIGKILL → PID 1578884/);
  assert.match(renderToStaticMarkup(createElement(Contract)), /Test your own conversion rule/);
  assert.match(renderToStaticMarkup(createElement(Desk, { passed: false })), /On hold/);
});
test('gate presentation separates missing values, measured zero, ratings and failed gates', async () => {
  const data = await snapshot(fixture({ status: 'ERROR' }));
  const view = () => renderToStaticMarkup(createElement(Metrics, { data }));
  assert.match(view(), /Gate did not pass/);
  assert.match(view(), /Coverage<\/dt><dd>Unreported/);
  assert.match(view(), /Open issues<\/dt><dd>0/);
  data.values = {
    security_rating: 1,
    reliability_rating: 5,
    sqale_rating: 6,
    coverage: 0,
    duplicated_lines_density: 0,
  };
  data.result = 'OK';
  const html = view();
  for (const [key, value] of Object.entries({
    Security: 'A',
    Reliability: 'E',
    Maintainability: 'Unreported',
    Coverage: '0%',
    Duplication: '0%',
  }))
    assert.ok(html.includes(key + '</dt><dd>' + value));
  assert.match(html, /Gate passed/);
  assert.ok(html.includes('/commit/' + data.revision));
});
