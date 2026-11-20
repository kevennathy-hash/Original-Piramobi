import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPushIdempotencyKey,
  clearPushDeduplicationCache,
  shouldSkipDuplicatePush,
} from './oneSignalService.ts';

test('buildPushIdempotencyKey creates deterministic, safe keys', () => {
  const key = buildPushIdempotencyKey('ride_accepted', 'ride_123', 'user-abc');
  assert.equal(key, 'piramobi_ride_accepted_ride_123_user-abc');
});

test('shouldSkipDuplicatePush blocks duplicate dispatches for the same event key', () => {
  clearPushDeduplicationCache();
  const key = buildPushIdempotencyKey('driver_arrived', 'ride_999', 'passenger_1');
  assert.equal(shouldSkipDuplicatePush(key), false);
  assert.equal(shouldSkipDuplicatePush(key), true);
  assert.equal(shouldSkipDuplicatePush(buildPushIdempotencyKey('ride_started', 'ride_999', 'passenger_1')), false);
});
