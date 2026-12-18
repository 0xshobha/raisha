import test from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../service/check.ts';
import { site } from '../service/server.ts';
import { spawnSync } from 'node:child_process';
const csv = '60,1,60\n61,2,61\n1800,30,1800';
test('conversion checker reserves the last example and exports replayable tests', () => {
  const res = check(csv);
  assert.equal(res.formula, 'Math.ceil(input / 60)');
  assert.equal(res.failures, 3);
  for (const original of [false, true]) {
    const run: import('node:child_process').SpawnSyncReturns<string> = spawnSync(
      process.execPath,
      ['--input-type=module', '-', ...(original ? ['--original'] : [])],
      { input: res.source, encoding: 'utf8', env: {} },
    );
    assert.equal(run.status, original ? 1 : 0, run.stdout + run.stderr);
  }
  assert.match(check(csv.replace('1800,30', '1800,31')).message, /Held/);
  assert.match(check('0,0,0\n60,1,60\n61,2,61').message, /rules/);
  assert.match(check('0,5,0\n60,1,60\n61,2,61').message, /No supported/);
  assert.equal(check('1,1,1\n2,2,2\n3,3,3').failures, 0);
});
test('conversion checker rejects malformed observations', () => {
  for (const value of [
    '',
    csv + '\n0,0',
    csv + '\n60,1,60',
    csv + '\n1,1,-2',
    csv + '\n1,1,1e3',
    csv + '\n1,1,99999999999',
    csv.repeat(51),
  ])
    assert.throws(() => check(value));
});
test('public HTTP server isolates requests and serves only the build', async (t) => {
  const server = site(new URL('../showcase/public/', import.meta.url));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const base = 'http://127.0.0.1:' + addr.port;
  const post = (body: string, type = 'text/csv') =>
    fetch(base + '/api/check', { method: 'POST', headers: { 'Content-Type': type }, body });
  const [a, b] = await Promise.all([post(csv), post(csv.replace('61,2', '61,1'))]);
  assert.equal((await a.json()).formula, 'Math.ceil(input / 60)');
  assert.equal((await b.json()).formula, undefined);
  assert.equal(a.headers.get('cache-control'), 'no-store');
  assert.equal((await post('x')).status, 400);
  assert.equal((await post('x'.repeat(2100))).status, 413);
  assert.equal((await post(csv, 'text/plain')).status, 415);
  assert.equal((await fetch(base + '/api/check')).status, 405);
  assert.equal((await fetch(base + '/raisha.svg')).status, 200);
  for (const path of ['/api/tasks', '/service/server.ts', '/package.json', '/src/main.tsx'])
    assert.equal((await fetch(base + path)).status, 404);
});
