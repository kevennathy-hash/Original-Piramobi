import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARRIVED_PUSH_BODY,
  calculateDirectDistanceMeters,
  evaluateDriverApproachAutomation,
  formatAutomaticApproachMessage,
  getRemainingCompletionSummarySeconds,
  HOME_COMPLETION_SUMMARY_WINDOW_MS,
  isCompletionSummaryVisibleOnHome,
  isGpsAccuracyAcceptable,
  PROXIMITY_PUSH_BODY,
} from './rideTracking';

test('5-minute post-completion Home summary window strictly follows backend completedAt and expires after 5m', () => {
  const completedAtMs = Date.UTC(2026, 10, 22, 12, 0, 0);
  const ride = {
    status: 'completed' as const,
    completedAt: new Date(completedAtMs).toISOString(),
  };

  assert.equal(isCompletionSummaryVisibleOnHome(ride, completedAtMs + 1000), true);
  assert.equal(getRemainingCompletionSummarySeconds(ride, completedAtMs + 180_000), 120);
  assert.equal(
    isCompletionSummaryVisibleOnHome(ride, completedAtMs + HOME_COMPLETION_SUMMARY_WINDOW_MS - 1000),
    true
  );
  assert.equal(
    isCompletionSummaryVisibleOnHome(ride, completedAtMs + HOME_COMPLETION_SUMMARY_WINDOW_MS),
    false
  );
  assert.equal(
    getRemainingCompletionSummarySeconds(ride, completedAtMs + HOME_COMPLETION_SUMMARY_WINDOW_MS + 5000),
    0
  );
});

test('GPS accuracy validation rejects noisy fixes > 100m or invalid numbers', () => {
  assert.equal(isGpsAccuracyAcceptable(18), true);
  assert.equal(isGpsAccuracyAcceptable(100), true);
  assert.equal(isGpsAccuracyAcceptable(180), false);
  assert.equal(isGpsAccuracyAcceptable(0), false);
  assert.equal(isGpsAccuracyAcceptable(undefined), false);
});

test('evaluateDriverApproachAutomation prevents false triggers on poor GPS and fires proximity/arrival cleanly once', () => {
  const origin = { address: 'Centro, Pirapemas', lat: -3.7267, lng: -44.2225 };

  // ~350m away from origin
  const nearbyPoint = { lat: -3.7236, lng: -44.2225 };
  assert.ok(calculateDirectDistanceMeters(origin, nearbyPoint) < 500);

  // Bad GPS source/accuracy does not trigger automation
  const poorFix = evaluateDriverApproachAutomation({
    ride: { id: 'r1', status: 'accepted', origin },
    driverLocation: origin,
    gpsAccuracyMeters: 250,
    gpsSource: 'gps',
  });
  assert.equal(poorFix.nextStatus, null);
  assert.equal(poorFix.triggerProximityPush, false);
  assert.equal(poorFix.triggerArrivalPush, false);

  // Valid GPS inside 500m transitions accepted -> driver_nearby and triggers proximity push once
  const nearFix = evaluateDriverApproachAutomation({
    ride: { id: 'r1', status: 'accepted', origin },
    driverLocation: nearbyPoint,
    gpsAccuracyMeters: 20,
    gpsSource: 'gps',
  });
  assert.equal(nearFix.nextStatus, 'driver_nearby');
  assert.equal(nearFix.triggerProximityPush, true);
  assert.equal(nearFix.triggerArrivalPush, false);

  // Already notified proximity should NOT re-trigger
  const nearFixRepeat = evaluateDriverApproachAutomation({
    ride: {
      id: 'r1',
      status: 'driver_nearby',
      origin,
      proximityNotifiedAt: '2026-11-22T12:01:00.000Z',
    },
    driverLocation: nearbyPoint,
    gpsAccuracyMeters: 20,
    gpsSource: 'gps',
  });
  assert.equal(nearFixRepeat.triggerProximityPush, false);

  // Valid GPS within 100m arrival radius transitions automatically to driver_arrived once
  const arrivedFix = evaluateDriverApproachAutomation({
    ride: {
      id: 'r1',
      status: 'driver_nearby',
      origin,
      proximityNotifiedAt: '2026-11-22T12:01:00.000Z',
    },
    driverLocation: { lat: -3.7269, lng: -44.2225 },
    gpsAccuracyMeters: 15,
    gpsSource: 'gps',
  });
  assert.equal(arrivedFix.nextStatus, 'driver_arrived');
  assert.equal(arrivedFix.triggerArrivalPush, true);
});

test('formatAutomaticApproachMessage builds dynamic ETA and arrival messages', () => {
  assert.equal(
    formatAutomaticApproachMessage({ status: 'driver_arriving', etaMinutes: 6, distanceMeters: 2500 }),
    'Seu motorista está a 6 minutos de você.'
  );
  assert.equal(
    formatAutomaticApproachMessage({ status: 'driver_arriving', etaMinutes: 2, distanceMeters: 800 }),
    'Seu motorista está chegando.'
  );
  assert.equal(
    formatAutomaticApproachMessage({ status: 'driver_arriving', etaMinutes: 1, distanceMeters: 300 }),
    PROXIMITY_PUSH_BODY
  );
  assert.equal(
    formatAutomaticApproachMessage({ status: 'driver_arrived', etaMinutes: 0, distanceMeters: 10 }),
    ARRIVED_PUSH_BODY
  );
});
