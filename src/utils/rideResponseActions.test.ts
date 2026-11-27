import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Ride, Vehicle } from '../types';
import {
  buildRideAcceptPayload,
  classifyAcceptPermissionDenied,
  filterDriverOpenRides,
  formatRideActionErrorBR,
  isOfflineOrNetworkError,
  isPermissionDeniedError,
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

function makeVehicle(overrides: Partial<Vehicle> = {}): Vehicle {
  return {
    id: 'veh_1',
    driverId: 'drv_1',
    vehicleType: 'car',
    brand: 'Volkswagen',
    model: 'Fox',
    color: 'Prata',
    plate: 'nhh3975',
    year: 2018,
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

test('buildRideAcceptPayload matches Firestore accept allowlist, strips unsafe photo/cash Pix, and clamps bounds', () => {
  const allowedAcceptKeys = new Set([
    'driverId',
    'driverName',
    'driverPhone',
    'driverPhotoURL',
    'driverPixKey',
    'driverRating',
    'vehicleInfo',
    'driverLocation',
    'status',
    'acceptedAt',
  ]);

  const cashPayload = buildRideAcceptPayload({
    driverId: 'drv_1',
    driverName: 'Carlos Motorista',
    driverPhone: '(99) 99999-0000',
    driverPhotoURL: 'javascript:alert(1)',
    driverPixKey: 'carlos@pix.com',
    driverRating: 7.5,
    paymentMethod: 'cash',
    vehicle: makeVehicle({ year: 1980 }),
    driverLocation: { lat: Number.NaN, lng: 0 },
    fallbackOrigin: { lat: -3.7267, lng: -44.5608 },
  });

  assert.equal('driverPhotoURL' in cashPayload, false);
  assert.equal('driverPixKey' in cashPayload, false);
  assert.equal(cashPayload.driverRating, 5);
  assert.deepEqual(cashPayload.driverLocation, { lat: -3.7267, lng: -44.5608 });
  assert.equal(cashPayload.vehicleInfo.plate, 'NHH3975');
  assert.ok(cashPayload.vehicleInfo.year >= 1995 && cashPayload.vehicleInfo.year <= 2030);
  for (const key of Object.keys(cashPayload)) {
    assert.equal(allowedAcceptKeys.has(key), true, `Unexpected key in cash accept payload: ${key}`);
  }

  const pixPayload = buildRideAcceptPayload({
    driverId: 'drv_1',
    driverName: 'Carlos Motorista',
    driverPhone: '(99) 99999-0000',
    driverPhotoURL: 'https://cdn.example.com/driver.jpg',
    driverPixKey: 'carlos@pix.com',
    driverRating: 4.9,
    paymentMethod: 'pix',
    vehicle: makeVehicle(),
    driverLocation: { lat: -3.728, lng: -44.561 },
  });

  assert.equal(pixPayload.driverPhotoURL, 'https://cdn.example.com/driver.jpg');
  assert.equal(pixPayload.driverPixKey, 'carlos@pix.com');
  assert.deepEqual(pixPayload.driverLocation, { lat: -3.728, lng: -44.561 });
  for (const key of Object.keys(pixPayload)) {
    assert.equal(allowedAcceptKeys.has(key), true, `Unexpected key in pix accept payload: ${key}`);
  }
});

test('classifyAcceptPermissionDenied distinguishes race vs unapproved driver vs restricted user vs expired session', () => {
  assert.match(
    classifyAcceptPermissionDenied({
      stage: 'tx_get',
      uidMatchesAuth: false,
      driverDocExists: true,
      driverApprovalStatus: 'approved',
    }),
    /sessão/i
  );

  assert.match(
    classifyAcceptPermissionDenied({
      stage: 'tx_get',
      uidMatchesAuth: true,
      driverDocExists: true,
      driverApprovalStatus: 'approved',
      userRestricted: true,
    }),
    /restrita/i
  );

  assert.match(
    classifyAcceptPermissionDenied({
      stage: 'tx_get',
      uidMatchesAuth: true,
      driverDocExists: true,
      driverApprovalStatus: 'pending_approval',
    }),
    /aprovado/i
  );

  assert.match(
    classifyAcceptPermissionDenied({
      stage: 'tx_get',
      uidMatchesAuth: true,
      driverDocExists: true,
      driverApprovalStatus: 'approved',
    }),
    /outro motorista|encerrada/i
  );

  assert.match(
    classifyAcceptPermissionDenied({
      stage: 'tx_update',
      uidMatchesAuth: true,
      driverDocExists: true,
      driverApprovalStatus: 'approved',
    }),
    /servidor/i
  );
});

test('formatRideActionErrorBR parses JSON-wrapped Firestore errors, offline states, and terminal closed-ride declines', () => {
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
  assert.equal(isPermissionDeniedError(permErr), true);
  assert.match(formatRideActionErrorBR(permErr, 'accept'), /aprovado|encerrada/i);
  assert.match(formatRideActionErrorBR(permErr, 'decline'), /recusar/i);

  const notFoundErr = new Error('not-found: No document to update');
  assert.equal(isRideUnavailableOrTerminalError(notFoundErr), true);
  assert.match(formatRideActionErrorBR(notFoundErr, 'accept'), /disponível/i);

  const closedRaceErr = new Error(
    'Esta corrida já foi encerrada ou aceita por outro motorista e não está mais disponível.'
  );
  assert.equal(isRideUnavailableOrTerminalError(closedRaceErr), true);

  assert.match(formatRideActionErrorBR(permErr, 'cancel'), /cancelar/i);
  assert.match(formatRideActionErrorBR(offlineJsonErr, 'cancel'), /conexão/i);
  assert.match(formatRideActionErrorBR(notFoundErr, 'cancel'), /encerrada|cancelamento/i);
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

test('firestore.rules keeps helper lookup counts within limits, avoids null ternaries, and guards optional driverId and token claims', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

  assert.match(rulesText, /'email_verified' in request\.auth\.token/);
  assert.match(rulesText, /'email' in request\.auth\.token/);

  const restrictedMatch = rulesText.match(/function isCallerRestricted\(\) \{[\s\S]*?\n    \}/);
  assert.ok(restrictedMatch, 'isCallerRestricted helper must exist');
  assert.equal((restrictedMatch[0].match(/\bexists\(/g) || []).length, 1);
  assert.equal((restrictedMatch[0].match(/\bget\(/g) || []).length, 1);
  assert.equal(restrictedMatch[0].includes(': null'), false);

  const approvedMatch = rulesText.match(/function isDriverApproved\(driverId\) \{[\s\S]*?\n    \}/);
  assert.ok(approvedMatch, 'isDriverApproved helper must exist');
  assert.equal((approvedMatch[0].match(/\bexists\(/g) || []).length, 1);
  assert.equal((approvedMatch[0].match(/\bget\(/g) || []).length, 1);
  assert.equal(approvedMatch[0].includes(': null'), false);

  const acceptBranchMatch = rulesText.match(
    /\/\/ Exclusive Driver Acceptance[\s\S]*?\/\/ Driver Declines Open Ride/
  );
  assert.ok(acceptBranchMatch, 'Accept branch must exist in firestore.rules');
  const acceptText = acceptBranchMatch[0];
  assert.ok(
    acceptText.indexOf("'driverId' in incoming()") < acceptText.indexOf('incoming().driverId =='),
    'Accept branch must guard incoming().driverId before comparing to uid'
  );
  assert.ok(
    acceptText.indexOf('affectedKeys().hasOnly') < acceptText.indexOf('isDriverApproved('),
    'Accept branch must short-circuit affectedKeys before isDriverApproved'
  );

  const cancelBranchMatch = rulesText.match(
    /\/\/ Passenger or Assigned Driver Cancels[\s\S]*?\/\/ Ride Expiration/
  );
  assert.ok(cancelBranchMatch, 'Cancel branch must exist in firestore.rules');
  assert.ok(
    cancelBranchMatch[0].includes("'driverId' in existing() && existing().driverId == request.auth.uid"),
    'Cancel branch must guard existing().driverId'
  );

  const advanceBranchMatch = rulesText.match(
    /\/\/ Assigned Driver Advances Ride Status[\s\S]*?\/\/ Assigned Driver Updates Location/
  );
  assert.ok(advanceBranchMatch, 'Advance branch must exist in firestore.rules');
  assert.ok(
    advanceBranchMatch[0].includes("'driverId' in existing()"),
    'Advance branch must guard existing().driverId so unaccepted passenger cancel never crashes'
  );

  const declineBranchMatch = rulesText.match(
    /\/\/ Driver Declines Open Ride[\s\S]*?\/\/ Assigned Driver Advances Ride Status/
  );
  assert.ok(declineBranchMatch, 'Decline branch must exist in firestore.rules');
  const declineText = declineBranchMatch[0];
  assert.ok(
    declineText.indexOf("affectedKeys().hasOnly(['declinedBy'])") <
      declineText.indexOf('isDriverApproved('),
    'Decline branch must short-circuit affectedKeys before isDriverApproved'
  );
});
