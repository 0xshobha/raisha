import test from 'node:test';
import assert from 'node:assert';
import { estimateMinutes } from './estimate.mjs';

test('estimateMinutes with zero eta', () => {
  const result = estimateMinutes(0);
  assert.strictEqual(result, 0);
});
