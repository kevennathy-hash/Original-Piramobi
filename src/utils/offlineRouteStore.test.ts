import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveOfflineResilientRoute,
  sliceRemainingRouteFromDriver,
  type StoredOfflineRideRoute,
} from './offlineRouteStore';

test('sliceRemainingRouteFromDriver anchors polyline at driver current GPS progress', () => {
  const poly: [number, number][] = [
    [-3.7267, -44.2225], // Pirapemas
    [-3.68, -44.30],
    [-3.6336, -44.3769], // Cantanhede
  ];
  const driverMid = { lat: -3.681, lng: -44.301 };
  const sliced = sliceRemainingRouteFromDriver(poly, driverMid);

  assert.deepEqual(sliced[0], [driverMid.lat, driverMid.lng]);
  assert.deepEqual(sliced[1], poly[1]);
  assert.deepEqual(sliced[2], poly[2]);
});

test('resolveOfflineResilientRoute preserves saved road geometry when live OSRM returns offline estimate', () => {
  const saved: StoredOfflineRideRoute = {
    rideId: 'ride_slz',
    phase: 'destination',
    coordinates: [
      [-3.7267, -44.2225],
      [-3.40, -44.35],
      [-2.5307, -44.3068],
    ],
    distanceKm: 185,
    durationMinutes: 195,
    savedAtMs: 1000,
  };

  const offlineEstimate = {
    distanceKm: 92,
    durationMinutes: null,
    coordinates: [] as [number, number][],
    source: 'estimate' as const,
  };

  const resolved = resolveOfflineResilientRoute({
    liveRoute: offlineEstimate,
    fallbackStoredRoute: saved,
    origin: { lat: -3.401, lng: -44.351 },
    destination: { lat: -2.5307, lng: -44.3068 },
  });

  assert.equal(resolved.usingOfflineSavedRoute, true);
  assert.ok(resolved.route);
  assert.equal(resolved.route.source, 'road');
  assert.ok(resolved.route.coordinates.length >= 2);
  assert.deepEqual(resolved.route.coordinates[0], [-3.401, -44.351]);
});
