import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMapViewportPlan,
  DRIVER_STREET_FULLSCREEN_ZOOM,
  DRIVER_STREET_INLINE_ZOOM,
  isWithinSameCity,
} from './mapFraming';

const PIRAPEMAS_CENTRO = { lat: -3.7267, lng: -44.2225 };
const PIRAPEMAS_RODOVIARIA = { lat: -3.7295, lng: -44.2192 };
const PIRAPEMAS_BAIRRO = { lat: -3.7212, lng: -44.2278 };
const SAO_LUIS = { lat: -2.5307, lng: -44.3068 };

test('isWithinSameCity detects same-city points in Pirapemas vs São Luís', () => {
  assert.equal(isWithinSameCity(PIRAPEMAS_CENTRO, PIRAPEMAS_RODOVIARIA), true);
  assert.equal(isWithinSameCity(PIRAPEMAS_CENTRO, SAO_LUIS), false);
  assert.equal(isWithinSameCity(null, PIRAPEMAS_CENTRO), false);
});

test('zooms in at street level on driver + passenger when driver is in same city on intercity ride', () => {
  const plan = computeMapViewportPlan({
    center: PIRAPEMAS_CENTRO,
    origin: PIRAPEMAS_CENTRO,
    destination: SAO_LUIS,
    driverLocation: PIRAPEMAS_RODOVIARIA,
    rideStatus: 'accepted',
    routeGeometry: [
      [PIRAPEMAS_CENTRO.lat, PIRAPEMAS_CENTRO.lng],
      [SAO_LUIS.lat, SAO_LUIS.lng],
    ],
    focusPreference: 'auto',
  });

  assert.equal(plan.mode, 'same_city_pickup');
  assert.equal(plan.isDriverInSameCity, true);
  assert.equal(plan.canToggleCityZoom, true);
  assert.equal(plan.action, 'fitBounds');
  assert.equal(plan.maxZoom, 17);
  // Should NOT include São Luís in boundsPoints during pickup zoom
  assert.equal(
    plan.boundsPoints?.some(([lat]) => Math.abs(lat - SAO_LUIS.lat) < 0.01),
    false
  );
});

test('uses setView zoom 17 when driver and passenger are at almost identical coordinates', () => {
  const plan = computeMapViewportPlan({
    center: PIRAPEMAS_CENTRO,
    origin: PIRAPEMAS_CENTRO,
    destination: SAO_LUIS,
    driverLocation: { lat: -3.72671, lng: -44.22251 },
    rideStatus: 'driver_arrived',
    focusPreference: 'auto',
  });

  assert.equal(plan.mode, 'same_city_pickup');
  assert.equal(plan.action, 'setView');
  assert.equal(plan.zoom, 17);
});

test('switches to full_route when user requests full route view or trip is in_progress', () => {
  const manualFull = computeMapViewportPlan({
    center: PIRAPEMAS_CENTRO,
    origin: PIRAPEMAS_CENTRO,
    destination: SAO_LUIS,
    driverLocation: PIRAPEMAS_RODOVIARIA,
    rideStatus: 'accepted',
    focusPreference: 'full_route',
  });

  assert.equal(manualFull.mode, 'full_route');
  assert.equal(manualFull.canToggleCityZoom, true);
  assert.equal(manualFull.maxZoom, 15);
  assert.equal(
    manualFull.boundsPoints?.some(([lat]) => Math.abs(lat - SAO_LUIS.lat) < 0.01),
    true
  );

  const inProgress = computeMapViewportPlan({
    center: PIRAPEMAS_CENTRO,
    origin: PIRAPEMAS_CENTRO,
    destination: SAO_LUIS,
    driverLocation: PIRAPEMAS_RODOVIARIA,
    rideStatus: 'in_progress',
    focusPreference: 'auto',
  });

  assert.equal(inProgress.mode, 'full_route');
  assert.equal(inProgress.maxZoom, 15);
});

test('uses street-level maxZoom 17 for local same-city rides inside Pirapemas', () => {
  const localPlan = computeMapViewportPlan({
    center: PIRAPEMAS_CENTRO,
    origin: PIRAPEMAS_CENTRO,
    destination: PIRAPEMAS_BAIRRO,
    driverLocation: PIRAPEMAS_RODOVIARIA,
    rideStatus: 'accepted',
    focusPreference: 'auto',
  });

  assert.equal(localPlan.mode, 'same_city_route');
  assert.equal(localPlan.isLocalCityRoute, true);
  assert.equal(localPlan.maxZoom, 17);
});

test('prioritizePickupStop always focuses first on customer pickup address before boarding', () => {
  const withoutDriverGps = computeMapViewportPlan({
    center: PIRAPEMAS_CENTRO,
    origin: PIRAPEMAS_BAIRRO,
    destination: SAO_LUIS,
    driverLocation: null,
    rideStatus: 'accepted',
    focusPreference: 'auto',
    prioritizePickupStop: true,
  });

  assert.equal(withoutDriverGps.mode, 'same_city_pickup');
  assert.equal(withoutDriverGps.action, 'setView');
  assert.deepEqual(withoutDriverGps.center, [PIRAPEMAS_BAIRRO.lat, PIRAPEMAS_BAIRRO.lng]);

  const localWithDriverGps = computeMapViewportPlan({
    center: PIRAPEMAS_CENTRO,
    origin: PIRAPEMAS_CENTRO,
    destination: PIRAPEMAS_BAIRRO,
    driverLocation: PIRAPEMAS_RODOVIARIA,
    rideStatus: 'accepted',
    focusPreference: 'auto',
    prioritizePickupStop: true,
  });

  assert.equal(localWithDriverGps.mode, 'same_city_pickup');
  assert.equal(localWithDriverGps.action, 'fitBounds');
  assert.equal(localWithDriverGps.canToggleCityZoom, true);
  assert.equal(
    localWithDriverGps.boundsPoints?.some(
      ([lat, lng]) =>
        Math.abs(lat - PIRAPEMAS_BAIRRO.lat) < 0.0001 &&
        Math.abs(lng - PIRAPEMAS_BAIRRO.lng) < 0.0001
    ),
    false
  );
});

test('followDriverCenter keeps driver centered at street zoom inline and fullscreen while preserving full_route toggle', () => {
  const inlineDriverPlan = computeMapViewportPlan({
    center: PIRAPEMAS_CENTRO,
    origin: PIRAPEMAS_CENTRO,
    destination: SAO_LUIS,
    driverLocation: PIRAPEMAS_RODOVIARIA,
    rideStatus: 'in_progress',
    focusPreference: 'auto',
    followDriverCenter: true,
    isFullScreen: false,
  });

  assert.equal(inlineDriverPlan.mode, 'driver_street_follow');
  assert.equal(inlineDriverPlan.action, 'setView');
  assert.deepEqual(inlineDriverPlan.center, [PIRAPEMAS_RODOVIARIA.lat, PIRAPEMAS_RODOVIARIA.lng]);
  assert.equal(inlineDriverPlan.zoom, DRIVER_STREET_INLINE_ZOOM);
  assert.equal(inlineDriverPlan.canToggleCityZoom, true);

  const fullScreenDriverPlan = computeMapViewportPlan({
    center: PIRAPEMAS_CENTRO,
    origin: PIRAPEMAS_CENTRO,
    destination: SAO_LUIS,
    driverLocation: null,
    rideStatus: null,
    focusPreference: 'auto',
    followDriverCenter: true,
    isFullScreen: true,
  });

  assert.equal(fullScreenDriverPlan.mode, 'driver_street_follow');
  assert.deepEqual(fullScreenDriverPlan.center, [PIRAPEMAS_CENTRO.lat, PIRAPEMAS_CENTRO.lng]);
  assert.equal(fullScreenDriverPlan.zoom, DRIVER_STREET_FULLSCREEN_ZOOM);

  const previewFullRoute = computeMapViewportPlan({
    center: PIRAPEMAS_CENTRO,
    origin: PIRAPEMAS_CENTRO,
    destination: SAO_LUIS,
    driverLocation: PIRAPEMAS_RODOVIARIA,
    rideStatus: 'in_progress',
    focusPreference: 'full_route',
    followDriverCenter: true,
  });

  assert.equal(previewFullRoute.mode, 'full_route');
  assert.equal(previewFullRoute.canToggleCityZoom, true);
});
