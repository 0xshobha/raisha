import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureSample, sampleSha } from '../src/sample-candidate.ts';
const lineage = sampleSha + ' f61cbb621302a1daafc84ffdeba9e80196aecb96';
test('a fresh checkout fetches only the pinned proposal, then works from cache', () => {
  let available = false;
  let fetched = 0;
  const run = (args: string[]) => {
    if (args[0] === 'fetch') {
      assert.deepEqual(args, [
        'fetch',
        '--no-tags',
        '--no-recurse-submodules',
        '--no-write-fetch-head',
        'https://github.com/0xshobha/raisha.git',
        sampleSha,
      ]);
      fetched++;
      available = true;
      return '';
    }
    if (args[0] === 'rev-parse') return 'true';
    if (available) return args[0] === 'cat-file' ? 'commit' : lineage;
  };
  assert.match(ensureSample(run), /Fetched/);
  assert.match(ensureSample(run), /locally/);
  assert.equal(fetched, 1);
});
test('missing Git, offline fetch, wrong parent or missing parent cannot clear the replay', () => {
  assert.throws(() => ensureSample(() => undefined), /Git checkout/);
  for (const answer of [undefined, 'unrelated', lineage]) {
    assert.throws(
      () => ensureSample(([op]) => (op === 'rev-parse' ? 'true' : op === 'cat-file' ? undefined : answer)),
      /Candidate unavailable/,
    );
  }
});
