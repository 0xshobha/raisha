import test from 'node:test';
import assert from 'node:assert';
import { estimateMinutes } from './estimate.mjs';

test('estimateMinutes rounds up seconds to whole minutes', () => {
  assert.strictEqual(estimateMinutes(1800), 30);
  assert.strictEqual(estimateMinutes(60), 1);
  assert.strictEqual(estimateMinutes(30), 1);
  assert.strictEqual(estimateMinutes(0), 0);
  assert.strictEqual(estimateMinutes(90), 2);
});
