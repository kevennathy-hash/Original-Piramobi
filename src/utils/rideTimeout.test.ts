import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_REQUEST_TIMEOUT_SECONDS,
  NO_DRIVER_TIMEOUT_REASON,
  findTimedOutUnacceptedRides,
  formatCountdownMMSS,
  formatNoDriverTimeoutReason,
  getNextTimeoutDelayMs,
  getRemainingRequestSeconds,
  isUnacceptedRideTimedOut,
} from './rideTimeout';

const BASE_MS = Date.parse('2026-11-21T12:00:00.000Z');

test('default request timeout is 2 minutes (120 seconds) with clear reason message', () => {
  assert.equal(DEFAULT_REQUEST_TIMEOUT_SECONDS, 120);
  assert.equal(formatNoDriverTimeoutReason(120), NO_DRIVER_TIMEOUT_REASON);
  assert.equal(
    formatNoDriverTimeoutReason(60),
    'Cancelada automaticamente: nenhum motorista aceitou dentro de 1 minuto.'
  );
  assert.equal(
    formatNoDriverTimeoutReason(45),
    'Cancelada automaticamente: nenhum motorista aceitou dentro de 45 segundos.'
  );
});

test('isUnacceptedRideTimedOut returns true only at or after 2 minutes without driver acceptance', () => {
  const createdAt = new Date(BASE_MS).toISOString();
  const expiresAt = BASE_MS + 120_000;

  assert.equal(
    isUnacceptedRideTimedOut(
      { status: 'searching_driver', driverId: '', createdAt, expiresAt },
      BASE_MS + 119_000
    ),
    false
  );
  assert.equal(
    isUnacceptedRideTimedOut(
      { status: 'searching_driver', driverId: '', createdAt, expiresAt },
      BASE_MS + 120_000
    ),
    true
  );
  // Accepted rides must never time out even past expiresAt
  assert.equal(
    isUnacceptedRideTimedOut(
      { status: 'accepted', driverId: 'drv_1', createdAt, expiresAt },
      BASE_MS + 180_000
    ),
    false
  );
  // Completed / cancelled rides must not be re-cancelled
  assert.equal(
    isUnacceptedRideTimedOut(
      { status: 'cancelled', driverId: '', createdAt, expiresAt },
      BASE_MS + 180_000
    ),
    false
  );
});

test('getRemainingRequestSeconds, formatCountdownMMSS, and getNextTimeoutDelayMs calculate accurately', () => {
  const createdAt = new Date(BASE_MS).toISOString();
  const expiresAt = BASE_MS + 120_000;

  assert.equal(
    getRemainingRequestSeconds({ createdAt, expiresAt }, BASE_MS + 45_000),
    75
  );
  assert.equal(formatCountdownMMSS(120), '02:00');
  assert.equal(formatCountdownMMSS(75), '01:15');
  assert.equal(formatCountdownMMSS(5), '00:05');
  assert.equal(formatCountdownMMSS(0), '00:00');

  const delay = getNextTimeoutDelayMs(
    [
      { status: 'completed', driverId: 'd1', createdAt, expiresAt: BASE_MS + 5_000 },
      { status: 'searching_driver', driverId: '', createdAt, expiresAt },
    ],
    BASE_MS + 30_000
  );
  assert.equal(delay, 90_000);
});

test('findTimedOutUnacceptedRides filters strictly expired searching rides', () => {
  const createdAt = new Date(BASE_MS).toISOString();
  const rides = [
    { id: 'r_expired', status: 'searching_driver' as const, driverId: '', createdAt, expiresAt: BASE_MS + 120_000 },
    { id: 'r_active', status: 'searching_driver' as const, driverId: '', createdAt, expiresAt: BASE_MS + 200_000 },
    { id: 'r_accepted', status: 'accepted' as const, driverId: 'drv_1', createdAt, expiresAt: BASE_MS + 120_000 },
  ];

  const timedOut = findTimedOutUnacceptedRides(rides, BASE_MS + 125_000);
  assert.deepEqual(
    timedOut.map((r) => r.id),
    ['r_expired']
  );
});
