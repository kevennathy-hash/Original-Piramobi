import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPushIdempotencyKey,
  clearPushDeduplicationCache,
  shouldSkipDuplicatePush,
} from './oneSignalService.ts';
import { buildOneSignalTargetClause } from './oneSignalTargeting.ts';

test('buildPushIdempotencyKey creates deterministic, safe keys', () => {
  const key = buildPushIdempotencyKey('ride_accepted', 'ride_123', 'user-abc');
  assert.equal(key, 'piramobi_ride_accepted_ride_123_user-abc');
});

test('shouldSkipDuplicatePush blocks duplicate dispatches for the same event key', () => {
  clearPushDeduplicationCache();
  const key = buildPushIdempotencyKey('driver_arrived', 'ride_999', 'passenger_1');
  assert.equal(shouldSkipDuplicatePush(key), false);
  assert.equal(shouldSkipDuplicatePush(key), true);
  assert.equal(
    shouldSkipDuplicatePush(buildPushIdempotencyKey('ride_started', 'ride_999', 'passenger_1')),
    false
  );
});

test('buildOneSignalTargetClause targets specific users by external_id with deduplication', () => {
  const clause = buildOneSignalTargetClause({
    externalUserIds: ['uid_1', 'uid_2', 'uid_1', '  '],
  });
  assert.deepEqual(clause, {
    include_aliases: { external_id: ['uid_1', 'uid_2'] },
  });
});

test('buildOneSignalTargetClause targets all subscribed users for broadcast', () => {
  const clause = buildOneSignalTargetClause({ targetAudience: 'all' });
  assert.deepEqual(clause, {
    included_segments: ['Subscribed Users'],
  });
});

test('buildOneSignalTargetClause targets online drivers with role + driver_online tags', () => {
  const clause = buildOneSignalTargetClause({ targetAudience: 'online_drivers' });
  assert.deepEqual(clause, {
    filters: [
      { field: 'tag', key: 'role', relation: '=', value: 'driver' },
      { operator: 'AND' },
      { field: 'tag', key: 'driver_online', relation: '=', value: 'true' },
    ],
  });
});

test('buildOneSignalTargetClause targets passengers by role tag and returns null when empty', () => {
  assert.deepEqual(buildOneSignalTargetClause({ targetAudience: 'passenger' }), {
    filters: [{ field: 'tag', key: 'role', relation: '=', value: 'passenger' }],
  });
  assert.equal(buildOneSignalTargetClause({}), null);
});
