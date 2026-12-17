import test from 'node:test';
import assert from 'node:assert/strict';
import { checkGate } from '../src/gate.ts';

const validSha = 'a'.repeat(40);
const wrongSha = 'b'.repeat(40);

test('missing project remains pending', async () => {
  const res = await checkGate(undefined, validSha);
  assert.strictEqual(res.state, 'pending');
  assert.match(res.reason, /no SonarQube project/i);
});

test('invalid revision sha fails', async () => {
  const res = await checkGate('my-proj', 'not-a-sha');
  assert.strictEqual(res.state, 'failed');
  assert.match(res.reason, /invalid revision/i);
});

test('wrong SHA in search result returns pending', async () => {
  const mockFetcher: typeof fetch = async (url) => {
    if (String(url).includes('/api/project_analyses/search')) {
      return new Response(
        JSON.stringify({
          analyses: [{ revision: wrongSha, key: 'analysis-123' }],
        }),
        { status: 200 },
      );
    }
    return new Response('Not Found', { status: 404 });
  };

  const res = await checkGate('my-proj', validSha, 'main', mockFetcher);
  assert.strictEqual(res.state, 'pending');
  assert.match(res.reason, /does not match/i);
});

test('missing evidence (empty analyses) returns pending', async () => {
  const mockFetcher: typeof fetch = async () => {
    return new Response(JSON.stringify({ analyses: [] }), { status: 200 });
  };

  const res = await checkGate('my-proj', validSha, 'main', mockFetcher);
  assert.strictEqual(res.state, 'pending');
  assert.match(res.reason, /no analysis found/i);
});

test('offline provider leaves gate unresolved', async () => {
  const mockFetcher: typeof fetch = async () => {
    throw new TypeError('Network error');
  };

  const res = await checkGate('my-proj', validSha, 'main', mockFetcher);
  assert.strictEqual(res.state, 'pending');
  assert.match(res.reason, /unreachable/i);
});

test('matching green (OK status) passes', async () => {
  const mockFetcher: typeof fetch = async (url) => {
    const sUrl = String(url);
    if (sUrl.includes('/api/project_analyses/search')) {
      return new Response(
        JSON.stringify({
          analyses: [{ revision: validSha, key: 'analysis-abc' }],
        }),
        { status: 200 },
      );
    }
    if (sUrl.includes('/api/qualitygates/project_status')) {
      assert.equal(new URL(sUrl).searchParams.get('analysisId'), 'analysis-abc');
      return new Response(
        JSON.stringify({
          projectStatus: { status: 'OK' },
        }),
        { status: 200 },
      );
    }
    return new Response('Not Found', { status: 404 });
  };

  const res = await checkGate('my-proj', validSha, 'main', mockFetcher);
  assert.strictEqual(res.state, 'passed');
  assert.strictEqual(res.analysisId, 'analysis-abc');
  assert.ok(res.url?.includes('sonarcloud.io'));
});

test('matching red (ERROR status) fails', async () => {
  const mockFetcher: typeof fetch = async (url) => {
    const sUrl = String(url);
    if (sUrl.includes('/api/project_analyses/search')) {
      return new Response(
        JSON.stringify({
          analyses: [{ revision: validSha, key: 'analysis-xyz' }],
        }),
        { status: 200 },
      );
    }
    if (sUrl.includes('/api/qualitygates/project_status')) {
      return new Response(
        JSON.stringify({
          projectStatus: { status: 'ERROR' },
        }),
        { status: 200 },
      );
    }
    return new Response('Not Found', { status: 404 });
  };

  const res = await checkGate('my-proj', validSha, 'main', mockFetcher);
  assert.strictEqual(res.state, 'failed');
  assert.strictEqual(res.analysisId, 'analysis-xyz');
  assert.match(res.reason, /ERROR/i);
});

const latest = (key = 'a1', revision = validSha) => Response.json({ analyses: [{ key, revision }] });
const status = (value: string, conditions: object[] = []) =>
  Response.json({ projectStatus: { status: value, conditions } });

test('another analysis of the same revision supersedes a green result', async () => {
  let calls = 0;
  const result = await checkGate('some-project', validSha, 'release/ref', async (url, options) => {
    const u = new URL(String(url));
    assert.equal(options?.redirect, 'error');
    if (u.pathname.includes('project_status')) return status('OK');
    assert.equal(u.searchParams.get('branch'), 'release/ref');
    return latest(++calls === 1 ? 'current' : 'replacement');
  });
  assert.equal(calls, 2);
  assert.equal(result.state, 'pending');
  assert.match(result.reason, /changed/i);
});
test('missing provider evidence never counts as a failed or passing quality gate', async () => {
  const pending = async (...answers: Response[]) =>
    assert.equal(
      (await checkGate('proj', validSha, 'main', async () => answers.shift()!)).state,
      'pending',
    );
  await pending(latest('   '));
  await pending(latest('ok', ''));
  await pending(new Response('this is not JSON'));
  await pending(latest(), new Response('no access', { status: 403 }));
  await pending(new Response('rate limited', { status: 429 }));
  await pending(latest(), status('NONE'));
  await pending(latest(), Response.json({ projectStatus: {} }));
  await pending(latest(), status('OK'), new Response('offline', { status: 503 }));
  assert.equal((await checkGate('proj', '')).state, 'pending');
  const result = await checkGate('proj', validSha, 'main', async () => {
    throw new DOMException('timeout', 'AbortError');
  });
  assert.match(result.reason, /timed out/);
});
test('only valid numeric conditions from the failing analysis appear in the report', async () => {
  const summary = await checkGate('proj', validSha, 'main', async (url) =>
    String(url).includes('project_status')
      ? status('ERROR', [
          { status: 'ERROR', metricKey: '<invalid>', actualValue: '888' },
          {
            status: 'ERROR',
            metricKey: 'new_coverage',
            actualValue: '0',
            errorThreshold: '80',
            comparator: 'LT',
          },
          {
            status: 'ERROR',
            metricKey: 'new_issues',
            actualValue: '3',
            errorThreshold: '0',
            comparator: 'GT',
          },
          { status: 'ERROR', metricKey: 'suspect', actualValue: ' ' },
        ])
      : latest(),
  );
  assert.match(summary.reason, /new_coverage.*0.*80/);
  assert.match(summary.reason, /new_issues.*3/);
  assert.doesNotMatch(summary.reason, /invalid|suspect/);
  assert.equal(summary.state, 'failed');
});
