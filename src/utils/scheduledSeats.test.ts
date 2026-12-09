import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  appendSeatHistory,
  applySeatsBookingToSeatStatuses,
  buildScheduledTicketQrPayload,
  CAR_SEAT_MAP_SPEC,
  createConfiguredSeatStatuses,
  generateScheduledQrToken,
  generateScheduledTicketNumber,
  getVehicleSeatCapacity,
  getVehicleSeatMapSpec,
  markSeatValidatedInStatuses,
  parseScheduledTicketQrInput,
  releaseSeatsFromSeatStatuses,
  resolveTripSeatStatuses,
  summarizeSeatStatuses,
  toggleDriverSeatBlockStatus,
  toggleSelectedSeat,
  validateScannedTicketForTrip,
  VAN_SEAT_MAP_SPEC,
} from './scheduledSeats';
import type { ScheduledTripTicket } from '../types';

function makeTicket(overrides: Partial<ScheduledTripTicket> = {}): ScheduledTripTicket {
  return {
    id: 'tkt_bkg_1_s2_abcd',
    ticketNumber: 'PMB-2026-AB12CD',
    qrToken: 'qr_token_xyz_1234',
    bookingId: 'bkg_sch_1_pax_1',
    tripId: 'sch_1',
    driverId: 'driver_1',
    driverName: 'Carlos Eduardo',
    passengerId: 'pax_1',
    passengerName: 'Mariana Oliveira',
    passengerPhone: '(98) 98812-4410',
    vehicleType: 'car',
    originCity: 'Pirapemas - MA',
    destinationCity: 'São Luís - MA',
    departureDate: '2026-12-15',
    departureTime: '06:30',
    departureTimestamp: Date.now() + 86_400_000,
    departureLocation: 'Praça da Matriz',
    pickupAddress: 'Rua Principal, 120',
    boardingModality: 'door_to_door',
    seatNumber: 2,
    totalSeatsInBooking: 2,
    unitPrice: 75,
    totalBookingValue: 150,
    status: 'reserved',
    purchasedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('Scheduled Vehicle Seat Maps & Digital Tickets', () => {
  it('configures Car (4 seats + driver) and Van (15 seats + driver) layouts matching reference geometry', () => {
    assert.equal(getVehicleSeatCapacity('car'), 4);
    assert.equal(getVehicleSeatCapacity('van'), 15);
    assert.equal(getVehicleSeatCapacity('moto'), 1);

    assert.equal(CAR_SEAT_MAP_SPEC.passengerSeats.length, 4);
    assert.deepEqual(
      CAR_SEAT_MAP_SPEC.passengerSeats.map((s) => s.number),
      [1, 2, 3, 4]
    );

    assert.equal(VAN_SEAT_MAP_SPEC.passengerSeats.length, 15);
    assert.deepEqual(
      VAN_SEAT_MAP_SPEC.passengerSeats.map((s) => s.number),
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]
    );

    // Van blueprint parity check: Seat 5 is aligned horizontally with Seat 14 (row 3) and slot under 5 is empty
    const seat3 = VAN_SEAT_MAP_SPEC.passengerSeats.find((s) => s.number === 3)!;
    const seat5 = VAN_SEAT_MAP_SPEC.passengerSeats.find((s) => s.number === 5)!;
    const seat14 = VAN_SEAT_MAP_SPEC.passengerSeats.find((s) => s.number === 14)!;
    assert.equal(seat5.x, seat3.x);
    assert.equal(seat5.y, seat14.y);
    assert.equal(
      VAN_SEAT_MAP_SPEC.passengerSeats.some((s) => s.x === seat5.x && s.y > seat5.y),
      false
    );

    assert.equal(getVehicleSeatMapSpec('car', 4).vehicleType, 'car');
    assert.equal(getVehicleSeatMapSpec('van', 15).vehicleType, 'van');
    // Fallback if totalSeats > 4 without explicit van tag
    assert.equal(getVehicleSeatMapSpec(undefined, 15).vehicleType, 'van');
  });

  it('supports pre-publish and post-publish driver seat blocking, preserves blocked seats, and locks reserved/validated seats', () => {
    // Car with 2 seats blocked at creation -> 2 available seats
    const carConfigured = createConfiguredSeatStatuses(4, [1, 4]);
    const carSummary = summarizeSeatStatuses(carConfigured, 4);
    assert.equal(carSummary.availableCount, 2);
    assert.deepEqual(carSummary.availableSeatNumbers, [2, 3]);
    assert.deepEqual(carSummary.blockedSeatNumbers, [1, 4]);

    // Van with 5 seats blocked at creation -> 10 available seats
    const vanConfigured = createConfiguredSeatStatuses(15, [1, 2, 5, 12, 15]);
    const vanSummary = summarizeSeatStatuses(vanConfigured, 15);
    assert.equal(vanSummary.availableCount, 10);
    assert.deepEqual(vanSummary.blockedSeatNumbers, [1, 2, 5, 12, 15]);

    // Resolving trip seatStatuses MUST preserve blocked seats
    const resolved = resolveTripSeatStatuses({
      totalSeats: 15,
      availableSeats: 10,
      seatStatuses: vanConfigured,
    });
    assert.equal(resolved['1'], 'blocked');
    assert.equal(resolved['5'], 'blocked');
    assert.equal(resolved['3'], 'available');

    // Passenger cannot select or book a blocked seat
    assert.deepEqual(toggleSelectedSeat([], 5, resolved, 15), []);
    const bookBlocked = applySeatsBookingToSeatStatuses({
      currentStatuses: resolved,
      seatNumbers: [5],
      totalSeats: 15,
    });
    assert.equal(bookBlocked.valid, false);

    // Book seat 3 (available), keep seat 5 blocked
    const booked = applySeatsBookingToSeatStatuses({
      currentStatuses: resolved,
      seatNumbers: [3],
      totalSeats: 15,
    });
    assert.equal(booked.valid, true);
    assert.equal(booked.nextSeatStatuses['3'], 'reserved');
    assert.equal(booked.nextSeatStatuses['5'], 'blocked');

    // Driver post-publish toggle can block available seat 6 -> 8 available seats
    const block6 = toggleDriverSeatBlockStatus({
      currentStatuses: booked.nextSeatStatuses,
      seatNumber: 6,
      totalSeats: 15,
    });
    assert.equal(block6.valid, true);
    assert.equal(block6.action, 'blocked');
    assert.equal(block6.nextSeatStatuses['6'], 'blocked');
    assert.equal(block6.summary.availableCount, 8);

    // Driver post-publish toggle can unblock blocked seat 5 -> 9 available seats
    const unblock5 = toggleDriverSeatBlockStatus({
      currentStatuses: block6.nextSeatStatuses,
      seatNumber: 5,
      totalSeats: 15,
    });
    assert.equal(unblock5.valid, true);
    assert.equal(unblock5.action, 'unblocked');
    assert.equal(unblock5.nextSeatStatuses['5'], 'available');
    assert.equal(unblock5.summary.availableCount, 9);

    // Driver CANNOT block a reserved seat (seat 3)
    const lockReserved = toggleDriverSeatBlockStatus({
      currentStatuses: unblock5.nextSeatStatuses,
      seatNumber: 3,
      totalSeats: 15,
    });
    assert.equal(lockReserved.valid, false);
    assert.match(lockReserved.error || '', /reservado/i);

    // Driver validates seat 3 -> turns validated -> STILL locked against blocking
    const afterValidate = markSeatValidatedInStatuses({
      currentStatuses: unblock5.nextSeatStatuses,
      seatNumber: 3,
      totalSeats: 15,
    });
    const lockValidated = toggleDriverSeatBlockStatus({
      currentStatuses: afterValidate,
      seatNumber: 3,
      totalSeats: 15,
    });
    assert.equal(lockValidated.valid, false);
    assert.match(lockValidated.error || '', /validado/i);

    // Releasing reserved booking on seat 3 and trying to include blocked seat 6 NEVER unblocks seat 6
    const released = releaseSeatsFromSeatStatuses({
      currentStatuses: unblock5.nextSeatStatuses,
      seatNumbers: [3, 6],
      totalSeats: 15,
    });
    assert.equal(released['3'], 'available');
    assert.equal(released['6'], 'blocked');

    // History trimming keeps latest bounded entries
    const entries = Array.from({ length: 70 }, (_, idx) => ({
      at: new Date().toISOString(),
      seatNumber: (idx % 15) + 1,
      action: 'blocked' as const,
      actorId: 'driver_1',
      actorRole: 'driver' as const,
    }));
    const trimmed = appendSeatHistory([], entries, 60);
    assert.equal(trimmed.length, 60);
    assert.equal(trimmed[0].seatNumber, 11);
  });

  it('supports multi-seat selection, atomic reservation, validation, and release on cancellation', () => {
    const initial = resolveTripSeatStatuses({
      totalSeats: 15,
      availableSeats: 15,
    });
    assert.equal(Object.keys(initial).length, 15);
    assert.equal(initial['1'], 'available');

    // Toggle seats 3 and 7
    let selected = toggleSelectedSeat([], 3, initial, 15);
    selected = toggleSelectedSeat(selected, 7, initial, 15);
    assert.deepEqual(selected, [3, 7]);

    const booked = applySeatsBookingToSeatStatuses({
      currentStatuses: initial,
      seatNumbers: selected,
      totalSeats: 15,
    });
    assert.equal(booked.valid, true);
    assert.equal(booked.nextSeatStatuses['3'], 'reserved');
    assert.equal(booked.nextSeatStatuses['7'], 'reserved');
    assert.equal(booked.nextSeatStatuses['1'], 'available');

    // Second passenger trying to select already reserved seat 3 is blocked
    const dupToggle = toggleSelectedSeat([], 3, booked.nextSeatStatuses, 15);
    assert.deepEqual(dupToggle, []);

    const dupBook = applySeatsBookingToSeatStatuses({
      currentStatuses: booked.nextSeatStatuses,
      seatNumbers: [3, 8],
      totalSeats: 15,
    });
    assert.equal(dupBook.valid, false);
    assert.match(dupBook.error || '', /assento 3/i);

    // Driver validates seat 3 -> turns validated (red)
    const validated = markSeatValidatedInStatuses({
      currentStatuses: booked.nextSeatStatuses,
      seatNumber: 3,
      totalSeats: 15,
    });
    assert.equal(validated['3'], 'validated');
    assert.equal(validated['7'], 'reserved');

    // Passenger cancellation restores seats to available (green)
    const released = releaseSeatsFromSeatStatuses({
      currentStatuses: booked.nextSeatStatuses,
      seatNumbers: [3, 7],
      totalSeats: 15,
    });
    assert.equal(released['3'], 'available');
    assert.equal(released['7'], 'available');
  });

  it('validates digital pass QR payload strictly and blocks reuse, wrong trip, or cancelled tickets', () => {
    const ticketNumber = generateScheduledTicketNumber(new Date(2026, 11, 8));
    assert.match(ticketNumber, /^PMB-2026-[A-Z0-9]{6}$/);
    const qrToken = generateScheduledQrToken();
    assert.ok(qrToken.startsWith('qr_'));

    const ticket = makeTicket({ ticketNumber, qrToken });
    const qrPayload = buildScheduledTicketQrPayload(ticket);
    const parsed = parseScheduledTicketQrInput(qrPayload);
    assert.equal(parsed.kind, 'qr_payload');

    const ok = validateScannedTicketForTrip({
      rawInput: qrPayload,
      tripId: 'sch_1',
      driverId: 'driver_1',
      tickets: [ticket],
    });
    assert.equal(ok.valid, true);
    assert.equal(ok.ticket?.id, ticket.id);

    // Wrong trip blocked
    const wrongTrip = validateScannedTicketForTrip({
      rawInput: qrPayload,
      tripId: 'sch_other',
      driverId: 'driver_1',
      tickets: [ticket],
    });
    assert.equal(wrongTrip.valid, false);
    assert.match(wrongTrip.error || '', /outra viagem/i);

    // Reuse of already validated ticket (screenshot) blocked
    const alreadyValidated = validateScannedTicketForTrip({
      rawInput: qrPayload,
      tripId: 'sch_1',
      driverId: 'driver_1',
      tickets: [{ ...ticket, status: 'validated' }],
    });
    assert.equal(alreadyValidated.valid, false);
    assert.match(alreadyValidated.error || '', /já foi validada/i);

    // Cancelled ticket blocked
    const cancelled = validateScannedTicketForTrip({
      rawInput: ticketNumber,
      tripId: 'sch_1',
      driverId: 'driver_1',
      tickets: [{ ...ticket, status: 'cancelled' }],
    });
    assert.equal(cancelled.valid, false);
    assert.match(cancelled.error || '', /cancelada/i);
  });
});
