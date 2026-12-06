import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOARDING_CONFIRMATION_WINDOW_MS,
  DEFAULT_DISTANT_INTERVAL_SEC,
  DEFAULT_IN_PROGRESS_INTERVAL_SEC,
  DEFAULT_NEAR_INTERVAL_SEC,
  DRIVER_WAITING_LOCATION_MESSAGE,
  PASSENGER_LOCATION_UNAVAILABLE_MESSAGE,
  TRACKING_ARCHITECTURE_DECISION,
  computeTrackingConsumptionReport,
  evaluateAutomatedRideLifecycle,
  evaluateDestinationProximityAlert,
  evaluateLocationSampleGate,
  formatDriverStandbyLocationStatus,
  formatDriverTrackingStatusMessage,
  formatLastGpsUpdateBR,
  formatPassengerTrackingStatusMessage,
  isTrackingLocationStale,
  selectAdaptiveTrackingIntervalMs,
  shouldRefreshRoadRouteEstimate,
} from './smartRideTracking';
import { getMedianBackgroundGpsStatusNotice } from '../services/medianBridge';
import { canTransitionRideStatus } from './rideEngine';
import { RIDE_HISTORY_RETENTION_MS } from './rideHistoryRetention';
import type { RideLiveTracking } from '../types';

const PIRAPEMAS_ORIGIN = { address: 'Praça Central, Pirapemas', lat: -3.7267, lng: -44.2225 };

test('5.12.1 selectAdaptiveTrackingIntervalMs adapts interval by distance, phase, network, battery, and terminal state', () => {
  // Distant approach (default 18s -> 15-20s window)
  const distant = selectAdaptiveTrackingIntervalMs({
    status: 'driver_en_route',
    distanceToTargetMeters: 2400,
  });
  assert.equal(distant.intervalMs, DEFAULT_DISTANT_INTERVAL_SEC * 1000);
  assert.equal(distant.tier, 'distant');

  // Near pickup (default 6s -> 5-8s window)
  const near = selectAdaptiveTrackingIntervalMs({
    status: 'driver_en_route',
    distanceToTargetMeters: 350,
  });
  assert.equal(near.intervalMs, DEFAULT_NEAR_INTERVAL_SEC * 1000);
  assert.equal(near.tier, 'near');

  // In progress (default 15s -> 10-20s window)
  const trip = selectAdaptiveTrackingIntervalMs({
    status: 'in_progress',
    distanceToTargetMeters: 1500,
  });
  assert.equal(trip.intervalMs, DEFAULT_IN_PROGRESS_INTERVAL_SEC * 1000);
  assert.equal(trip.tier, 'in_progress');

  // Unstable 2g network or low battery scales interval upward to save data/battery
  const slowNet = selectAdaptiveTrackingIntervalMs({
    status: 'in_progress',
    networkEffectiveType: '2g',
  });
  assert.equal(slowNet.tier, 'network_saving');
  assert.ok((slowNet.intervalMs ?? 0) > DEFAULT_IN_PROGRESS_INTERVAL_SEC * 1000);

  const lowBat = selectAdaptiveTrackingIntervalMs({
    status: 'driver_en_route',
    distanceToTargetMeters: 1800,
    lowBattery: true,
  });
  assert.equal(lowBat.tier, 'network_saving');
  assert.ok((lowBat.intervalMs ?? 0) > DEFAULT_DISTANT_INTERVAL_SEC * 1000);

  // Offline waits safely for reconnect
  const offline = selectAdaptiveTrackingIntervalMs({
    status: 'driver_en_route',
    isOnline: false,
  });
  assert.equal(offline.tier, 'paused_offline');

  // Terminal statuses stop tracking completely
  assert.equal(selectAdaptiveTrackingIntervalMs({ status: 'completed' }).intervalMs, null);
  assert.equal(selectAdaptiveTrackingIntervalMs({ status: 'cancelled' }).intervalMs, null);
  assert.equal(selectAdaptiveTrackingIntervalMs({ status: 'expired' }).intervalMs, null);

  // Long trip (>= 15 km) switches to 50s highway eco mode while far from destination
  const highwayEco = selectAdaptiveTrackingIntervalMs({
    status: 'in_progress',
    rideDistanceKm: 185,
    distanceToTargetMeters: 45_000,
  });
  assert.equal(highwayEco.tier, 'highway_eco');
  assert.equal(highwayEco.intervalMs, 50_000);

  // Near destination (<= 1.5 km) on long trip reactivates 10s frequent updates
  const nearDest = selectAdaptiveTrackingIntervalMs({
    status: 'in_progress',
    rideDistanceKm: 185,
    distanceToTargetMeters: 1200,
  });
  assert.equal(nearDest.tier, 'near_destination');
  assert.equal(nearDest.intervalMs, 10_000);
});

test('5.12.2 evaluateLocationSampleGate filters stationary and micro-displacement GPS readings', () => {
  const baseTime = Date.UTC(2026, 10, 22, 12, 0, 0);
  const lastSentSample = { lat: -3.7267, lng: -44.2225, timestampMs: baseTime };

  // Identical coordinates after full interval -> filtered
  const staticDecision = evaluateLocationSampleGate({
    sample: {
      lat: -3.7267,
      lng: -44.2225,
      accuracyMeters: 14,
      timestampMs: baseTime + 20_000,
      gpsSource: 'gps',
    },
    lastSentSample,
    requiredIntervalMs: 18_000,
  });
  assert.equal(staticDecision.acceptForTrackingWrite, false);
  assert.equal(staticDecision.reason, 'stationary_or_small_move');

  // ~11m tiny jitter (< 25m default) -> filtered
  const tinyMove = evaluateLocationSampleGate({
    sample: {
      lat: -3.7266,
      lng: -44.2225,
      accuracyMeters: 14,
      timestampMs: baseTime + 20_000,
      gpsSource: 'gps',
    },
    lastSentSample,
    requiredIntervalMs: 18_000,
  });
  assert.equal(tinyMove.acceptForTrackingWrite, false);
  assert.equal(tinyMove.reason, 'stationary_or_small_move');

  // Significant displacement (~110m) before interval elapsed -> throttled
  const tooEarly = evaluateLocationSampleGate({
    sample: {
      lat: -3.7257,
      lng: -44.2225,
      accuracyMeters: 14,
      timestampMs: baseTime + 5_000,
      gpsSource: 'gps',
    },
    lastSentSample,
    requiredIntervalMs: 18_000,
  });
  assert.equal(tooEarly.acceptForTrackingWrite, false);
  assert.equal(tooEarly.reason, 'interval_not_elapsed');

  // Significant displacement (~110m) after interval elapsed -> accepted
  const validMove = evaluateLocationSampleGate({
    sample: {
      lat: -3.7257,
      lng: -44.2225,
      accuracyMeters: 14,
      timestampMs: baseTime + 19_000,
      gpsSource: 'gps',
    },
    lastSentSample,
    requiredIntervalMs: 18_000,
  });
  assert.equal(validMove.acceptForTrackingWrite, true);
  assert.equal(validMove.reason, 'ok');
});

test('5.12.3 low-accuracy GPS (> 100m) and fallback coords are rejected to avoid false arrivals', () => {
  const baseTime = Date.UTC(2026, 10, 22, 12, 0, 0);

  const lowAccuracyGate = evaluateLocationSampleGate({
    sample: {
      lat: -3.7267,
      lng: -44.2225,
      accuracyMeters: 145,
      timestampMs: baseTime + 20_000,
      gpsSource: 'gps',
    },
    lastSentSample: { lat: -3.729, lng: -44.2225, timestampMs: baseTime },
    requiredIntervalMs: 18_000,
  });
  assert.equal(lowAccuracyGate.acceptForTrackingWrite, false);
  assert.equal(lowAccuracyGate.acceptForGeofenceTransition, false);
  assert.equal(lowAccuracyGate.reason, 'low_accuracy');

  const lifecycleBlocked = evaluateAutomatedRideLifecycle({
    ride: { id: 'r1', status: 'driver_nearby', origin: PIRAPEMAS_ORIGIN },
    driverLocation: PIRAPEMAS_ORIGIN,
    gpsAccuracyMeters: 140,
    gpsSource: 'gps',
    previousConsecutiveArrivalReadings: 1,
  });
  assert.equal(lifecycleBlocked.nextStatus, null);
  assert.equal(lifecycleBlocked.triggerArrivedPush, false);
  assert.equal(lifecycleBlocked.blockedReason, 'low_gps_accuracy');
  assert.equal(lifecycleBlocked.nextConsecutiveArrivalReadings, 0);

  const defaultSourceGate = evaluateLocationSampleGate({
    sample: {
      lat: -3.7267,
      lng: -44.2225,
      accuracyMeters: 10,
      timestampMs: baseTime + 20_000,
      gpsSource: 'default',
    },
    lastSentSample: null,
    requiredIntervalMs: 18_000,
  });
  assert.equal(defaultSourceGate.acceptForTrackingWrite, false);
  assert.equal(defaultSourceGate.reason, 'default_fallback_source');
});

test('5.12.4 implausible GPS teleportation jump (> 45 m/s over > 150m) is rejected', () => {
  const baseTime = Date.UTC(2026, 10, 22, 12, 0, 0);
  // Jump ~1.1 km in 5 seconds (~220 m/s) -> clearly a GPS spike
  const spikeDecision = evaluateLocationSampleGate({
    sample: {
      lat: -3.7167,
      lng: -44.2225,
      accuracyMeters: 18,
      timestampMs: baseTime + 5_000,
      gpsSource: 'gps',
    },
    lastSentSample: { lat: -3.7267, lng: -44.2225, timestampMs: baseTime },
    requiredIntervalMs: 5_000,
  });
  assert.equal(spikeDecision.acceptForTrackingWrite, false);
  assert.equal(spikeDecision.reason, 'implausible_jump');
  assert.ok((spikeDecision.computedSpeedMps ?? 0) > 45);
});

test('5.12.5 arrival confirmation requires consecutive valid GPS readings within 100m', () => {
  const insideArrivalPoint = { lat: -3.7271, lng: -44.2225 }; // ~44m from origin

  // Reading #1 within 100m does NOT immediately confirm driver_arrived (needs 2 consecutive)
  const firstReading = evaluateAutomatedRideLifecycle({
    ride: { id: 'r1', status: 'driver_en_route', origin: PIRAPEMAS_ORIGIN },
    driverLocation: insideArrivalPoint,
    gpsAccuracyMeters: 15,
    gpsSource: 'gps',
    previousConsecutiveArrivalReadings: 0,
  });
  assert.equal(firstReading.nextConsecutiveArrivalReadings, 1);
  assert.equal(firstReading.nextStatus, 'driver_nearby');
  assert.equal(firstReading.triggerArrivedPush, false);

  // Reading #2 within 100m confirms driver_arrived and fires arrival push
  const secondReading = evaluateAutomatedRideLifecycle({
    ride: {
      id: 'r1',
      status: 'driver_nearby',
      origin: PIRAPEMAS_ORIGIN,
      proximityNotifiedAt: '2026-11-22T12:01:00.000Z',
    },
    driverLocation: insideArrivalPoint,
    gpsAccuracyMeters: 12,
    gpsSource: 'gps',
    previousConsecutiveArrivalReadings: firstReading.nextConsecutiveArrivalReadings,
  });
  assert.equal(secondReading.nextConsecutiveArrivalReadings, 2);
  assert.equal(secondReading.nextStatus, 'driver_arrived');
  assert.equal(secondReading.triggerArrivedPush, true);
});

test('5.12.6 OneSignal milestone push deduplication prevents repeated notifications', () => {
  const nearbyPoint = { lat: -3.724, lng: -44.2225 }; // ~300m
  const originPoint = { lat: -3.7267, lng: -44.2225 };

  // First entry into 500m triggers nearby push once
  const firstNear = evaluateAutomatedRideLifecycle({
    ride: { id: 'r1', status: 'driver_en_route', origin: PIRAPEMAS_ORIGIN },
    driverLocation: nearbyPoint,
    gpsAccuracyMeters: 15,
    gpsSource: 'gps',
  });
  assert.equal(firstNear.triggerNearbyPush, true);

  // Subsequent readings with proximityNotifiedAt already stamped never re-trigger
  const repeatNear = evaluateAutomatedRideLifecycle({
    ride: {
      id: 'r1',
      status: 'driver_nearby',
      origin: PIRAPEMAS_ORIGIN,
      proximityNotifiedAt: '2026-11-22T12:02:00.000Z',
    },
    driverLocation: nearbyPoint,
    gpsAccuracyMeters: 15,
    gpsSource: 'gps',
  });
  assert.equal(repeatNear.triggerNearbyPush, false);

  // Arrival push is also suppressed if arrivedNotifiedAt is already recorded
  const repeatArrived = evaluateAutomatedRideLifecycle({
    ride: {
      id: 'r1',
      status: 'driver_nearby',
      origin: PIRAPEMAS_ORIGIN,
      proximityNotifiedAt: '2026-11-22T12:02:00.000Z',
      arrivedNotifiedAt: '2026-11-22T12:03:00.000Z',
    },
    driverLocation: originPoint,
    gpsAccuracyMeters: 10,
    gpsSource: 'gps',
    previousConsecutiveArrivalReadings: 1,
  });
  assert.equal(repeatArrived.nextStatus, 'driver_arrived');
  assert.equal(repeatArrived.triggerArrivedPush, false);
});

test('5.12.7 invalid backward ride status transitions are blocked by lifecycle evaluator and state machine', () => {
  // Driver drifting back out from driver_nearby (> 500m) does NOT regress to driver_en_route
  const regressedPoint = { lat: -3.715, lng: -44.2225 };
  const driftOut = evaluateAutomatedRideLifecycle({
    ride: {
      id: 'r1',
      status: 'driver_nearby',
      origin: PIRAPEMAS_ORIGIN,
      proximityNotifiedAt: '2026-11-22T12:02:00.000Z',
    },
    driverLocation: regressedPoint,
    gpsAccuracyMeters: 15,
    gpsSource: 'gps',
  });
  assert.equal(driftOut.nextStatus, null);

  // Once driver_arrived, evaluation never emits transitions backward or forward
  const alreadyArrived = evaluateAutomatedRideLifecycle({
    ride: { id: 'r1', status: 'driver_arrived', origin: PIRAPEMAS_ORIGIN },
    driverLocation: regressedPoint,
    gpsAccuracyMeters: 15,
    gpsSource: 'gps',
  });
  assert.equal(alreadyArrived.nextStatus, null);

  // State machine explicitly forbids backward steps
  assert.equal(canTransitionRideStatus('driver_nearby', 'driver_en_route'), false);
  assert.equal(canTransitionRideStatus('driver_arrived', 'driver_nearby'), false);
  assert.equal(canTransitionRideStatus('in_progress', 'driver_arrived'), false);
});

test('5.12.8 tracking suspends cleanly on completion or cancellation', () => {
  const now = Date.UTC(2026, 10, 22, 12, 10, 0);
  const completedInterval = selectAdaptiveTrackingIntervalMs({ status: 'completed' });
  const cancelledInterval = selectAdaptiveTrackingIntervalMs({ status: 'cancelled' });

  assert.equal(completedInterval.intervalMs, null);
  assert.equal(completedInterval.tier, 'off');
  assert.equal(cancelledInterval.intervalMs, null);

  const blockedGate = evaluateLocationSampleGate({
    sample: {
      lat: -3.7267,
      lng: -44.2225,
      accuracyMeters: 10,
      timestampMs: now,
      gpsSource: 'gps',
    },
    lastSentSample: null,
    requiredIntervalMs: completedInterval.intervalMs,
  });
  assert.equal(blockedGate.acceptForTrackingWrite, false);
});

test('5.12.9 stale GPS timestamp detection alerts passengers cleanly without technical counters when location is old or absent', () => {
  const nowMs = Date.UTC(2026, 10, 22, 12, 5, 0);

  const missing = isTrackingLocationStale(undefined, nowMs);
  assert.equal(missing.stale, true);
  assert.equal(missing.ageSeconds, null);
  assert.equal(missing.message, PASSENGER_LOCATION_UNAVAILABLE_MESSAGE);

  const freshIso = new Date(nowMs - 20_000).toISOString();
  const fresh = isTrackingLocationStale(freshIso, nowMs, 45);
  assert.equal(fresh.stale, false);
  assert.equal(fresh.ageSeconds, 20);
  assert.equal(fresh.message, null);

  const staleIso = new Date(nowMs - 75_000).toISOString();
  const stale = isTrackingLocationStale(staleIso, nowMs, 45);
  assert.equal(stale.stale, true);
  assert.equal(stale.ageSeconds, 75);
  assert.equal(stale.message, PASSENGER_LOCATION_UNAVAILABLE_MESSAGE);
  assert.ok(!stale.message?.includes('75s'));
  assert.ok(!stale.message?.includes('GPS'));
});

test('5.12.10 OSRM route caching throttles small moves and avoids invented fallback ETAs when route is unavailable', () => {
  const t0 = Date.UTC(2026, 10, 22, 12, 0, 0);
  const origin = { lat: -3.7267, lng: -44.2225 };
  const dest = { lat: -3.7367, lng: -44.2225 };

  // First route fetch always allowed
  assert.equal(
    shouldRefreshRoadRouteEstimate({
      origin,
      destination: dest,
      lastOrigin: null,
      lastDestination: null,
      lastFetchedAtMs: null,
      nowMs: t0,
    }),
    true
  );

  // Small move (~50m) even after 30s does NOT trigger redundant OSRM call
  assert.equal(
    shouldRefreshRoadRouteEstimate({
      origin: { lat: -3.72625, lng: -44.2225 },
      destination: dest,
      lastOrigin: origin,
      lastDestination: dest,
      lastFetchedAtMs: t0,
      nowMs: t0 + 30_000,
    }),
    false
  );

  // Significant move (>= 120m) BEFORE 25s elapses is throttled
  assert.equal(
    shouldRefreshRoadRouteEstimate({
      origin: { lat: -3.725, lng: -44.2225 },
      destination: dest,
      lastOrigin: origin,
      lastDestination: dest,
      lastFetchedAtMs: t0,
      nowMs: t0 + 10_000,
    }),
    false
  );

  // Significant move (>= 120m) AFTER >= 25s triggers route refresh
  assert.equal(
    shouldRefreshRoadRouteEstimate({
      origin: { lat: -3.725, lng: -44.2225 },
      destination: dest,
      lastOrigin: origin,
      lastDestination: dest,
      lastFetchedAtMs: t0,
      nowMs: t0 + 26_000,
    }),
    true
  );

  // Honest ETA formatting when OSRM is unavailable (never invents minutes or exposes straight-line GPS debug distances)
  const noEtaMsg = formatPassengerTrackingStatusMessage({
    status: 'driver_en_route',
    etaMinutes: 99,
    etaAvailable: false,
    distanceMeters: 1600,
  });
  assert.equal(noEtaMsg.headline, 'Seu motorista está a caminho do local de embarque.');
  assert.ok(!noEtaMsg.detail.includes('99 min'));
  assert.ok(!noEtaMsg.detail.includes('linha reta'));
  assert.equal(noEtaMsg.detail, 'Acompanhe o trajeto pelo mapa.');
});

test('5.12.11 status messages, Admin BR timestamp helper, 24h TTL, and architecture decision metadata stay consistent', () => {
  assert.equal(RIDE_HISTORY_RETENTION_MS, 24 * 60 * 60 * 1000);
  assert.equal(formatLastGpsUpdateBR(undefined), 'Aguardando GPS');
  assert.match(formatLastGpsUpdateBR('2026-11-22T15:04:09.000Z'), /\d{2}:\d{2}:\d{2}/);

  assert.equal(TRACKING_ARCHITECTURE_DECISION.rtdbAnalyzed, true);
  assert.ok(TRACKING_ARCHITECTURE_DECISION.chosenArchitecture.includes('rideTracking/{rideId}'));

  assert.equal(
    formatPassengerTrackingStatusMessage({ status: 'driver_nearby', distanceMeters: 280 }).headline,
    'Seu motorista está chegando. Fique atento ao local de embarque.'
  );
  assert.equal(
    formatPassengerTrackingStatusMessage({ status: 'driver_arrived' }).headline,
    'Seu motorista chegou ao local de embarque.'
  );
  assert.equal(
    formatPassengerTrackingStatusMessage({ status: 'in_progress', etaAvailable: true, etaMinutes: 7 }).detail,
    'Chegada prevista ao destino em ~7 min.'
  );
});

test('5.12.12 computeTrackingConsumptionReport aggregates per-ride telemetry accurately without scanning history', () => {
  const empty = computeTrackingConsumptionReport([], []);
  assert.equal(empty.trackedRidesCount, 0);
  assert.equal(empty.avgUpdatesPerRide, null);
  assert.equal(empty.estimatedCostPer1kRidesUsd, null);

  const rides = [
    {
      id: 'ride-finished',
      status: 'completed' as const,
      trackingMetrics: {
        updatesCount: 18,
        skippedCount: 24,
        gpsFailuresCount: 1,
        notificationsSentCount: 4,
        avgIntervalSeconds: 14,
        estimatedWrites: 22,
        estimatedReads: 20,
      },
    },
  ];

  const activeTracking: RideLiveTracking[] = [
    {
      rideId: 'ride-live',
      passengerId: 'p1',
      driverId: 'd1',
      status: 'driver_nearby',
      lat: -3.726,
      lng: -44.2225,
      accuracyMeters: 15,
      updatedAt: '2026-11-22T12:04:00.000Z',
      trackingActive: true,
      updatesCount: 12,
      skippedStaticCount: 10,
      skippedLowAccuracyCount: 2,
      gpsFailuresCount: 0,
      notificationsSentCount: 2,
      intervalSumMs: 120_000,
      intervalCount: 10,
      consecutiveArrivalReadings: 0,
      expiresAt: '2026-11-23T12:04:00.000Z',
    },
  ];

  const report = computeTrackingConsumptionReport(rides, activeTracking);
  assert.equal(report.trackedRidesCount, 2);
  assert.equal(report.totalUpdates, 30);
  assert.equal(report.totalSkippedWrites, 36);
  assert.equal(report.totalGpsFailures, 1);
  assert.equal(report.totalNotificationsSent, 6);
  assert.equal(report.avgUpdatesPerRide, 15);
  assert.equal(report.avgIntervalSeconds, 13);
  assert.equal(report.estimatedTotalWrites, 22 + (12 + 2 + 1)); // 37
  assert.equal(report.estimatedTotalReads, 20 + (12 + 2)); // 34
  assert.ok((report.estimatedCostPer1kRidesUsd ?? 0) > 0);
});

test('evaluateDestinationProximityAlert fires once within 1.5km when GPS is valid in_progress', () => {
  const slzDest = { address: 'Terminal, São Luís - MA', lat: -2.5307, lng: -44.3068 };

  // Far from destination (> 1.5 km) -> false
  const far = evaluateDestinationProximityAlert({
    ride: { id: 'r1', status: 'in_progress', destination: slzDest },
    driverLocation: { lat: -2.58, lng: -44.3068 },
    gpsAccuracyMeters: 15,
    gpsSource: 'gps',
    alreadyNotified: false,
  });
  assert.equal(far.triggerDestinationAlert, false);

  // Within ~1.1 km -> true
  const near = evaluateDestinationProximityAlert({
    ride: { id: 'r1', status: 'in_progress', destination: slzDest },
    driverLocation: { lat: -2.5405, lng: -44.3068 },
    gpsAccuracyMeters: 15,
    gpsSource: 'gps',
    alreadyNotified: false,
  });
  assert.equal(near.triggerDestinationAlert, true);

  // Already notified -> false (idempotent)
  const repeat = evaluateDestinationProximityAlert({
    ride: { id: 'r1', status: 'in_progress', destination: slzDest },
    driverLocation: { lat: -2.5405, lng: -44.3068 },
    gpsAccuracyMeters: 15,
    gpsSource: 'gps',
    alreadyNotified: true,
  });
  assert.equal(repeat.triggerDestinationAlert, false);
});

test('7-scenario centralized tracking copy covers passenger and driver cleanly with zero technical GPS jargon', () => {
  const forbiddenTerms = [
    'Alta precisão',
    'Econômico',
    'Leituras',
    'Filtradas',
    'Última atualização GPS',
    'recebida há',
    'precisão',
    'GPS',
    'Median.co',
    'banco',
    'linha reta',
  ];
  const assertNoJargon = (text: string) => {
    for (const term of forbiddenTerms) {
      assert.ok(!text.includes(term), `Unexpected technical term "${term}" in: ${text}`);
    }
  };

  // 1. Motorista a caminho
  const pEnRoute = formatPassengerTrackingStatusMessage({
    status: 'driver_en_route',
    etaAvailable: true,
    etaMinutes: 5,
  });
  const dEnRoute = formatDriverTrackingStatusMessage({
    status: 'driver_en_route',
    hasLiveLocation: true,
    isOnline: true,
  });
  assert.equal(pEnRoute.headline, 'Seu motorista está a caminho do local de embarque.');
  assert.equal(dEnRoute.headline, 'Navegue até o endereço de embarque do passageiro.');
  assertNoJargon(`${pEnRoute.headline} ${pEnRoute.detail} ${dEnRoute.headline} ${dEnRoute.detail}`);

  // 2. Motorista próximo do embarque
  const pNearby = formatPassengerTrackingStatusMessage({ status: 'driver_nearby' });
  const dNearby = formatDriverTrackingStatusMessage({
    status: 'driver_nearby',
    hasLiveLocation: true,
    isOnline: true,
  });
  assert.equal(pNearby.headline, 'Seu motorista está chegando. Fique atento ao local de embarque.');
  assert.equal(dNearby.headline, 'Você está próximo do passageiro.');
  assertNoJargon(`${pNearby.headline} ${pNearby.detail} ${dNearby.headline} ${dNearby.detail}`);

  // 3. Motorista chegou
  const pArrived = formatPassengerTrackingStatusMessage({ status: 'driver_arrived' });
  const dArrived = formatDriverTrackingStatusMessage({
    status: 'driver_arrived',
    hasLiveLocation: true,
    isOnline: true,
  });
  assert.equal(pArrived.headline, 'Seu motorista chegou ao local de embarque.');
  assert.equal(dArrived.headline, 'Você chegou ao local de embarque.');
  assertNoJargon(`${pArrived.headline} ${pArrived.detail} ${dArrived.headline} ${dArrived.detail}`);

  // 4. Passageiro embarcou
  const startedAtMs = Date.UTC(2026, 10, 22, 12, 0, 0);
  const dBoarded = formatDriverTrackingStatusMessage({
    status: 'in_progress',
    hasLiveLocation: true,
    isOnline: true,
    startedAtIso: new Date(startedAtMs).toISOString(),
    nowMs: startedAtMs + 15_000,
  });
  assert.equal(dBoarded.headline, 'Embarque confirmado. Siga para o destino.');
  assert.equal(dBoarded.detail, 'Viagem em andamento.');
  assertNoJargon(`${dBoarded.headline} ${dBoarded.detail}`);

  // 5. Viagem em andamento
  const pInProgress = formatPassengerTrackingStatusMessage({
    status: 'in_progress',
    etaAvailable: false,
  });
  const dOngoing = formatDriverTrackingStatusMessage({
    status: 'in_progress',
    hasLiveLocation: true,
    isOnline: true,
    startedAtIso: new Date(startedAtMs).toISOString(),
    nowMs: startedAtMs + BOARDING_CONFIRMATION_WINDOW_MS + 10_000,
  });
  assert.equal(pInProgress.headline, 'Boa viagem! Você está a caminho do seu destino.');
  assert.equal(dOngoing.headline, 'Viagem em andamento.');
  assertNoJargon(`${pInProgress.headline} ${pInProgress.detail} ${dOngoing.headline} ${dOngoing.detail}`);

  // 6. GPS temporariamente indisponível
  const pUnavailable = formatPassengerTrackingStatusMessage({
    status: 'driver_en_route',
    isLocationUnavailable: true,
  });
  const dWaiting = formatDriverTrackingStatusMessage({
    status: 'driver_en_route',
    hasLiveLocation: false,
    isOnline: true,
  });
  const dStandbyOff = formatDriverStandbyLocationStatus({
    hasLiveLocation: false,
    backgroundMessage: '',
  });
  assert.equal(pUnavailable.detail, PASSENGER_LOCATION_UNAVAILABLE_MESSAGE);
  assert.equal(dWaiting.detail, DRIVER_WAITING_LOCATION_MESSAGE);
  assert.equal(dStandbyOff.headline, DRIVER_WAITING_LOCATION_MESSAGE);
  assertNoJargon(
    `${pUnavailable.headline} ${pUnavailable.detail} ${dWaiting.detail} ${dStandbyOff.headline} ${dStandbyOff.detail}`
  );

  // 7. GPS funcionando normalmente em segundo plano (inclusive WebView nativo simulado)
  const originalWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    median: { backgroundLocation: { start: () => {}, stop: () => {} } },
  };
  try {
    const bgNotice = getMedianBackgroundGpsStatusNotice({ backgroundTrackingActive: true });
    const dStandbyActive = formatDriverStandbyLocationStatus({
      hasLiveLocation: true,
      backgroundHeadline: bgNotice.headline,
      backgroundMessage: bgNotice.message,
    });
    assert.equal(bgNotice.isMedianWebView, true);
    assert.equal(bgNotice.backgroundPluginAvailable, true);
    assert.equal(dStandbyActive.headline, 'Localização em segundo plano ativa');
    assertNoJargon(`${dStandbyActive.headline} ${dStandbyActive.detail}`);
  } finally {
    (globalThis as Record<string, unknown>).window = originalWindow;
  }
});
