import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNotificationExpiresAtIso,
  computeRideHistoryExpiresAtIso,
  formatRemainingHistoryTtlBR,
  formatRemainingNotificationTtlBR,
  isNotificationExpired,
  isRideHistoryExpired,
  NOTIFICATION_RETENTION_MS,
  partitionNotificationsByRetention,
  partitionRidesByRetention,
  RIDE_HISTORY_RETENTION_MS,
} from './rideHistoryRetention';

const BASE_MS = 1_750_000_000_000;

test('active rides never expire regardless of age', () => {
  const oldActiveCreated = new Date(BASE_MS - 72 * 60 * 60 * 1000).toISOString();
  assert.equal(
    isRideHistoryExpired(
      { status: 'in_progress', createdAt: oldActiveCreated },
      BASE_MS
    ),
    false
  );
  assert.equal(
    isRideHistoryExpired(
      { status: 'searching_driver', createdAt: oldActiveCreated },
      BASE_MS
    ),
    false
  );
});

test('completed and cancelled rides stay visible before 24h and expire at >= 24h', () => {
  const completedAt23hAgo = new Date(BASE_MS - 23 * 60 * 60 * 1000).toISOString();
  const completedAt24hAgo = new Date(BASE_MS - RIDE_HISTORY_RETENTION_MS).toISOString();
  const cancelledAt25hAgo = new Date(BASE_MS - 25 * 60 * 60 * 1000).toISOString();

  assert.equal(
    isRideHistoryExpired(
      { status: 'completed', createdAt: completedAt23hAgo, completedAt: completedAt23hAgo },
      BASE_MS
    ),
    false
  );
  assert.equal(
    isRideHistoryExpired(
      { status: 'completed', createdAt: completedAt24hAgo, completedAt: completedAt24hAgo },
      BASE_MS
    ),
    true
  );
  assert.equal(
    isRideHistoryExpired(
      { status: 'cancelled', createdAt: cancelledAt25hAgo, cancelledAt: cancelledAt25hAgo },
      BASE_MS
    ),
    true
  );
});

test('explicit historyExpiresAt overrides fallback timestamps cleanly', () => {
  const recent = new Date(BASE_MS - 2 * 60 * 60 * 1000).toISOString();
  const expiredIso = new Date(BASE_MS - 1000).toISOString();
  const futureIso = new Date(BASE_MS + 60 * 60 * 1000).toISOString();

  assert.equal(
    isRideHistoryExpired(
      { status: 'completed', createdAt: recent, historyExpiresAt: expiredIso },
      BASE_MS
    ),
    true
  );
  assert.equal(
    isRideHistoryExpired(
      { status: 'expired', createdAt: recent, historyExpiresAt: futureIso },
      BASE_MS
    ),
    false
  );
});

test('partitionRidesByRetention splits kept vs expired rides accurately', () => {
  const recent = new Date(BASE_MS - 2 * 60 * 60 * 1000).toISOString();
  const expired = new Date(BASE_MS - 26 * 60 * 60 * 1000).toISOString();

  const result = partitionRidesByRetention(
    [
      { id: 'r_active', status: 'accepted', createdAt: expired },
      { id: 'r_recent', status: 'completed', createdAt: recent, completedAt: recent },
      { id: 'r_old_done', status: 'completed', createdAt: expired, completedAt: expired },
      { id: 'r_old_cancel', status: 'cancelled', createdAt: expired, cancelledAt: expired },
    ],
    BASE_MS
  );

  assert.deepEqual(
    result.kept.map((r) => r.id),
    ['r_active', 'r_recent']
  );
  assert.deepEqual(
    result.expired.map((r) => r.id),
    ['r_old_done', 'r_old_cancel']
  );
});

test('formatRemainingHistoryTtlBR formats remaining hours/minutes and computeRideHistoryExpiresAtIso adds 24h', () => {
  const expiresIso = computeRideHistoryExpiresAtIso(BASE_MS);
  assert.equal(new Date(expiresIso).getTime(), BASE_MS + RIDE_HISTORY_RETENTION_MS);

  const in5h = new Date(BASE_MS + 5 * 60 * 60 * 1000).toISOString();
  assert.equal(
    formatRemainingHistoryTtlBR(
      { status: 'completed', createdAt: new Date(BASE_MS).toISOString(), historyExpiresAt: in5h },
      BASE_MS
    ),
    'Apaga em 5h'
  );
  assert.equal(
    formatRemainingHistoryTtlBR(
      { status: 'accepted', createdAt: new Date(BASE_MS).toISOString() },
      BASE_MS
    ),
    null
  );
});

test('notifications stay visible before 24h and expire at >= 24h', () => {
  const created23hAgo = new Date(BASE_MS - 23 * 60 * 60 * 1000).toISOString();
  const created24hAgo = new Date(BASE_MS - NOTIFICATION_RETENTION_MS).toISOString();

  assert.equal(isNotificationExpired({ createdAt: created23hAgo }, BASE_MS), false);
  assert.equal(isNotificationExpired({ createdAt: created24hAgo }, BASE_MS), true);
  assert.equal(
    isNotificationExpired(
      {
        createdAt: created23hAgo,
        expiresAt: new Date(BASE_MS - 1000).toISOString(),
      },
      BASE_MS
    ),
    true
  );
});

test('partitionNotificationsByRetention and formatRemainingNotificationTtlBR handle 24h TTL accurately', () => {
  const expiresIso = computeNotificationExpiresAtIso(BASE_MS);
  assert.equal(new Date(expiresIso).getTime(), BASE_MS + NOTIFICATION_RETENTION_MS);

  const recent = new Date(BASE_MS - 2 * 60 * 60 * 1000).toISOString();
  const old = new Date(BASE_MS - 25 * 60 * 60 * 1000).toISOString();
  const partitioned = partitionNotificationsByRetention(
    [
      { id: 'n_recent', createdAt: recent },
      { id: 'n_old', createdAt: old },
    ],
    BASE_MS
  );
  assert.deepEqual(
    partitioned.kept.map((n) => n.id),
    ['n_recent']
  );
  assert.deepEqual(
    partitioned.expired.map((n) => n.id),
    ['n_old']
  );
  assert.equal(
    formatRemainingNotificationTtlBR({ createdAt: recent }, BASE_MS),
    'Apaga em 22h'
  );
});
