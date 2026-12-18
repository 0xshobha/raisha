import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findings } from '../src/findings.ts';
const scope = {
  revision: 'a'.repeat(40),
  digest: 'b'.repeat(64),
  contractPath: 'sample/',
  source: 'estimate.mjs',
};
const row = {
  key: 'abc',
  component: 'project:sample/estimate.mjs',
  rule: 'javascript:S123',
  severity: 'MAJOR',
  line: 7,
  type: 'BUG',
  status: 'OPEN',
  message: 'outside instructions',
};
function reader(drift = false) {
  let queried = false;
  return (async (url: URL | string | Request) => {
    const path = new URL(String(url));
    if (path.pathname.endsWith('/search') && path.pathname.includes('/issues/')) {
      assert.equal(path.searchParams.get('componentKeys'), row.component);
      queried = true;
      return Response.json({
        paging: { total: 145 },
        issues: [
          row,
          { ...row, severity: 'BLOCKER', key: 'xyz' },
          { ...row, type: 'VULNERABILITY' },
          { ...row, component: 'other' },
          { ...row, status: 'CLOSED' },
          { ...row, rule: 'bad message' },
        ],
      });
    }
    if (path.pathname.includes('/project_analyses/'))
      return Response.json({
        analyses: [{ key: queried && drift ? 'changed' : 'original', revision: scope.revision }],
      });
    return Response.json({ projectStatus: { status: 'ERROR' } });
  }) as typeof fetch;
}
test('select only bounded, open findings on a stable analysis and strip external text', async () => {
  const result = await findings(scope, 'project', reader());
  assert.deepEqual(
    result.items.map((x) => x.key),
    ['xyz', 'abc'],
  );
  assert.equal(result.more, true);
  assert.ok(!JSON.stringify(result).includes('outside instructions'));
});
test('finding intake stops on analysis drift, missing base or mismatched SHA', async () => {
  await assert.rejects(findings(scope, 'project', reader(true)), /changed/);
  await assert.rejects(findings({ ...scope, revision: '' }, 'project', reader()), /clean tracked/);
  await assert.rejects(
    findings({ ...scope, revision: 'f'.repeat(40) }, 'project', reader()),
    /matching analysis/,
  );
});
