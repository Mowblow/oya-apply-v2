import test from 'node:test';
import assert from 'node:assert/strict';
import { LAST_ACTIVE_INTERVAL_MS, shouldUpdateLastActive } from './activity.ts';

test('shouldUpdateLastActive returns true when no timestamp exists yet', () => {
  assert.equal(shouldUpdateLastActive({ nowMs: 1_700_000_000_000 }), true);
});

test('shouldUpdateLastActive returns false within 1 hour of profile or cached timestamp', () => {
  const nowMs = 1_700_000_000_000;
  const thirtyMinsAgoIso = new Date(nowMs - 30 * 60 * 1000).toISOString();
  assert.equal(
    shouldUpdateLastActive({ lastActiveIso: thirtyMinsAgoIso, nowMs }),
    false
  );

  assert.equal(
    shouldUpdateLastActive({ cachedTimestampMs: nowMs - 45 * 60 * 1000, nowMs }),
    false
  );
});

test('shouldUpdateLastActive returns true once 1 hour has elapsed', () => {
  const nowMs = 1_700_000_000_000;
  const oneHourAgoIso = new Date(nowMs - LAST_ACTIVE_INTERVAL_MS).toISOString();
  assert.equal(
    shouldUpdateLastActive({ lastActiveIso: oneHourAgoIso, nowMs }),
    true
  );
});
