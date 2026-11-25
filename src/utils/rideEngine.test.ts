import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CITY_CENTER,
  DEFAULT_TARIFF_SETTINGS,
  MARANHAO_DESTINATIONS,
  REGIONAL_INTERCITY_TARIFFS,
} from '../constants';
import {
  calculateHaversineKm,
  calculateEstimatedFare,
  calculatePerPassengerShare,
  estimateDurationMinutesFromKm,
  canTransitionRideStatus,
  getNextDriverStatus,
  buildGoogleMapsDirectionsUrl,
  buildWazeNavigationUrl,
  resolveDriverNavigationTarget,
  isValidBrazilianPlate,
  isValidPhoneBR,
  isActiveRideStatus,
  isTerminalRideStatus,
  doesRideMatchDriverVehicle,
  matchRegionalIntercityTariff,
  migrateLegacyDefaultTariffSettings,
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
    baseFare: 7.0,
    pricePerKm: 2.75,
    pricePerMinute: 0.45,
    extraPassengerFeePercent: 10,
    minimumFare: 12.0,
  };
  // Short ride (1 person) hits minimum fare: 7 + 2.75 + 1.35 = 11.10 -> 12.00
  assert.equal(calculateEstimatedFare(1.0, tariff, 3, 1), 12.0);
  // Short ride (2 people, +10%): 12.00 * 1.10 = 13.20
  assert.equal(calculateEstimatedFare(1.0, tariff, 3, 2), 13.2);
  // Short ride (4 people, +30%): 12.00 * 1.30 = 15.60
  assert.equal(calculateEstimatedFare(1.0, tariff, 3, 4), 15.6);
  // Distant non-benchmark route (Codó 111.5 km, 122 min, 1 person): 7 + 306.625 + 54.9 = 368.525 -> 368.52
  assert.equal(calculateEstimatedFare(111.5, tariff, 122, 1), 368.52);
  // Distant non-benchmark route (4 people, +30%): 368.525 * 1.30 = 479.08
  assert.equal(calculateEstimatedFare(111.5, tariff, 122, 4), 479.08);
  // Backward compatible when durationMinutes and passengerCount are omitted
  assert.equal(calculateEstimatedFare(10, tariff), 34.5);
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

  const gmapsWithWaypoint = buildGoogleMapsDirectionsUrl(
    { lat: -22.7212, lng: -47.6561 },
    { lat: -22.7031, lng: -47.6498 },
    { lat: -22.715, lng: -47.652 }
  );
  assert.ok(gmapsWithWaypoint.includes('&waypoints=-22.715,-47.652'));

  const waze = buildWazeNavigationUrl({ lat: -22.7031, lng: -47.6498 });
  assert.equal(waze, 'https://waze.com/ul?ll=-22.7031,-47.6498&navigate=yes');
});

test('resolveDriverNavigationTarget points first to customer pickup then to destination', () => {
  const origin = { address: 'Rua do Sol, 10, Pirapemas - MA', lat: -3.7267, lng: -44.2225 };
  const destination = { address: 'Cantanhede - MA', lat: -3.6336, lng: -44.3769 };
  const driverPos = { lat: -3.7295, lng: -44.2192 };

  const pickup = resolveDriverNavigationTarget(
    { status: 'accepted', origin, destination },
    driverPos,
    true
  );
  assert.equal(pickup.phase, 'pickup_first');
  assert.equal(pickup.primaryStop.address, origin.address);
  assert.equal(pickup.secondaryStop?.address, destination.address);
  assert.ok(pickup.googleMapsUrl.includes(`waypoints=${origin.lat},${origin.lng}`));
  assert.ok(pickup.googleMapsUrl.includes(`destination=${destination.lat},${destination.lng}`));
  assert.equal(pickup.wazeUrl, `https://waze.com/ul?ll=${origin.lat},${origin.lng}&navigate=yes`);

  const inTrip = resolveDriverNavigationTarget(
    { status: 'in_progress', origin, destination },
    driverPos,
    false
  );
  assert.equal(inTrip.phase, 'destination_second');
  assert.equal(inTrip.primaryStop.address, destination.address);
  assert.equal(inTrip.secondaryStop, null);
  assert.ok(!inTrip.googleMapsUrl.includes('&origin='));
  assert.ok(!inTrip.googleMapsUrl.includes('&waypoints='));
  assert.equal(inTrip.wazeUrl, `https://waze.com/ul?ll=${destination.lat},${destination.lng}&navigate=yes`);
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
    baseFare: 7.0,
    pricePerKm: 2.75,
    pricePerMinute: 0.45,
    extraPassengerFeePercent: 10,
    minimumFare: 12.0,
    motoBaseFare: 4.5,
    motoPricePerKm: 1.6,
    motoPricePerMinute: 0.25,
    motoMinimumFare: 8.0,
  };
  // Short 1 km urban moto ride hits moto minimum R$ 8.00 (4.5 + 1.6 + 0.75 = 6.85 -> 8.00)
  assert.equal(calculateEstimatedFare(1.0, tariff, 3, 1, 'moto'), 8.0);
  // Moto enforces 1 passenger even if passengerCount > 1 is passed
  assert.equal(calculateEstimatedFare(1.0, tariff, 3, 3, 'moto'), 8.0);
  // Longer 10 km moto ride (12 min): 4.5 + 16 + 3 = 23.50 (significantly cheaper than Car R$ 39.90)
  const motoFare = calculateEstimatedFare(10, tariff, 12, 1, 'moto');
  const carFare = calculateEstimatedFare(10, tariff, 12, 1, 'car');
  assert.equal(motoFare, 23.5);
  assert.ok(motoFare < carFare, `Expected motoFare (${motoFare}) < carFare (${carFare})`);
});

test('Pirapemas regional intercity benchmarks match Car 1p/4p and Moto fares accurately', () => {
  const origin = { ...DEFAULT_CITY_CENTER, address: 'Centro, Pirapemas - MA' };
  const expectedById: Record<string, { car1: number; car4: number; perPax4?: number; moto: number }> = {
    cantanhede: { car1: 120, car4: 156, moto: 70 },
    matoes_do_norte: { car1: 150, car4: 195, moto: 85 },
    miranda_do_norte: { car1: 200, car4: 260, moto: 115 },
    itapecuru_mirim: { car1: 300, car4: 400, perPax4: 100, moto: 170 },
    sao_mateus: { car1: 300, car4: 390, moto: 170 },
    coroata: { car1: 300, car4: 390, moto: 170 },
    arari: { car1: 300, car4: 390, moto: 170 },
    sao_luis: { car1: 500, car4: 640, perPax4: 160, moto: 280 },
  };

  for (const city of REGIONAL_INTERCITY_TARIFFS) {
    const exp = expectedById[city.id];
    assert.ok(exp, `Missing expectation for ${city.id}`);
    const destination = { address: city.label, lat: city.lat, lng: city.lng };
    const ctx = { origin, destination };
    const km = calculateHaversineKm(origin, destination);
    const min = estimateDurationMinutesFromKm(km);

    assert.equal(matchRegionalIntercityTariff(origin, destination)?.id, city.id);
    assert.equal(
      calculateEstimatedFare(km, DEFAULT_TARIFF_SETTINGS, min, 1, 'car', ctx),
      exp.car1
    );
    const car4 = calculateEstimatedFare(km, DEFAULT_TARIFF_SETTINGS, min, 4, 'car', ctx);
    assert.equal(car4, exp.car4);
    if (exp.perPax4) {
      assert.equal(calculatePerPassengerShare(car4, 4, 'car'), exp.perPax4);
    }
    assert.equal(
      calculateEstimatedFare(km, DEFAULT_TARIFF_SETTINGS, min, 1, 'moto', ctx),
      exp.moto
    );
  }

  // Street/neighborhood inside São Luís still matches regional benchmark even with OSRM distance variation
  const slzStreet = { address: 'Av. Colares Moreira - Renascença, São Luís - MA', lat: -2.502, lng: -44.29 };
  assert.equal(
    calculateEstimatedFare(192, DEFAULT_TARIFF_SETTINGS, 175, 4, 'car', { origin, destination: slzStreet }),
    640
  );
  assert.equal(
    calculateEstimatedFare(192, DEFAULT_TARIFF_SETTINGS, 175, 1, 'moto', { origin, destination: slzStreet }),
    280
  );

  // Non-benchmark distant city (e.g. Barreirinhas) scales by km + min and Moto stays cheaper than Car
  const barreirinhas = MARANHAO_DESTINATIONS.find((d) => d.address.includes('Barreirinhas'))!;
  const bKm = calculateHaversineKm(origin, barreirinhas);
  const bMin = estimateDurationMinutesFromKm(bKm);
  const bCar = calculateEstimatedFare(bKm, DEFAULT_TARIFF_SETTINGS, bMin, 1, 'car', { origin, destination: barreirinhas });
  const bMoto = calculateEstimatedFare(bKm, DEFAULT_TARIFF_SETTINGS, bMin, 1, 'moto', { origin, destination: barreirinhas });
  assert.ok(bCar > 500 && bMoto > 280 && bMoto < bCar);
});

test('migrateLegacyDefaultTariffSettings upgrades untouched old factory preset and preserves custom admin tariffs', () => {
  const legacyPreset = {
    ...DEFAULT_TARIFF_SETTINGS,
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
  const migrated = migrateLegacyDefaultTariffSettings(legacyPreset);
  assert.equal(migrated.baseFare, DEFAULT_TARIFF_SETTINGS.baseFare);
  assert.equal(migrated.pricePerKm, DEFAULT_TARIFF_SETTINGS.pricePerKm);
  assert.equal(migrated.extraPassengerFeePercent, DEFAULT_TARIFF_SETTINGS.extraPassengerFeePercent);
  assert.equal(migrated.motoPricePerKm, DEFAULT_TARIFF_SETTINGS.motoPricePerKm);
  assert.equal(migrated.motoMinimumFare, DEFAULT_TARIFF_SETTINGS.motoMinimumFare);

  const customized = { ...legacyPreset, pricePerKm: 3.1 };
  const preserved = migrateLegacyDefaultTariffSettings(customized);
  assert.equal(preserved.pricePerKm, 3.1);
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
