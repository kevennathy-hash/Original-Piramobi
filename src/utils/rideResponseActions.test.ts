import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Ride, Vehicle } from '../types';
import {
  buildRideAcceptPayload,
  buildRideCancelPayload,
  classifyAcceptPermissionDenied,
  classifyCancelPermissionDenied,
  filterDriverOpenRides,
  formatRideActionErrorBR,
  isOfflineOrNetworkError,
  isPermissionDeniedError,
  isRideUnavailableOrTerminalError,
  resolveEffectiveCancelledBy,
  sanitizeDriverCoordinates,
  sanitizeTrackingMetrics,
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

test('sanitizeTrackingMetrics strips unknown keys and clamps NaN or negative values', () => {
  assert.equal(sanitizeTrackingMetrics(undefined), undefined);
  assert.equal(sanitizeTrackingMetrics(null), undefined);

  const dirty = {
    updatesCount: 4.6,
    skippedCount: -2,
    skippedStaticCount: Number.NaN,
    skippedLowAccuracyCount: 1,
    gpsFailuresCount: 0,
    notificationsSentCount: 2,
    avgIntervalSeconds: 6.789,
    estimatedWrites: 7,
    estimatedReads: 6,
    unexpectedExtraField: 'should-be-dropped',
  } as unknown as Record<string, unknown>;

  const clean = sanitizeTrackingMetrics(dirty);
  assert.deepEqual(clean, {
    updatesCount: 5,
    skippedCount: 0,
    skippedStaticCount: 0,
    skippedLowAccuracyCount: 1,
    gpsFailuresCount: 0,
    notificationsSentCount: 2,
    avgIntervalSeconds: 6.8,
    estimatedWrites: 7,
    estimatedReads: 6,
  });
  assert.equal('unexpectedExtraField' in (clean as Record<string, unknown>), false);
});

test('resolveEffectiveCancelledBy and buildRideCancelPayload satisfy firestore.rules cancel contract', () => {
  assert.equal(
    resolveEffectiveCancelledBy({
      requestedCancelledBy: 'driver',
      callerUid: 'pass_1',
      passengerId: 'pass_1',
      driverId: 'drv_1',
    }),
    'passenger'
  );
  assert.equal(
    resolveEffectiveCancelledBy({
      requestedCancelledBy: 'system',
      callerUid: 'pass_1',
      passengerId: 'pass_1',
      driverId: '',
    }),
    'system'
  );
  assert.equal(
    resolveEffectiveCancelledBy({
      requestedCancelledBy: 'driver',
      callerUid: 'same_uid',
      passengerId: 'same_uid',
      driverId: 'same_uid',
    }),
    'driver'
  );
  assert.equal(
    resolveEffectiveCancelledBy({
      requestedCancelledBy: 'passenger',
      callerUid: 'drv_1',
      passengerId: 'pass_1',
      driverId: 'drv_1',
    }),
    'driver'
  );

  const allowedCancelKeys = new Set([
    'status',
    'cancelReason',
    'cancelledBy',
    'cancelledAt',
    'historyExpiresAt',
    'trackingMetrics',
  ]);
  const cancelPayload = buildRideCancelPayload({
    cancelledBy: 'passenger',
    reason: '  Desisti da viagem  '.padEnd(280, 'x'),
    trackingMetrics: { updatesCount: 3, notificationsSentCount: 1 },
  });
  assert.equal(cancelPayload.status, 'cancelled');
  assert.equal(cancelPayload.cancelledBy, 'passenger');
  assert.ok(cancelPayload.cancelReason.length <= 240);
  assert.ok(cancelPayload.trackingMetrics);
  for (const key of Object.keys(cancelPayload)) {
    assert.equal(allowedCancelKeys.has(key), true, `Unexpected key in cancel payload: ${key}`);
  }

  const minimalCancel = buildRideCancelPayload({
    cancelledBy: 'driver',
    reason: 'Sem retorno',
    trackingMetrics: null,
  });
  assert.equal('trackingMetrics' in minimalCancel, false);
});

test('classifyCancelPermissionDenied distinguishes expired session vs missing doc vs closed ride vs non-participant', () => {
  assert.match(
    classifyCancelPermissionDenied({
      stage: 'tx_get',
      uidMatchesAuth: false,
      rideExists: true,
      isParticipant: true,
    }),
    /sessão/i
  );
  assert.match(
    classifyCancelPermissionDenied({
      stage: 'tx_get',
      uidMatchesAuth: true,
      rideExists: false,
      isParticipant: false,
    }),
    /não está mais ativa/i
  );
  assert.match(
    classifyCancelPermissionDenied({
      stage: 'tx_update',
      uidMatchesAuth: true,
      rideExists: true,
      isParticipant: true,
      rideStatus: 'completed',
    }),
    /encerrada|cancelada/i
  );
  assert.match(
    classifyCancelPermissionDenied({
      stage: 'tx_update',
      uidMatchesAuth: true,
      rideExists: true,
      isParticipant: false,
      isVerifiedAdmin: false,
      rideStatus: 'searching_driver',
    }),
    /não tem permissão/i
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

  assert.match(
    rulesText,
    /isRideCounterpartyForNotification\(incoming\(\)\.rideId,\s*incoming\(\)\.userId\)/,
    'Notifications creation must restrict cross-user dispatch to active ride counterparties or admin'
  );
  assert.match(
    rulesText,
    /isValidCallerRatingTarget\(incoming\(\)\.lastRatingId,\s*userId\)/,
    'userRatings updates must tie score aggregation to a verified rating document authored by caller'
  );
  assert.ok(
    cancelBranchMatch[0].includes("incoming().cancelledBy in ['passenger', 'system']") &&
      cancelBranchMatch[0].includes("incoming().cancelledBy == 'driver'"),
    'Cancel branch must bind cancelledBy to the caller role in the ride'
  );
});

test('firestore.rules validates ride updates via diff allowlist and blocks tampering of prices, UIDs, and terminal rides', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

  // Legacy/partial compatibility: update path uses isValidRideUpdate rather than full-doc isValidRide
  assert.match(rulesText, /function isValidRideUpdate\(data, prev, rideId\)/);
  assert.match(
    rulesText,
    /match \/rides\/\{rideId\}[\s\S]*?allow update:[\s\S]*?isValidRideUpdate\(incoming\(\), existing\(\), rideId\)/
  );
  assert.ok(
    rulesText.includes("function isValidRideUpdate(data, prev, rideId) {\n      let changed = data.diff(prev).affectedKeys();"),
    'isValidRideUpdate must inspect only changed keys so legacy untouched fields never block accept/cancel'
  );

  // Immutable identity & pricing fields must NOT be in isValidRideUpdate changed allowlist
  const updateFnMatch = rulesText.match(/function isValidRideUpdate\(data, prev, rideId\) \{[\s\S]*?\n    \}/);
  assert.ok(updateFnMatch, 'isValidRideUpdate function must exist');
  const updateFnText = updateFnMatch[0];
  const hasOnlyMatch = updateFnText.match(/changed\.hasOnly\(\[[\s\S]*?\]\)/);
  assert.ok(hasOnlyMatch, 'isValidRideUpdate must enforce changed.hasOnly([...])');
  const hasOnlyList = hasOnlyMatch[0];
  for (const immutableField of ["'passengerId'", "'origin'", "'destination'", "'estimatedPrice'", "'paymentMethod'", "'createdAt'", "'distanceKm'"]) {
    assert.equal(
      hasOnlyList.includes(immutableField),
      false,
      `isValidRideUpdate changed allowlist must not permit mutating ${immutableField}`
    );
  }
  assert.ok(updateFnText.includes("!('id' in prev) || data.id == prev.id"));
  assert.ok(updateFnText.includes("!('passengerId' in prev) || data.passengerId == prev.passengerId"));
  assert.ok(updateFnText.includes("!('createdAt' in prev) || data.createdAt == prev.createdAt"));

  // Null-safe moderation timestamp checks so cleared penalties never throw rule errors
  assert.match(rulesText, /userData\.moderationStartsAt == null \|\| \(userData\.moderationStartsAt is timestamp/);
  assert.match(rulesText, /userData\.moderationEndsAt == null \|\| \(userData\.moderationEndsAt is timestamp/);

  // Terminal states locked against re-accept, re-cancel, or status tampering
  assert.match(rulesText, /!\(existing\(\)\.status in \['completed', 'cancelled', 'expired'\]\)/);

  // Exclusive concurrency lock: only unassigned searching/requested rides can be accepted
  const acceptBranch = rulesText.match(/\/\/ Exclusive Driver Acceptance[\s\S]*?\/\/ Driver Declines Open Ride/)?.[0] || '';
  assert.ok(acceptBranch.includes("existing().status in ['requested', 'searching_driver']"));
  assert.ok(acceptBranch.includes("!('driverId' in existing()) || existing().driverId == '' || existing().driverId == null"));
  assert.ok(acceptBranch.includes("incoming().status == 'accepted'"));
  assert.ok(acceptBranch.includes('isDriverApproved(request.auth.uid) || isAdmin()'));

  // Cancel rules: passenger cannot cancel in_progress; driver can cancel accepted..in_progress
  const cancelBranch = rulesText.match(/\/\/ Passenger or Assigned Driver Cancels[\s\S]*?\/\/ Ride Expiration/)?.[0] || '';
  assert.equal(
    cancelBranch.includes("'driver_arrived'] &&\n                  incoming().cancelledBy in ['passenger', 'system']"),
    true,
    'Passenger cancel must stop at driver_arrived (not in_progress)'
  );
  assert.equal(
    cancelBranch.includes("'in_progress'] &&\n                  incoming().cancelledBy == 'driver'"),
    true,
    'Assigned driver cancel must cover accepted through in_progress'
  );

  // Advance status locks finalPrice to estimatedPrice only when completing
  const advanceBranch = rulesText.match(/\/\/ Assigned Driver Advances Ride Status[\s\S]*?\/\/ Assigned Driver Updates Location/)?.[0] || '';
  assert.ok(advanceBranch.includes("incoming().status == 'completed' && incoming().finalPrice == existing().estimatedPrice"));
  assert.ok(advanceBranch.includes("incoming().status == 'completed' && incoming().paymentStatus == 'paid'"));
});

test('classifyCancelPermissionDenied explains passenger in_progress restriction clearly', () => {
  assert.match(
    classifyCancelPermissionDenied({
      stage: 'tx_update',
      uidMatchesAuth: true,
      rideExists: true,
      isParticipant: true,
      isVerifiedAdmin: false,
      rideStatus: 'in_progress',
      cancelledBy: 'passenger',
    }),
    /viagem já foi iniciada/i
  );
});

test('App, workspaces, and map avoid 1s root countdown re-renders, listener duplication, and permission-error retry loops', () => {
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const passengerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/features/passenger/PassengerWorkspace.tsx'),
    'utf8'
  );
  const driverSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/features/driver/DriverWorkspace.tsx'),
    'utf8'
  );
  const mapSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/OpenStreetMapView.tsx'),
    'utf8'
  );
  const serviceSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/firestoreService.ts'),
    'utf8'
  );

  // Same-UID auth token refresh must not reset profile-checked flags (which caused splash flicker)
  assert.ok(appSrc.includes('const isSameHydratedUser = hydratedUidRef.current === user.uid;'));

  // Main Firestore listener effect must depend on primitive identity fields, not whole objects
  assert.ok(appSrc.includes('fbAuthUser?.uid,'));
  assert.ok(appSrc.includes('fbProfile?.uid,'));

  // Auto-cancel pre-filters attempted IDs before scheduling & never deletes ID on permission-denied
  assert.ok(appSrc.includes('const pool = rawPool.filter((r) => !autoCancelledRideIdsRef.current.has(r.id));'));
  assert.ok(appSrc.includes('if (!isPermissionDeniedError(err) && !isRideUnavailableOrTerminalError(err))'));

  // System timeout cancel aborts harmlessly if driver already accepted
  assert.ok(
    serviceSrc.includes("params.cancelledBy === 'system'") &&
      serviceSrc.includes("data.status !== 'requested'") &&
      serviceSrc.includes("data.status !== 'searching_driver'")
  );

  // Passenger & Driver workspaces isolate 1s countdown intervals into leaf badges/cards
  assert.ok(passengerSrc.includes('function PassengerWaitCountdownCard('));
  assert.ok(driverSrc.includes('function DriverOpenRideCountdownBadge('));
  assert.equal(driverSrc.includes('window.setInterval(() => setNowMs(Date.now()), 1000)'), false);

  // Map component uses primitive origin/destination/driverLocation coordinates in marker effects
  assert.ok(mapSrc.includes('const onlineDriversSig = useMemo('));
  assert.ok(mapSrc.includes('originLat,'));
  assert.ok(mapSrc.includes('destLat,'));
  assert.ok(mapSrc.includes('driverLocLat,'));
});

