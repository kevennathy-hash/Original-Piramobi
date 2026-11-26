import test from 'node:test';
import assert from 'node:assert/strict';
import type { Ride } from '../types';
import {
  filterDriverOpenRides,
  formatRideActionErrorBR,
  isOfflineOrNetworkError,
  isRideUnavailableOrTerminalError,
  sanitizeDriverCoordinates,
} from './rideResponseActions';

function makeOpenRide(overrides: Partial<Ride> = {}): Ride {
  return {
    id: 'ride_1',
    passengerId: 'pass_1',
    passengerName: 'Maria',
    vehicleType: 'car',
    origin: { address: 'Praça da Matriz', lat: -3.7267, lng: -44.5608 },
    destination: { address: 'Hospital', lat: -3.73, lng: -44.565 },
    distanceKm: 2.1,
    passengerCount: 1,
    estimatedPrice: 12,
    paymentMethod: 'cash',
    paymentStatus: 'pending',
    status: 'searching_driver',
    declinedBy: [],
    expiresAt: 2_000_000,
    rated: false,
    createdAt: '2026-11-26T00:00:00.000Z',
    ...overrides,
  };
}

test('sanitizeDriverCoordinates preserves valid coordinates and rejects invalid values', () => {
  assert.deepEqual(sanitizeDriverCoordinates({ lat: -3.7267, lng: -44.5608 }), {
    lat: -3.7267,
    lng: -44.5608,
  });
  assert.equal(sanitizeDriverCoordinates({ lat: Number.NaN, lng: -44.56 }), undefined);
  assert.equal(sanitizeDriverCoordinates({ lat: 95, lng: -44.56 }), undefined);
  assert.equal(sanitizeDriverCoordinates(null), undefined);
  assert.equal(sanitizeDriverCoordinates(undefined), undefined);
});

test('formatRideActionErrorBR parses JSON-wrapped Firestore errors and offline states', () => {
  const offlineJsonErr = new Error(
    JSON.stringify({
      error: 'Failed to get document because the client is offline.',
      operationType: 'update',
      path: 'rides/ride_1',
    })
  );
  assert.equal(isOfflineOrNetworkError(offlineJsonErr), true);
  assert.match(formatRideActionErrorBR(offlineJsonErr, 'accept'), /conexão/i);

  const permErr = new Error(
    JSON.stringify({
      error: 'Missing or insufficient permissions.',
      operationType: 'update',
      path: 'rides/ride_1',
    })
  );
  assert.match(formatRideActionErrorBR(permErr, 'accept'), /aprovado|encerrada/i);
  assert.match(formatRideActionErrorBR(permErr, 'decline'), /recusar/i);

  const notFoundErr = new Error('not-found: No document to update');
  assert.equal(isRideUnavailableOrTerminalError(notFoundErr), true);
  assert.match(formatRideActionErrorBR(notFoundErr, 'accept'), /disponível/i);
});

test('filterDriverOpenRides hides declined, optimistic-declined, expired, and mismatched rides', () => {
  const rides: Ride[] = [
    makeOpenRide({ id: 'r_keep' }),
    makeOpenRide({ id: 'r_declined_db', declinedBy: ['drv_1'] }),
    makeOpenRide({ id: 'r_declined_opt' }),
    makeOpenRide({ id: 'r_expired', expiresAt: 900_000 }),
    makeOpenRide({ id: 'r_self', passengerId: 'drv_1' }),
    makeOpenRide({ id: 'r_moto', vehicleType: 'moto' }),
  ];

  const visible = filterDriverOpenRides({
    isDriverOnline: true,
    hasActiveRide: false,
    openRides: rides,
    driverUid: 'drv_1',
    driverVehicleType: 'car',
    optimisticDeclinedIds: ['r_declined_opt'],
    nowMs: 1_000_000,
  });

  assert.deepEqual(
    visible.map((r) => r.id),
    ['r_keep']
  );

  const offlineVisible = filterDriverOpenRides({
    isDriverOnline: false,
    hasActiveRide: false,
    openRides: rides,
    driverUid: 'drv_1',
    driverVehicleType: 'car',
    optimisticDeclinedIds: [],
    nowMs: 1_000_000,
  });
  assert.equal(offlineVisible.length, 0);
});
