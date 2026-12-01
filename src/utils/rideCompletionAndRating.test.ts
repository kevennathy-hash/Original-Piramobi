import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildCommissionScalarPayload,
  computeNextDriverTotals,
  computeUpdatedUserRatingSummary,
  formatRatingErrorBR,
  formatRideCompletionErrorBR,
  resolveAtomicRideCompletionDecision,
  resolveLiveRatingStats,
  validateBidirectionalRatingInput,
} from './rideCompletionAndRating';

test('buildCommissionScalarPayload sanitizes empty strings, matches estimatedPrice/finalPrice split, and satisfies Firestore bounds', () => {
  const payload = buildCommissionScalarPayload({
    ride: {
      id: 'ride_abc123',
      driverId: 'drv_1',
      driverName: '   ',
      passengerName: '',
      origin: { address: '  ', lat: -3.72, lng: -44.56 },
      destination: { address: 'São Luís - MA', lat: -2.53, lng: -44.3 },
      vehicleType: 'car',
      paymentMethod: 'pix',
      estimatedPrice: 150,
      finalPrice: 150,
    },
    commissionRate: 10,
    completedAtIso: '2026-11-29T14:00:00.000Z',
  });

  assert.equal(payload.id, 'comm_ride_abc123');
  assert.equal(payload.driverName, 'Motorista PiraMobi');
  assert.equal(payload.passengerName, 'Passageiro');
  assert.equal(payload.originAddress, 'Pirapemas - MA');
  assert.equal(payload.destinationAddress, 'São Luís - MA');
  assert.equal(payload.grossAmount, 150);
  assert.equal(payload.commissionRate, 10);
  assert.equal(payload.commissionAmount, 15);
  assert.equal(payload.netAmount, 135);
  assert.equal(payload.competenceMonth, '2026-11');
  assert.equal(payload.status, 'pending');
});

test('resolveAtomicRideCompletionDecision guarantees idempotency and recovery without double counting', () => {
  assert.deepEqual(
    resolveAtomicRideCompletionDecision({
      callerUid: 'drv_1',
      rideDriverId: 'drv_1',
      rideStatus: 'in_progress',
      commissionExists: false,
    }),
    { action: 'complete_and_record' }
  );

  // Already completed without commission record -> recover finance only
  assert.deepEqual(
    resolveAtomicRideCompletionDecision({
      callerUid: 'drv_1',
      rideDriverId: 'drv_1',
      rideStatus: 'completed',
      commissionExists: false,
    }),
    { action: 'recover_finance' }
  );

  // Already completed AND commission exists -> idempotent no-op (never duplicates commission/earnings)
  assert.deepEqual(
    resolveAtomicRideCompletionDecision({
      callerUid: 'drv_1',
      rideDriverId: 'drv_1',
      rideStatus: 'completed',
      commissionExists: true,
    }),
    { action: 'noop_already_recorded' }
  );

  // Rejects non-assigned driver, cancelled rides, and unstarted rides
  assert.throws(() =>
    resolveAtomicRideCompletionDecision({
      callerUid: 'other_drv',
      rideDriverId: 'drv_1',
      rideStatus: 'in_progress',
      commissionExists: false,
    })
  );
  assert.throws(() =>
    resolveAtomicRideCompletionDecision({
      callerUid: 'drv_1',
      rideDriverId: 'drv_1',
      rideStatus: 'cancelled',
      commissionExists: false,
    })
  );
  assert.throws(() =>
    resolveAtomicRideCompletionDecision({
      callerUid: 'drv_1',
      rideDriverId: 'drv_1',
      rideStatus: 'accepted',
      commissionExists: false,
    })
  );
});

test('computeNextDriverTotals safely increments ride count and net earnings even from missing/null fields', () => {
  assert.deepEqual(computeNextDriverTotals(null, 27.5), {
    totalRides: 1,
    totalEarnings: 27.5,
  });
  assert.deepEqual(computeNextDriverTotals({ totalRides: 4, totalEarnings: 110.25 }, 45), {
    totalRides: 5,
    totalEarnings: 155.25,
  });
});

test('validateBidirectionalRatingInput enforces all participant, status, duplicate, and 1-5 score rules', () => {
  const passengerOk = validateBidirectionalRatingInput({
    callerUid: 'pass_1',
    rideId: 'ride_1',
    raterRole: 'passenger',
    passengerId: 'pass_1',
    driverId: 'drv_1',
    rideStatus: 'completed',
    ridePassengerId: 'pass_1',
    rideDriverId: 'drv_1',
    score: 5,
    alreadyRatedFlag: false,
  });
  assert.equal(passengerOk.allowed, true);
  assert.equal(passengerOk.ratingId, 'rat_p_ride_1');
  assert.equal(passengerOk.targetUserId, 'drv_1');

  const driverOk = validateBidirectionalRatingInput({
    callerUid: 'drv_1',
    rideId: 'ride_1',
    raterRole: 'driver',
    passengerId: 'pass_1',
    driverId: 'drv_1',
    rideStatus: 'completed',
    ridePassengerId: 'pass_1',
    rideDriverId: 'drv_1',
    score: 4,
    alreadyRatedFlag: false,
  });
  assert.equal(driverOk.allowed, true);
  assert.equal(driverOk.ratingId, 'rat_d_ride_1');
  assert.equal(driverOk.targetUserId, 'pass_1');

  // Cannot rate uncompleted ride
  assert.equal(
    validateBidirectionalRatingInput({
      callerUid: 'pass_1',
      rideId: 'ride_1',
      raterRole: 'passenger',
      passengerId: 'pass_1',
      driverId: 'drv_1',
      rideStatus: 'in_progress',
      ridePassengerId: 'pass_1',
      rideDriverId: 'drv_1',
      score: 5,
    }).allowed,
    false
  );

  // Non-participant blocked
  assert.equal(
    validateBidirectionalRatingInput({
      callerUid: 'intruder_uid',
      rideId: 'ride_1',
      raterRole: 'passenger',
      passengerId: 'pass_1',
      driverId: 'drv_1',
      rideStatus: 'completed',
      ridePassengerId: 'pass_1',
      rideDriverId: 'drv_1',
      score: 1,
    }).allowed,
    false
  );

  // Duplicate rating blocked
  assert.equal(
    validateBidirectionalRatingInput({
      callerUid: 'drv_1',
      rideId: 'ride_1',
      raterRole: 'driver',
      passengerId: 'pass_1',
      driverId: 'drv_1',
      rideStatus: 'completed',
      ridePassengerId: 'pass_1',
      rideDriverId: 'drv_1',
      score: 5,
      alreadyRatedFlag: true,
    }).allowed,
    false
  );

  // Invalid score bounds blocked
  assert.equal(
    validateBidirectionalRatingInput({
      callerUid: 'pass_1',
      rideId: 'ride_1',
      raterRole: 'passenger',
      passengerId: 'pass_1',
      driverId: 'drv_1',
      rideStatus: 'completed',
      ridePassengerId: 'pass_1',
      rideDriverId: 'drv_1',
      score: 6,
    }).allowed,
    false
  );
  assert.equal(
    validateBidirectionalRatingInput({
      callerUid: 'pass_1',
      rideId: 'ride_1',
      raterRole: 'passenger',
      passengerId: 'pass_1',
      driverId: 'drv_1',
      rideStatus: 'completed',
      ridePassengerId: 'pass_1',
      rideDriverId: 'drv_1',
      score: 0,
    }).allowed,
    false
  );
});

test('computeUpdatedUserRatingSummary calculates cumulative averages accurately and prevents duplicate counting by ratingId', () => {
  const first = computeUpdatedUserRatingSummary(null, {
    targetUserId: 'drv_1',
    ratingId: 'rat_p_r1',
    score: 5,
  });
  assert.equal(first.changed, true);
  assert.equal(first.averageRating, 5);
  assert.equal(first.totalRatings, 1);

  const second = computeUpdatedUserRatingSummary(first, {
    targetUserId: 'drv_1',
    ratingId: 'rat_p_r2',
    score: 4,
  });
  assert.equal(second.changed, true);
  assert.equal(second.averageRating, 4.5);
  assert.equal(second.totalRatings, 2);

  // Re-applying same ratingId never double counts
  const dup = computeUpdatedUserRatingSummary(second, {
    targetUserId: 'drv_1',
    ratingId: 'rat_p_r2',
    score: 4,
  });
  assert.equal(dup.changed, false);
  assert.equal(dup.averageRating, 4.5);
  assert.equal(dup.totalRatings, 2);
});

test('resolveLiveRatingStats uses summary when current and falls back cleanly when received list grows', () => {
  assert.deepEqual(
    resolveLiveRatingStats({
      summary: { uid: 'drv_1', averageRating: 4.75, totalRatings: 4, updatedAt: '2026-11-29T10:00:00Z' },
      receivedRatings: [{ score: 5 }, { score: 4 }],
      fallbackAverage: 5,
    }),
    { average: 4.75, count: 4 }
  );

  assert.deepEqual(
    resolveLiveRatingStats({
      summary: { uid: 'drv_1', averageRating: 5, totalRatings: 1, updatedAt: '2026-11-29T10:00:00Z' },
      receivedRatings: [{ score: 5 }, { score: 3 }],
      fallbackAverage: 5,
    }),
    { average: 4, count: 2 }
  );

  assert.deepEqual(
    resolveLiveRatingStats({
      summary: null,
      receivedRatings: [],
      fallbackAverage: 4.8,
    }),
    { average: 4.8, count: 0 }
  );
});

test('formatRideCompletionErrorBR & formatRatingErrorBR produce clear Portuguese guidance without raw JSON', () => {
  const perm = new Error(
    JSON.stringify({
      error: 'Missing or insufficient permissions.',
      operationType: 'create',
      path: 'driverCommissions/comm_ride_1',
    })
  );
  assert.match(formatRideCompletionErrorBR(perm), /permissão/i);
  assert.match(formatRatingErrorBR(perm), /avaliação/i);
});

test('firestore.rules allows null-resource existence checks on commissions, statements, and ratings and uses existsAfter/getAfter for atomic transactions', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

  // Must NEVER use permissive catch-all rules
  assert.equal(/allow\s+read\s*,\s*write\s*:\s*if\s+true/.test(rulesText), false);

  // Critical allow get null-safety for transaction tx.get() / getDoc() before doc exists
  assert.match(
    rulesText,
    /match \/driverCommissions\/\{commissionId\}[\s\S]*?allow get:[\s\S]*?resource == null \|\|/
  );
  assert.match(
    rulesText,
    /match \/driverMonthlyStatements\/\{statementId\}[\s\S]*?allow get:[\s\S]*?resource == null \|\|/
  );
  assert.match(
    rulesText,
    /match \/ratings\/\{ratingId\}[\s\S]*?allow get:[\s\S]*?resource == null \|\|/
  );

  // Atomic ride completion + commission creation must evaluate post-transaction ride state via existsAfter/getAfter
  const completedHelperMatch = rulesText.match(/function isCompletedDriverRide\([\s\S]*?\n    \}/);
  assert.ok(completedHelperMatch, 'isCompletedDriverRide helper must exist');
  assert.ok(completedHelperMatch[0].includes('existsAfter(ridePath)'));
  assert.ok(completedHelperMatch[0].includes('getAfter(ridePath)'));

  // Atomic bidirectional rating + userRatings summary update must evaluate post-transaction rating doc via existsAfter/getAfter
  const ratingTargetMatch = rulesText.match(/function isValidCallerRatingTarget\([\s\S]*?\n    \}/);
  assert.ok(ratingTargetMatch, 'isValidCallerRatingTarget helper must exist');
  assert.ok(ratingTargetMatch[0].includes('existsAfter(ratingPath)'));
  assert.ok(ratingTargetMatch[0].includes('getAfter(ratingPath)'));
});
