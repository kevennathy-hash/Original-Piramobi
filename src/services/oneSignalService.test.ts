import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPushIdempotencyKey,
  clearPushDeduplicationCache,
  shouldSkipDuplicatePush,
  toOneSignalUuid,
} from './oneSignalService.ts';
import {
  buildOneSignalNotificationPayload,
  buildOneSignalTargetClause,
  DEFAULT_PRODUCTION_APP_URL,
  resolveCanonicalAppUrl,
} from './oneSignalTargeting.ts';

test('buildPushIdempotencyKey creates deterministic, safe keys', () => {
  const key = buildPushIdempotencyKey('ride_accepted', 'ride_123', 'user-abc');
  assert.equal(key, 'piramobi_ride_accepted_ride_123_user-abc');
});

test('toOneSignalUuid converts arbitrary keys into deterministic valid RFC 4122 UUIDs', () => {
  const uuid1 = toOneSignalUuid('piramobi_ride_accepted_ride_123_user_456');
  const uuid2 = toOneSignalUuid('piramobi_ride_accepted_ride_123_user_456');
  const uuidOther = toOneSignalUuid('piramobi_ride_started_ride_123_user_456');
  assert.equal(uuid1, uuid2);
  assert.notEqual(uuid1, uuidOther);
  assert.match(uuid1, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(
    toOneSignalUuid('550E8400-E29B-41D4-A716-446655440000'),
    '550e8400-e29b-41d4-a716-446655440000'
  );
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

test('resolveCanonicalAppUrl falls back to canonical production workers.dev domain and normalizes slash', () => {
  assert.equal(resolveCanonicalAppUrl('', ''), DEFAULT_PRODUCTION_APP_URL);
  assert.equal(
    resolveCanonicalAppUrl('https://original-piramobi.kevennathy.workers.dev', null),
    'https://original-piramobi.kevennathy.workers.dev/'
  );
});

test('buildOneSignalNotificationPayload sets web_url ONLY and omits top-level url for Median.co in-app launch', () => {
  const payload = buildOneSignalNotificationPayload({
    appId: 'test-app-id',
    title: 'Nova corrida',
    body: 'Passageiro solicitou corrida',
    targetClause: { include_aliases: { external_id: ['driver_1'] } },
    canonicalAppUrl: DEFAULT_PRODUCTION_APP_URL,
    eventType: 'ride_requested',
    rideId: 'ride_1',
  });

  assert.equal('url' in payload, false);
  assert.equal(payload.web_url, DEFAULT_PRODUCTION_APP_URL);
  assert.equal((payload.data as Record<string, unknown>).targetUrl, DEFAULT_PRODUCTION_APP_URL);
});

