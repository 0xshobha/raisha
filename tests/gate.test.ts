import test from 'node:test';
import assert from 'node:assert';
import { checkGate } from '../src/gate.js';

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
