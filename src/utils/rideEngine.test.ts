import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateHaversineKm,
  calculateEstimatedFare,
  estimateDurationMinutesFromKm,
  canTransitionRideStatus,
  getNextDriverStatus,
  buildGoogleMapsDirectionsUrl,
  buildWazeNavigationUrl,
  isValidBrazilianPlate,
  isValidPhoneBR,
  isActiveRideStatus,
  isTerminalRideStatus,
  doesRideMatchDriverVehicle,
  sanitizePixKey,
  isValidPixKey,
  detectPixKeyLabel,
} from './rideEngine';

test('calculateHaversineKm computes positive realistic distance between Pirapemas-MA and Itapecuru Mirim-MA', () => {
  const pirapemas = { lat: -3.7267, lng: -44.2225 };
  const itapecuru = { lat: -3.3931, lng: -44.3589 };
  const km = calculateHaversineKm(pirapemas, itapecuru);
  assert.ok(km >= 40 && km <= 60, `Expected 40-60 km, got ${km}`);
});

test('calculateEstimatedFare respects minimumFare, pricePerKm, pricePerMinute, and extra passengers', () => {
  const tariff = {
    baseFare: 6.0,
    pricePerKm: 2.45,
    pricePerMinute: 0.42,
    extraPassengerFeePercent: 15,
    minimumFare: 12.0,
  };
  // Short ride (1 person) hits minimum fare: 6 + 2.45 + 1.26 = 9.71 -> 12.00
  assert.equal(calculateEstimatedFare(1.0, tariff, 3, 1), 12.0);
  // Short ride (2 people): 12.00 * 1.15 = 13.80
  assert.equal(calculateEstimatedFare(1.0, tariff, 3, 2), 13.8);
  // Short ride (4 people): 12.00 * 1.45 = 17.40
  assert.equal(calculateEstimatedFare(1.0, tariff, 3, 4), 17.4);
  // Pirapemas -> Sao Luis (169.5 km, 187 min, 1 person): 499.82 (~R$ 500)
  assert.equal(calculateEstimatedFare(169.5, tariff, 187, 1), 499.82);
  // Pirapemas -> Sao Luis (2 people, +15%): 499.815 * 1.15 = 574.79
  assert.equal(calculateEstimatedFare(169.5, tariff, 187, 2), 574.79);
  // Backward compatible when durationMinutes and passengerCount are omitted
  assert.equal(calculateEstimatedFare(10, tariff), 30.5);
});

test('estimateDurationMinutesFromKm returns realistic fallback minutes', () => {
  assert.equal(estimateDurationMinutesFromKm(0), 0);
  assert.equal(estimateDurationMinutesFromKm(1), 3);
  assert.equal(estimateDurationMinutesFromKm(169.5), 185);
});

test('ride state machine enforces valid progression and blocks shortcutting', () => {
  assert.equal(canTransitionRideStatus('searching_driver', 'accepted'), true);
  assert.equal(canTransitionRideStatus('accepted', 'driver_en_route'), true);
  assert.equal(canTransitionRideStatus('driver_en_route', 'driver_nearby'), true);
  assert.equal(canTransitionRideStatus('driver_nearby', 'driver_arrived'), true);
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
  assert.equal(getNextDriverStatus('accepted')?.nextStatus, 'driver_en_route');
  assert.equal(getNextDriverStatus('driver_en_route')?.nextStatus, 'driver_arrived');
  assert.equal(getNextDriverStatus('driver_nearby')?.nextStatus, 'driver_arrived');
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

test('calculateEstimatedFare applies cheaper Moto tariffs and forces 1 passenger capacity', () => {
  const tariff = {
    baseFare: 6.0,
    pricePerKm: 2.45,
    pricePerMinute: 0.42,
    extraPassengerFeePercent: 15,
    minimumFare: 12.0,
    motoBaseFare: 4.0,
    motoPricePerKm: 1.45,
    motoPricePerMinute: 0.25,
    motoMinimumFare: 7.0,
  };
  // Short 1 km urban moto ride hits moto minimum R$ 7.00 (4 + 1.45 + 0.75 = 6.20 -> 7.00)
  assert.equal(calculateEstimatedFare(1.0, tariff, 3, 1, 'moto'), 7.0);
  // Moto enforces 1 passenger even if passengerCount > 1 is passed
  assert.equal(calculateEstimatedFare(1.0, tariff, 3, 3, 'moto'), 7.0);
  // Longer 10 km moto ride (12 min): 4 + 14.5 + 3 = 21.50 (significantly cheaper than Car R$ 35.54)
  const motoFare = calculateEstimatedFare(10, tariff, 12, 1, 'moto');
  const carFare = calculateEstimatedFare(10, tariff, 12, 1, 'car');
  assert.equal(motoFare, 21.5);
  assert.ok(motoFare < carFare, `Expected motoFare (${motoFare}) < carFare (${carFare})`);
});

test('doesRideMatchDriverVehicle filters Car vs Moto rides cleanly with car fallback', () => {
  assert.equal(doesRideMatchDriverVehicle('car', 'car'), true);
  assert.equal(doesRideMatchDriverVehicle('moto', 'moto'), true);
  assert.equal(doesRideMatchDriverVehicle('moto', 'car'), false);
  assert.equal(doesRideMatchDriverVehicle('car', 'moto'), false);
  // Legacy rides/vehicles without vehicleType default to car
  assert.equal(doesRideMatchDriverVehicle(undefined, undefined), true);
  assert.equal(doesRideMatchDriverVehicle(undefined, 'moto'), false);
});

test('Pix key helpers sanitize, validate, and classify keys accurately', () => {
  assert.equal(sanitizePixKey('  carlos@piramobi.app\n '), 'carlos@piramobi.app');
  assert.equal(isValidPixKey(''), true);
  assert.equal(isValidPixKey('abc'), false);
  assert.equal(isValidPixKey('(98) 98744-8821'), true);
  assert.equal(detectPixKeyLabel('carlos@piramobi.app'), 'E-mail');
  assert.equal(detectPixKeyLabel('(98) 98744-8821'), 'Telefone');
  assert.equal(detectPixKeyLabel('123e4567-e89b-12d3-a456-426614174000'), 'Chave aleatória');
});
