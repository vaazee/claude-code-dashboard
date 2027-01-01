import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseReset, parseUsage, usedModel } from '../src/lib/usage.ts';

const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const now = new Date(2026, 11, 31, 23, 0).getTime();

test('/usage text gives both windows, with the year worked out across New Year', () => {
  const text = `You are currently using your subscription\n\nCurrent session: 56% used · 1h 41m of 5h · resets Jan 1 at 2:30am (${tz})\nCurrent week (all models): 61% used · day 5 of 7 · resets Jan 4 at 7am (${tz})\nCurrent week (Opus): 9% used · resets Jan 4 at 7am (${tz})`;
  assert.deepEqual(parseUsage(text, now), {
    five_hour: { usedPct: 56, resetsAt: new Date(2027, 0, 1, 2, 30).getTime(), seenAt: now },
    seven_day: { usedPct: 61, resetsAt: new Date(2027, 0, 4, 7).getTime(), seenAt: now },
  });
});

test('reset times: noon, midnight, and a bare time meaning the next one', () => {
  assert.equal(parseReset('Jan 1 at 12pm', now), new Date(2027, 0, 1, 12).getTime());
  assert.equal(parseReset('Jan 1 at 12am', now), new Date(2027, 0, 1, 0).getTime());
  assert.equal(parseReset('2:30am', now), new Date(2027, 0, 1, 2, 30).getTime());
  assert.equal(parseReset('soon', now), null);
});

test('unknown wording or another time zone is skipped, not guessed', () => {
  assert.deepEqual(parseUsage('Something new', now), {});
  assert.deepEqual(parseUsage('Current session: 5% used · resets Jan 1 at 2am (Mars/Base)', now), {});
});

test('a reply that took a model call is detected', () => {
  assert.equal(usedModel({ modelUsage: {}, total_cost_usd: 0 }), false);
  assert.equal(usedModel({ modelUsage: { 'claude-haiku-4-5': {} }, total_cost_usd: 0.001 }), true);
});
