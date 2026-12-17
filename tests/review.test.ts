import { reviewHeadline } from '../src/Brief.tsx';
import type { Shift } from '../src/store.ts';
import { standalone } from '../src/portable.ts';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import { comparisonRows } from '../src/Checks.tsx';
import { parsePatch } from '../src/Changes.tsx';
const baseline = [
  { input: 7, expected: 0, actual: 42 },
  { input: 3, expected: 4, actual: 4 },
];
test('the original alone establishes no claims about a proposal', () => {
  const [a, b] = comparisonRows({ baseline });
  assert.ok(a.originallyFailed && !a.stillFailing && !a.fixed && !a.passed);
  assert.equal(a.proposalActual, null);
  assert.ok(!b.regressed && !b.unchanged && b.passed);
});
test('finds fixes and regressions in reordered results including zero and mismatched cases', () => {
  const [a, b] = comparisonRows({
    baseline,
    after: [
      { ...baseline[1], actual: 3 },
      { ...baseline[0], actual: 0 },
    ],
  });
  assert.ok(a.fixed && a.passed && a.proposalActual === 0);
  assert.ok(b.regressed && !b.stillFailing && !b.passed);
  const split = comparisonRows({ baseline, after: [{ input: 7, expected: 1, actual: 1 }] });
  assert.equal(split.length, 3);
  assert.ok(split.every((x) => !x.regressed && !x.fixed && !x.stillFailing));
});
test('headers inside hunks and missing newline markers are source text', () => {
  const patch = [
    'diff --git a/a b/a',
    'index 013..456 100644',
    '--- a/a',
    '+++ b/a',
    '@@ -2 +2 @@',
    '--- a/decoy',
    '+++ b/decoy',
    '\\ No newline at end of file',
    '--- /dev/null',
    '+++ b/test',
    '@@ -0,0 +1,1 @@',
    '+ok',
    '',
  ].join('\n');
  const files = parsePatch(patch);
  assert.equal(files.length, 2);
  assert.equal(files[0].newPath, 'a');
  assert.equal(files[0].removals, 1);
  assert.equal(files[0].additions, 1);
  assert.equal(files[0].hunks[0].content.length, 3);
  assert.ok(files[1].isNew);
  assert.deepEqual(parsePatch(patch.replace('+ok', '')), []);
});

test('the offline report does not interpret user data as HTML or JavaScript', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'raisha-static-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(
    join(dir, 'index.html'),
    '<script src="/assets/index-ab.js"></script><link href="/assets/index-cd.css">',
  );
  writeFileSync(join(dir, 'assets', 'index-ab.js'), 'const example="$&"');
  writeFileSync(join(dir, 'assets', 'index-cd.css'), 'body{color:black}');
  const data = { patch: '</script><script>console.log(5)</script>' };
  const html = standalone(data, dir);
  assert.ok(!html.includes(data.patch));
  assert.ok(html.includes("connect-src 'none'"));
  assert.deepEqual(JSON.parse(html.split('id="raisha-record">')[1].split('</script>')[0]), data);
  assert.ok(html.includes('const example="$&"'));
});

test('one corrected example cannot conceal a residual failure or red analysis', () => {
  const s: Shift = {
    id: 'f'.repeat(16),
    digest: 'hash',
    revision: 'b'.repeat(40),
    source: 'estimate.mjs',
    question: 'Review',
    state: 'held',
    mode: 'repair',
    createdAt: '',
    updatedAt: '',
    events: [],
    patch: 'proposed',
    review: 'model interpretation',
    decision: '1 contract check still fails',
  };
  assert.equal(reviewHeadline(s, false, true), s.decision);
  assert.match(reviewHeadline(s, true, true), /pending/i);
  s.candidateGate = { revision: 'c'.repeat(40), branch: 'patch', state: 'failed', reason: 'Rejected' };
  assert.match(reviewHeadline(s, true, true), /hold/i);
  assert.doesNotMatch(reviewHeadline({ ...s, invalid: true }, true, true), /ready/i);
});
