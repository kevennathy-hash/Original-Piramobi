import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateDistanceToPolylineMeters,
  classifyStepUnpavedRisk,
  evaluateOffRouteRecalculation,
  isDegenerateStraightLineGeometry,
  selectBestOsrmRouteCandidate,
  type OsrmRouteCandidate,
} from './routeNavigation.ts';

test('classifyStepUnpavedRisk distinguishes paved avenues/highways from dirt/unpaved roads', () => {
  assert.equal(classifyStepUnpavedRisk({ name: 'MA-020', distance: 1200, duration: 75 }), 'paved');
  assert.equal(classifyStepUnpavedRisk({ name: 'Avenida Brasil', distance: 800, duration: 60 }), 'paved');
  assert.equal(classifyStepUnpavedRisk({ name: 'Estrada de Terra do Povoado', distance: 1200, duration: 180 }), 'unpaved');
  assert.equal(classifyStepUnpavedRisk({ name: 'Estrada Vicinal Piçarra', distance: 900, duration: 150 }), 'unpaved');
  assert.equal(classifyStepUnpavedRisk({ name: '', distance: 1000, duration: 240 }), 'unpaved'); // 4.1 m/s unnamed slow rural segment
  assert.equal(classifyStepUnpavedRisk({ name: '', distance: 100, duration: 12 }), 'unknown'); // short unnamed connector does not penalize route
  assert.equal(classifyStepUnpavedRisk({ name: '', distance: 500, duration: 40 }), 'paved'); // 12.5 m/s highway segment
});

test('selectBestOsrmRouteCandidate avoids dirt road alternative when paved route exists', () => {
  const dirtShortcut: OsrmRouteCandidate = {
    distance: 4200,
    duration: 420,
    geometry: {
      type: 'LineString',
      coordinates: [
        [-44.23, -3.72],
        [-44.24, -3.73],
      ],
    },
    legs: [
      {
        steps: [
          { name: 'Rua da Matriz', distance: 500, duration: 50 },
          { name: 'Estrada de Terra do Buriti', distance: 3200, duration: 320 },
          { name: 'MA-020', distance: 500, duration: 50 },
        ],
      },
    ],
  };

  const pavedRoute: OsrmRouteCandidate = {
    distance: 5100,
    duration: 390,
    geometry: {
      type: 'LineString',
      coordinates: [
        [-44.23, -3.72],
        [-44.25, -3.74],
      ],
    },
    legs: [
      {
        steps: [
          { name: 'Rua da Matriz', distance: 700, duration: 60 },
          { name: 'Avenida Magalhães de Almeida', distance: 1800, duration: 140 },
          { name: 'MA-020', distance: 2600, duration: 190 },
        ],
      },
    ],
  };

  const selected = selectBestOsrmRouteCandidate([dirtShortcut, pavedRoute]);
  assert.ok(selected);
  assert.equal(selected.candidate, pavedRoute);
  assert.equal(selected.includesUnpavedSegment, false);
  assert.equal(selected.startedOnUnpaved, false);
  assert.equal(selected.avoidedUnpavedAlternative, true);
});

test('selectBestOsrmRouteCandidate continues seamlessly along dirt road when driver starts on dirt road', () => {
  const dirtThenExtraDirt: OsrmRouteCandidate = {
    distance: 6200,
    duration: 600,
    geometry: {
      type: 'LineString',
      coordinates: [
        [-44.22, -3.71],
        [-44.26, -3.75],
      ],
    },
    legs: [
      {
        steps: [
          { name: 'Estrada Vicinal São Pedro', distance: 1000, duration: 140 },
          { name: 'MA-020', distance: 3000, duration: 190 },
          { name: 'Ramal Fazenda Nova', distance: 2200, duration: 270 },
        ],
      },
    ],
  };

  const dirtExitToPaved: OsrmRouteCandidate = {
    distance: 6500,
    duration: 460,
    geometry: {
      type: 'LineString',
      coordinates: [
        [-44.22, -3.71],
        [-44.27, -3.76],
      ],
    },
    legs: [
      {
        steps: [
          { name: 'Estrada Vicinal São Pedro', distance: 1000, duration: 140 },
          { name: 'MA-020', distance: 4500, duration: 250 },
          { name: 'Avenida Central', distance: 1000, duration: 70 },
        ],
      },
    ],
  };

  const selected = selectBestOsrmRouteCandidate([dirtThenExtraDirt, dirtExitToPaved]);
  assert.ok(selected);
  assert.equal(selected.startedOnUnpaved, true);
  assert.equal(selected.candidate, dirtExitToPaved);
  assert.equal(selected.includesUnpavedSegment, true);
});

test('calculateDistanceToPolylineMeters computes accurate perpendicular distance in meters', () => {
  const straightRoad: [number, number][] = [
    [-3.726, -44.236],
    [-3.726, -44.226],
  ];
  // On the line
  assert.ok(calculateDistanceToPolylineMeters({ lat: -3.726, lng: -44.231 }, straightRoad) <= 2);
  // ~0.001 deg north ~ 111 meters off-route
  const distNorth = calculateDistanceToPolylineMeters({ lat: -3.725, lng: -44.231 }, straightRoad);
  assert.ok(distNorth >= 100 && distNorth <= 125);
});

test('evaluateOffRouteRecalculation triggers when driver misses entrance >= 55m and respects cooldown/GPS quality', () => {
  const road: [number, number][] = [
    [-3.726, -44.236],
    [-3.726, -44.226],
  ];

  const onRoute = evaluateOffRouteRecalculation({
    driverPoint: { lat: -3.7261, lng: -44.231 },
    routeCoordinates: road,
    nowMs: 20_000,
    gpsAccuracyMeters: 10,
  });
  assert.equal(onRoute.offRoute, false);
  assert.equal(onRoute.reason, 'on_route');

  const missedTurn = evaluateOffRouteRecalculation({
    driverPoint: { lat: -3.725, lng: -44.231 },
    routeCoordinates: road,
    lastRecalcAtMs: 5_000,
    nowMs: 20_000,
    gpsAccuracyMeters: 12,
  });
  assert.equal(missedTurn.offRoute, true);
  assert.equal(missedTurn.reason, 'off_route_threshold');

  const inCooldown = evaluateOffRouteRecalculation({
    driverPoint: { lat: -3.725, lng: -44.231 },
    routeCoordinates: road,
    lastRecalcAtMs: 16_000,
    nowMs: 20_000,
    gpsAccuracyMeters: 12,
  });
  assert.equal(inCooldown.offRoute, false);
  assert.equal(inCooldown.reason, 'cooldown');

  const noisyGps = evaluateOffRouteRecalculation({
    driverPoint: { lat: -3.725, lng: -44.231 },
    routeCoordinates: road,
    nowMs: 20_000,
    gpsAccuracyMeters: 180,
  });
  assert.equal(noisyGps.offRoute, false);
  assert.equal(noisyGps.reason, 'low_gps_accuracy');
});

test('isDegenerateStraightLineGeometry rejects long 2-point chords and accepts curved street routes', () => {
  // 2-point straight chord spanning ~1.5 km across town must be rejected
  assert.equal(
    isDegenerateStraightLineGeometry([
      [-3.7267, -44.2225],
      [-3.7385, -44.212],
    ]),
    true
  );

  // Repeated duplicate points collapsing to only 2 distinct coords over >200m must be rejected
  assert.equal(
    isDegenerateStraightLineGeometry([
      [-3.7267, -44.2225],
      [-3.7267, -44.2225],
      [-3.7385, -44.212],
    ]),
    true
  );

  // Real street route with intermediate street turns must be accepted
  assert.equal(
    isDegenerateStraightLineGeometry([
      [-3.7267, -44.2225],
      [-3.7295, -44.221],
      [-3.733, -44.2175],
      [-3.7385, -44.212],
    ]),
    false
  );

  // Very short segment (< 200m, e.g. final block) with 2 points is allowed
  assert.equal(
    isDegenerateStraightLineGeometry([
      [-3.7267, -44.2225],
      [-3.7272, -44.2222],
    ]),
    false
  );
});
