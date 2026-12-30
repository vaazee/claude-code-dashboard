import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeLimits, parseLimits } from '../src/lib/limits.ts';

const input = (pct: number, resetsAt: number) => ({ rate_limits: { five_hour: { used_percentage: pct, resets_at: resetsAt } } });

test('limits are read from statusline input, in ms, skipping missing or malformed windows', () => {
  assert.deepEqual(parseLimits(input(42.5, 1000), 7), { five_hour: { usedPct: 42.5, resetsAt: 1_000_000, seenAt: 7 } });
  assert.deepEqual(parseLimits({}, 7), {});
  assert.deepEqual(parseLimits({ rate_limits: { five_hour: null, seven_day: { used_percentage: 'x' } } }, 7), {});
});

test('an idle session cannot overwrite newer limits', () => {
  const current = parseLimits(input(40, 20_000), 1);
  assert.deepEqual(mergeLimits(current, parseLimits(input(30, 20_000), 2)), current, 'same window, lower usage');
  assert.deepEqual(mergeLimits(current, parseLimits(input(95, 2_000), 2)), current, 'earlier window');
});

test('newer usage and a new window replace the old figures', () => {
  const current = parseLimits(input(40, 20_000), 1);
  assert.equal(mergeLimits(current, parseLimits(input(41, 20_000), 2)).five_hour?.usedPct, 41);
  assert.equal(mergeLimits(current, parseLimits(input(1, 38_000), 2)).five_hour?.usedPct, 1);
});
