import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectIssue, inspectText } from '../showcase/issue.ts';

const url = 'https://github.com/example/tools/issues/13';
const issue = {
  title: 'ETA',
  html_url: url,
  number: 13,
  state: 'open',
  body: '### Steps to reproduce\nEnter 1800\n**Expected:** 30\nActual result: 1800\n### Environment\n<!-- internal -->\n_No response_',
};
test('read only the requested public issue and omit credentials', async () => {
  const report = await inspectIssue(url + '/', async (address, config) => {
    assert.equal(address, 'https://api.github.com/repos/example/tools/issues/13');
    assert.equal(config?.credentials, 'omit');
    assert.equal(config?.redirect, 'error');
    return Response.json(issue);
  });
  assert.deepEqual(report.missing, ['Environment']);
  assert.equal(report.evidence[1].excerpt, '30');
  assert.ok(!JSON.stringify(report).includes('internal'));
});
test('invalid links never leave the browser', async () => {
  let calls = 0;
  for (const path of [
    url + '?token=private',
    url + '/more',
    url.replace('example', '..'),
    url.replace('tools', '..'),
    url.replace('github.com', 'github.com.example.org'),
    url.replace('issues', 'pull'),
  ])
    await assert.rejects(
      inspectIssue(path, async () => {
        calls++;
        return Response.json(issue);
      }),
    );
  assert.equal(calls, 0);
});
test('reject mismatches, PRs and failed lookups', async () => {
  for (const edit of [{ pull_request: {} }, { number: 9 }, { html_url: url + '2' }, { body: 42 }])
    await assert.rejects(inspectIssue(url, async () => Response.json({ ...issue, ...edit })));
  await assert.rejects(
    inspectIssue(url, async () => new Response(null, { status: 429 })),
    /limited/,
  );
  await assert.rejects(
    inspectIssue(url, async () => new Response(null, { status: 404 })),
    /link/,
  );
});
test('preserve closure and report missing evidence for empty issues', async () => {
  const r = await inspectIssue(url, async () => Response.json({ ...issue, state: 'closed', body: null }));
  assert.equal(r.state, 'closed');
  assert.equal(r.missing.length, 4);
});

const table = [
  '| Input | Expected | Actual |',
  '| --- | ---: | ---: |',
  '| 60 | 1 | 60 |',
  '| 61 | 2 | 61 |',
  '| 1800 | 30 | 1800 |',
].join('\n');
test('a labeled bug report produces the same regression as the public checker', async () => {
  const body = issue.body + '\nEnvironment: Linux\n' + table;
  const draft = inspectText(body);
  const remote = await inspectIssue(url, async () => Response.json({ ...issue, body }));
  assert.deepEqual(draft.missing, []);
  assert.deepEqual(remote.measurement, draft.measurement);
  assert.ok(remote.measurement && 'source' in remote.measurement);
  assert.equal(remote.measurement?.formula, 'Math.ceil(input / 60)');
  assert.ok(remote.measurement?.source);
  assert.ok(!remote.measurement.source.includes('Linux'));
});
test('ignore template comments and code fences in a draft', () => {
  const result = inspectText(
    '<!-- Actual: 1800 -->\n~~~md\nExpected: 30\n' + table + '\n~~~\nSteps to reproduce: enter 1800',
  );
  assert.deepEqual(result.missing, ['Expected result', 'Actual result', 'Environment']);
  assert.equal(result.measurement, undefined);
});
test('do not export a test from conflicting, duplicate or ambiguous reports', () => {
  for (const bad of [
    table + '\n\n' + table,
    table.replace('30 |', '31 |'),
    table.replace('61 | 2', '60 | 2'),
    table.replace('1800 | 30', 'x | 30'),
    table.replace('61 | 2 | 61', '120 | 2 | 120'),
  ]) {
    const report = inspectText(bad);
    assert.ok(report.measurement?.message);
    assert.ok(!('source' in report.measurement) || !report.measurement.source);
  }
  assert.throws(() => inspectText(' '.repeat(50)));
  assert.throws(() => inspectText('a'.repeat(65537)));
});
