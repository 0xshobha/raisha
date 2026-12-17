import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, symlinkSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { measure, regression, sandbox } from '../src/probe.ts';
import { patchDiff, filesAt } from '../src/repair.ts';

function candidate(t: test.TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'raisha-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync('sample', dir, { recursive: true });
  writeFileSync(
    join(dir, 'estimate.mjs'),
    'export function estimateMinutes(eta){return Math.ceil(eta/60)}\n',
  );
  writeFileSync(
    join(dir, 'regression.test.mjs'),
    `import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateMinutes} from './estimate.mjs';
test('seconds',()=>assert.equal(estimateMinutes(1800),30));
`,
  );
  return dir;
}

test('a genuine regression fails on the original and passes on the candidate', (t) => {
  const dir = candidate(t);
  assert.equal(measure('sample').filter((r) => r.actual !== r.expected).length, 5);
  assert.ok(measure(dir).every((r) => r.actual === r.expected));
  const { red, green } = regression('sample', dir);
  assert.ok(red && green);
  const previous = process.env.PATH!;
  process.env.PATH = dir;
  try {
    assert.match(patchDiff(dir, 'sample', 'estimate.mjs', 'regression.test.mjs'), /\+\+\+ b\/regression/);
  } finally {
    process.env.PATH = previous;
  }
});
test('a skipped test cannot prove a repair', (t) => {
  const dir = candidate(t);
  writeFileSync(
    join(dir, 'regression.test.mjs'),
    "import test from 'node:test'; test.skip('skip',()=>{});",
  );
  const { red, green } = regression('sample', dir);
  assert.ok(!red && !green);
});
test('the legacy client, added files and links are out of scope', (t) => {
  const dir = candidate(t);
  const diff = () => patchDiff(dir, 'sample', 'estimate.mjs', 'regression.test.mjs');
  writeFileSync(join(dir, 'legacy.mjs'), 'changed');
  assert.throws(diff, /protected/);
  writeFileSync(join(dir, 'extra.mjs'), 'extra');
  assert.throws(diff, /list/);
  symlinkSync('/etc/passwd', join(dir, 'linked'));
  assert.throws(() => filesAt(dir), /regular/);
});
test('sandbox has no inherited credential, write access or host home', (t) => {
  const dir = candidate(t);
  process.env.RAISHA_TEST_VALUE = 'example';
  const result = sandbox(dir, [
    '-e',
    `const fs=require('fs');
    if (process.env.RAISHA_TEST_VALUE || fs.existsSync('/home')) process.exit(2);
    try {fs.writeFileSync('legacy.mjs','changed'); process.exit(3)}catch(e){if(e.code!=='EROFS')throw e}`,
  ]);
  delete process.env.RAISHA_TEST_VALUE;
  assert.equal(result.code, 0, result.out);
});
