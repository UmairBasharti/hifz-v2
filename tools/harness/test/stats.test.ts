import assert from 'node:assert/strict';
import { test } from 'node:test';
import { percentile, summarize } from '../src/stats.ts';

test('nearest-rank percentiles', () => {
  const values = [50, 10, 40, 20, 30];
  assert.equal(percentile(values, 50), 30);
  assert.equal(percentile(values, 95), 50);
  assert.equal(percentile(values, 100), 50);
  assert.equal(percentile(values, 0), 10);
});

test('an empty list summarizes to nulls', () => {
  assert.deepEqual(summarize([]), { count: 0, p50: null, p95: null, max: null });
});
