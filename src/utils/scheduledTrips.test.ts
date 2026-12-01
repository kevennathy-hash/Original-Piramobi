import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canPassengerCancelBooking,
  computeTripStateAfterSeatDelta,
  countDriverActiveScheduledTrips,
  filterPublicScheduledTrips,
  filterVisibleBookingsForDriver,
  filterVisibleBookingsForPassenger,
  getScheduledBookingId,
  getScheduledChatId,
  isScheduledChatOpenForSending,
  MAX_DRIVER_ACTIVE_SCHEDULED_TRIPS,
  parseDepartureDateTimeMs,
  resolveEffectiveScheduledTripStatus,
  validateBookingEligibility,
  validateScheduledTripInput,
} from './scheduledTrips';
import type { ScheduledTrip, ScheduledTripBooking, ScheduledTripChat } from '../types';

function makeLocalDateAndTime(offsetMs: number): { date: string; time: string; ts: number } {
  const d = new Date(offsetMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hours = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  const ts = parseDepartureDateTimeMs(`${year}-${month}-${day}`, `${hours}:${mins}`)!;
  return { date: `${year}-${month}-${day}`, time: `${hours}:${mins}`, ts };
}

function makeTrip(overrides: Partial<ScheduledTrip> = {}): ScheduledTrip {
  const now = Date.now();
  const dep = makeLocalDateAndTime(now + 24 * 60 * 60 * 1000);
  return {
    id: 'sch_1',
    driverId: 'driver_1',
    driverName: 'Carlos Eduardo',
    driverRating: 4.9,
    vehicleType: 'car',
    vehicleInfo: {
      vehicleType: 'car',
      brand: 'Chevrolet',
      model: 'Onix Plus',
      color: 'Preto',
      plate: 'PIR2B45',
      year: 2023,
    },
    originCity: 'Pirapemas - MA',
    destinationCity: 'São Luís - MA',
    departureDate: dep.date,
    departureTime: dep.time,
    departureTimestamp: dep.ts,
    departureLocation: 'Praça da Matriz, Pirapemas - MA',
    pricePerSeat: 120,
    totalSeats: 4,
    availableSeats: 4,
    status: 'available',
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
    ...overrides,
  };
}

function makeBooking(overrides: Partial<ScheduledTripBooking> = {}): ScheduledTripBooking {
  const trip = makeTrip();
  return {
    id: getScheduledBookingId(trip.id, 'pax_1'),
    tripId: trip.id,
    driverId: trip.driverId,
    passengerId: 'pax_1',
    passengerName: 'Mariana Oliveira',
    passengerPhone: '(98) 98812-4410',
    pickupAddress: 'Rua Principal, 120 - Centro',
    pickupReference: 'Em frente à padaria',
    seatsReserved: 1,
    pricePerSeat: 120,
    tripOriginCity: trip.originCity,
    tripDestinationCity: trip.destinationCity,
    tripDepartureDate: trip.departureDate,
    tripDepartureTime: trip.departureTime,
    tripDepartureTimestamp: trip.departureTimestamp,
    tripDepartureLocation: trip.departureLocation,
    driverName: trip.driverName,
    status: 'confirmed',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('Scheduled Trips Pure Business Logic', () => {
  it('enforces max 4 active scheduled trips per driver while ignoring completed/cancelled/expired', () => {
    const now = Date.now();
    const future = makeLocalDateAndTime(now + 2 * 86_400_000);
    const past = makeLocalDateAndTime(now - 3_600_000);

    const existingTrips = [
      makeTrip({ id: 'sch_a', status: 'available' }),
      makeTrip({ id: 'sch_b', status: 'partially_reserved', availableSeats: 2 }),
      makeTrip({ id: 'sch_c', status: 'full', availableSeats: 0 }),
      makeTrip({ id: 'sch_d', status: 'completed' }), // terminal, shouldn't count
      makeTrip({ id: 'sch_e', status: 'cancelled' }), // terminal, shouldn't count
      makeTrip({ id: 'sch_f', status: 'available', departureTimestamp: past.ts }), // auto-expired, shouldn't count
    ];

    assert.equal(countDriverActiveScheduledTrips(existingTrips, 'driver_1', now), 3);

    const allowedResult = validateScheduledTripInput({
      driverId: 'driver_1',
      existingDriverTrips: existingTrips,
      originCity: 'Pirapemas - MA',
      destinationCity: 'Itapecuru Mirim - MA',
      departureDate: future.date,
      departureTime: future.time,
      totalSeats: 4,
      pricePerSeat: 90,
      departureLocation: 'Terminal Rodoviário',
      nowMs: now,
    });
    assert.equal(allowedResult.valid, true);

    const withFourActive = [...existingTrips, makeTrip({ id: 'sch_g', status: 'in_progress' })];
    assert.equal(
      countDriverActiveScheduledTrips(withFourActive, 'driver_1', now),
      MAX_DRIVER_ACTIVE_SCHEDULED_TRIPS
    );

    const blockedResult = validateScheduledTripInput({
      driverId: 'driver_1',
      existingDriverTrips: withFourActive,
      originCity: 'Pirapemas - MA',
      destinationCity: 'Itapecuru Mirim - MA',
      departureDate: future.date,
      departureTime: future.time,
      totalSeats: 4,
      pricePerSeat: 90,
      departureLocation: 'Terminal Rodoviário',
      nowMs: now,
    });
    assert.equal(blockedResult.valid, false);
    assert.match(blockedResult.error || '', /limite máximo de 4/);
  });

  it('rejects past dates, dates exceeding 7 days, and identical origin/destination', () => {
    const now = new Date(2026, 10, 10, 10, 0, 0, 0).getTime();
    const past = makeLocalDateAndTime(now - 60_000);
    const tooFar = makeLocalDateAndTime(now + 7 * 86_400_000 + 120_000);
    const valid = makeLocalDateAndTime(now + 6 * 86_400_000);

    const pastCheck = validateScheduledTripInput({
      driverId: 'driver_1',
      existingDriverTrips: [],
      originCity: 'Pirapemas - MA',
      destinationCity: 'São Luís - MA',
      departureDate: past.date,
      departureTime: past.time,
      totalSeats: 3,
      pricePerSeat: 100,
      departureLocation: 'Praça Central',
      nowMs: now,
    });
    assert.equal(pastCheck.valid, false);

    const farCheck = validateScheduledTripInput({
      driverId: 'driver_1',
      existingDriverTrips: [],
      originCity: 'Pirapemas - MA',
      destinationCity: 'São Luís - MA',
      departureDate: tooFar.date,
      departureTime: tooFar.time,
      totalSeats: 3,
      pricePerSeat: 100,
      departureLocation: 'Praça Central',
      nowMs: now,
    });
    assert.equal(farCheck.valid, false);
    assert.match(farCheck.error || '', /7 dias/);

    const sameCityCheck = validateScheduledTripInput({
      driverId: 'driver_1',
      existingDriverTrips: [],
      originCity: 'Pirapemas - MA',
      destinationCity: 'pirapemas - ma',
      departureDate: valid.date,
      departureTime: valid.time,
      totalSeats: 3,
      pricePerSeat: 100,
      departureLocation: 'Praça Central',
      nowMs: now,
    });
    assert.equal(sameCityCheck.valid, false);
  });

  it('transitions seats atomically and prevents duplicate, full, expired, or self-bookings', () => {
    const now = Date.now();
    const oneSeatLeft = makeTrip({ totalSeats: 4, availableSeats: 1, status: 'partially_reserved' });

    const dec = computeTripStateAfterSeatDelta(oneSeatLeft, -1);
    assert.equal(dec.valid, true);
    assert.equal(dec.nextAvailableSeats, 0);
    assert.equal(dec.nextStatus, 'full');

    const inc = computeTripStateAfterSeatDelta(
      { totalSeats: 4, availableSeats: 0 },
      1
    );
    assert.equal(inc.valid, true);
    assert.equal(inc.nextAvailableSeats, 1);
    assert.equal(inc.nextStatus, 'partially_reserved');

    const fullInc = computeTripStateAfterSeatDelta(
      { totalSeats: 4, availableSeats: 3 },
      1
    );
    assert.equal(fullInc.nextStatus, 'available');

    // Duplicate booking blocked
    const dupCheck = validateBookingEligibility({
      trip: oneSeatLeft,
      callerUid: 'pax_1',
      existingBooking: makeBooking({ status: 'confirmed' }),
      pickupAddress: 'Rua das Flores, 55',
      nowMs: now,
    });
    assert.equal(dupCheck.allowed, false);

    // Self booking blocked
    const selfCheck = validateBookingEligibility({
      trip: oneSeatLeft,
      callerUid: 'driver_1',
      pickupAddress: 'Rua das Flores, 55',
      nowMs: now,
    });
    assert.equal(selfCheck.allowed, false);

    // Full trip blocked
    const fullCheck = validateBookingEligibility({
      trip: makeTrip({ availableSeats: 0, status: 'full' }),
      callerUid: 'pax_2',
      pickupAddress: 'Rua das Flores, 55',
      nowMs: now,
    });
    assert.equal(fullCheck.allowed, false);

    // Expired trip blocked
    const expiredCheck = validateBookingEligibility({
      trip: makeTrip({ departureTimestamp: now - 1000 }),
      callerUid: 'pax_2',
      pickupAddress: 'Rua das Flores, 55',
      nowMs: now,
    });
    assert.equal(expiredCheck.allowed, false);
  });

  it('filters public search results accurately and isolates passenger booking visibility', () => {
    const now = Date.now();
    const t1 = makeTrip({
      id: 't1',
      originCity: 'Pirapemas - MA',
      destinationCity: 'São Luís - MA',
      departureDate: '2026-12-01',
      departureTimestamp: now + 3_600_000,
      availableSeats: 2,
      status: 'partially_reserved',
    });
    const t2 = makeTrip({
      id: 't2',
      originCity: 'Pirapemas - MA',
      destinationCity: 'Itapecuru Mirim - MA',
      departureDate: '2026-12-02',
      departureTimestamp: now + 7_200_000,
      availableSeats: 0,
      status: 'full',
    });
    const t3 = makeTrip({
      id: 't3',
      originCity: 'Cantanhede - MA',
      destinationCity: 'São Luís - MA',
      departureDate: '2026-12-01',
      departureTimestamp: now - 1000, // expired
      availableSeats: 3,
      status: 'available',
    });

    const filtered = filterPublicScheduledTrips(
      [t1, t2, t3],
      { destinationQuery: 'sao luis', dateFilter: '2026-12-01' },
      now
    );
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].id, 't1');

    const b1 = makeBooking({ id: 'b1', passengerId: 'pax_1', driverId: 'driver_1', tripId: 't1' });
    const b2 = makeBooking({ id: 'b2', passengerId: 'pax_2', driverId: 'driver_1', tripId: 't1' });
    const b3 = makeBooking({ id: 'b3', passengerId: 'pax_1', driverId: 'driver_2', tripId: 't9' });

    assert.deepEqual(
      filterVisibleBookingsForPassenger([b1, b2, b3], 'pax_1').map((b) => b.id),
      ['b1', 'b3']
    );
    assert.deepEqual(
      filterVisibleBookingsForDriver([b1, b2, b3], 'driver_1', 't1').map((b) => b.id),
      ['b1', 'b2']
    );
  });

  it('controls passenger cancellation and temporary chat closing deterministically', () => {
    const now = Date.now();
    const trip = makeTrip({ status: 'partially_reserved', availableSeats: 2, totalSeats: 4 });
    const booking = makeBooking({ passengerId: 'pax_1', status: 'confirmed' });
    const chat: ScheduledTripChat = {
      id: getScheduledChatId(trip.id, 'pax_1'),
      tripId: trip.id,
      bookingId: booking.id,
      driverId: trip.driverId,
      driverName: trip.driverName,
      passengerId: 'pax_1',
      passengerName: booking.passengerName,
      tripOriginCity: trip.originCity,
      tripDestinationCity: trip.destinationCity,
      tripDepartureDate: trip.departureDate,
      tripDepartureTime: trip.departureTime,
      status: 'active',
      unreadByDriver: 0,
      unreadByPassenger: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    assert.equal(canPassengerCancelBooking(booking, trip, 'pax_1', now).allowed, true);
    assert.equal(isScheduledChatOpenForSending(chat, trip, booking, now), true);

    const startedTrip = { ...trip, status: 'in_progress' as const };
    assert.equal(canPassengerCancelBooking(booking, startedTrip, 'pax_1', now).allowed, false);

    const completedTrip = { ...trip, status: 'completed' as const };
    assert.equal(resolveEffectiveScheduledTripStatus(completedTrip, now), 'completed');
    assert.equal(isScheduledChatOpenForSending(chat, completedTrip, booking, now), false);
    assert.equal(
      isScheduledChatOpenForSending({ ...chat, status: 'closed' }, trip, booking, now),
      false
    );
  });
});
