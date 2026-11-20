import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateHaversineKm,
  calculateEstimatedFare,
  canTransitionRideStatus,
  getNextDriverStatus,
  buildGoogleMapsDirectionsUrl,
  buildWazeNavigationUrl,
  isValidBrazilianPlate,
  isValidPhoneBR,
  isActiveRideStatus,
  isTerminalRideStatus,
} from './rideEngine';

test('calculateHaversineKm computes positive realistic distance between Pirapemas-MA and Itapecuru Mirim-MA', () => {
  const pirapemas = { lat: -3.7267, lng: -44.2225 };
  const itapecuru = { lat: -3.3931, lng: -44.3589 };
  const km = calculateHaversineKm(pirapemas, itapecuru);
  assert.ok(km >= 40 && km <= 60, `Expected 40-60 km, got ${km}`);
});

test('calculateEstimatedFare respects minimumFare and pricePerKm', () => {
  const tariff = { baseFare: 5.5, pricePerKm: 2.35, minimumFare: 10.0 };
  // Short ride hits minimum fare
  assert.equal(calculateEstimatedFare(1.0, tariff), 10.0);
  // 10km ride: 5.5 + 23.5 = 29.0
  assert.equal(calculateEstimatedFare(10, tariff), 29.0);
});

test('ride state machine enforces valid progression and blocks shortcutting', () => {
  assert.equal(canTransitionRideStatus('searching_driver', 'accepted'), true);
  assert.equal(canTransitionRideStatus('accepted', 'driver_arriving'), true);
  assert.equal(canTransitionRideStatus('driver_arriving', 'driver_arrived'), true);
  assert.equal(canTransitionRideStatus('driver_arrived', 'in_progress'), true);
  assert.equal(canTransitionRideStatus('in_progress', 'completed'), true);

  // Blocked shortcuts and terminal resurrection
  assert.equal(canTransitionRideStatus('searching_driver', 'completed'), false);
  assert.equal(canTransitionRideStatus('completed', 'in_progress'), false);
  assert.equal(canTransitionRideStatus('cancelled', 'accepted'), false);
  assert.equal(canTransitionRideStatus('expired', 'accepted'), false);
});

test('getNextDriverStatus returns sequential actions for driver lifecycle', () => {
  assert.equal(getNextDriverStatus('accepted')?.nextStatus, 'driver_arriving');
  assert.equal(getNextDriverStatus('driver_arriving')?.nextStatus, 'driver_arrived');
  assert.equal(getNextDriverStatus('driver_arrived')?.nextStatus, 'in_progress');
  assert.equal(getNextDriverStatus('in_progress')?.nextStatus, 'completed');
  assert.equal(getNextDriverStatus('completed'), null);
});

test('active and terminal status helpers partition ride lifecycle cleanly', () => {
  assert.equal(isActiveRideStatus('in_progress'), true);
  assert.equal(isActiveRideStatus('completed'), false);
  assert.equal(isTerminalRideStatus('completed'), true);
  assert.equal(isTerminalRideStatus('cancelled'), true);
  assert.equal(isTerminalRideStatus('expired'), true);
  assert.equal(isTerminalRideStatus('accepted'), false);
});

test('external navigation URLs build valid Google Maps and Waze links', () => {
  const gmaps = buildGoogleMapsDirectionsUrl(
    { lat: -22.7212, lng: -47.6561 },
    { lat: -22.7031, lng: -47.6498 }
  );
  assert.ok(gmaps.startsWith('https://www.google.com/maps/dir/?api=1&origin=-22.7212,-47.6561'));

  const waze = buildWazeNavigationUrl({ lat: -22.7031, lng: -47.6498 });
  assert.equal(waze, 'https://waze.com/ul?ll=-22.7031,-47.6498&navigate=yes');
});

test('Brazilian plate and phone validators accept valid formats and reject junk', () => {
  assert.equal(isValidBrazilianPlate('ABC1D23'), true);
  assert.equal(isValidBrazilianPlate('ABC-1234'), true);
  assert.equal(isValidBrazilianPlate('12345'), false);

  assert.equal(isValidPhoneBR('(19) 99876-5432'), true);
  assert.equal(isValidPhoneBR('123'), false);
});
