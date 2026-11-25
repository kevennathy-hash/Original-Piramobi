import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBearingDegrees,
  computeDeterministicStreetBearing,
  formatCompactMapLabel,
  OPENFREEMAP_STYLES,
  resolveMapCameraPitch,
  resolveVehicleHeading,
  selectMapTileConfig,
  selectOpenFreeMapStyleOrSpec,
  shouldShowUserGpsDot,
  toLngLatCoordinates,
} from './mapVisuals';

test('selectOpenFreeMapStyleOrSpec returns free API-key-free OpenFreeMap vector styles and Esri satellite spec', () => {
  assert.equal(
    selectOpenFreeMapStyleOrSpec({ style: 'uber', theme: 'light' }),
    OPENFREEMAP_STYLES.light
  );
  assert.equal(
    selectOpenFreeMapStyleOrSpec({ style: 'uber', theme: 'dark' }),
    OPENFREEMAP_STYLES.dark
  );

  const satSpec = selectOpenFreeMapStyleOrSpec({
    style: 'satellite',
    theme: 'dark',
  }) as { sources: Record<string, { tiles: string[] }> };
  assert.ok(satSpec.sources.esriImagery.tiles[0].includes('arcgisonline.com'));
  assert.ok(satSpec.sources.esriPlaces.tiles[0].includes('World_Boundaries_and_Places'));
});

test('selectMapTileConfig picks watermark-free Esri fallback tiles with zero API keys', () => {
  const lightFallback = selectMapTileConfig({ style: 'uber', theme: 'light' });
  assert.ok(lightFallback.baseUrl.includes('World_Street_Map'));
  assert.ok(!lightFallback.baseUrl.includes('cartocdn'));

  const darkFallback = selectMapTileConfig({ style: 'uber', theme: 'dark' });
  assert.ok(darkFallback.baseUrl.includes('World_Dark_Gray_Base'));
  assert.ok(darkFallback.labelsOverlayUrl?.includes('World_Dark_Gray_Reference'));

  const sat = selectMapTileConfig({ style: 'satellite', theme: 'dark' });
  assert.ok(sat.baseUrl.includes('World_Imagery'));
  assert.ok(sat.roadsOverlayUrl?.includes('World_Transportation'));
});

test('toLngLatCoordinates flips [lat, lng] to GeoJSON [lng, lat] order', () => {
  assert.deepEqual(
    toLngLatCoordinates([
      [-3.7267, -44.2289],
      [-3.6336, -44.3769],
    ]),
    [
      [-44.2289, -3.7267],
      [-44.3769, -3.6336],
    ]
  );
});

test('resolveMapCameraPitch applies 3D Uber tilt locally and subtle pitch on full routes', () => {
  assert.equal(resolveMapCameraPitch({ is3DEnabled: false, zoomMode: 'same_city_route' }), 0);
  assert.equal(resolveMapCameraPitch({ is3DEnabled: true, zoomMode: 'same_city_pickup' }), 42);
  assert.equal(resolveMapCameraPitch({ is3DEnabled: true, zoomMode: 'full_route' }), 18);
});

test('calculateBearingDegrees computes cardinal bearings accurately', () => {
  const north = calculateBearingDegrees({ lat: -3.72, lng: -44.36 }, { lat: -3.71, lng: -44.36 });
  assert.ok(north < 2 || north > 358);

  const east = calculateBearingDegrees({ lat: -3.72, lng: -44.36 }, { lat: -3.72, lng: -44.35 });
  assert.ok(Math.abs(east - 90) < 2);

  const south = calculateBearingDegrees({ lat: -3.72, lng: -44.36 }, { lat: -3.73, lng: -44.36 });
  assert.ok(Math.abs(south - 180) < 2);

  const west = calculateBearingDegrees({ lat: -3.72, lng: -44.36 }, { lat: -3.72, lng: -44.37 });
  assert.ok(Math.abs(west - 270) < 2);
});

test('resolveVehicleHeading prefers movement delta, then route tangent, then target, then fallback', () => {
  const byMove = resolveVehicleHeading({
    previous: { lat: -3.72, lng: -44.36 },
    current: { lat: -3.72, lng: -44.359 },
  });
  assert.ok(Math.abs(byMove - 90) < 2);

  const byRoute = resolveVehicleHeading({
    current: { lat: -3.72, lng: -44.36 },
    routePoints: [
      [-3.72, -44.36],
      [-3.73, -44.36],
    ],
  });
  assert.ok(Math.abs(byRoute - 180) < 2);

  assert.equal(resolveVehicleHeading({ current: null, fallbackHeading: 45 }), 45);
});

test('formatCompactMapLabel shortens long addresses cleanly for floating map tags', () => {
  assert.equal(formatCompactMapLabel('Rua do Comércio, Centro, Pirapemas - MA'), 'Rua do Comércio');
  assert.equal(
    formatCompactMapLabel('Avenida Presidente Getúlio Vargas Muito Longa, Centro'),
    'Avenida Presidente Ge...'
  );
  assert.equal(formatCompactMapLabel('', 'Embarque'), 'Embarque');
});

test('computeDeterministicStreetBearing stays in 0..359 range consistently', () => {
  const a = computeDeterministicStreetBearing('driver_1');
  const b = computeDeterministicStreetBearing('driver_1');
  assert.equal(a, b);
  assert.ok(a >= 0 && a < 360);
});

test('shouldShowUserGpsDot hides blue dot when GPS is off and shows only on real GPS fix', () => {
  const center = { lat: -3.7267, lng: -44.2225 };
  assert.equal(shouldShowUserGpsDot({ gpsSource: 'default', center }), false);
  assert.equal(shouldShowUserGpsDot({ center }), false);
  assert.equal(shouldShowUserGpsDot({ gpsSource: 'gps', center }), true);
  // Passenger waiting for a distant driver still sees their own blue GPS dot
  assert.equal(
    shouldShowUserGpsDot({
      gpsSource: 'gps',
      center,
      driverLocation: { lat: -3.7295, lng: -44.2192 },
    }),
    true
  );
  // Online driver already represented by their own vehicle icon at the same GPS point does not get a duplicate dot
  assert.equal(
    shouldShowUserGpsDot({
      gpsSource: 'gps',
      center,
      driverLocation: { lat: -3.7267, lng: -44.2225 },
    }),
    false
  );
});
