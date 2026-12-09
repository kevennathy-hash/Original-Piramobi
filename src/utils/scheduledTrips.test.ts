import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canDriverFinalizeScheduledTrip,
  canPassengerCancelBooking,
  computeTripExpirationHistoryMs,
  computeTripStateAfterSeatDelta,
  countDriverActiveScheduledTrips,
  createEmptyScheduledTripFormValues,
  createScheduledDiagnosticError,
  DRIVER_COMPLETE_TRIP_CONFIRM_TEXT,
  extractFirebaseErrorCode,
  filterPublicScheduledTrips,
  filterVisibleBookingsForDriver,
  filterVisibleBookingsForPassenger,
  formatFortalezaDateTimeBR,
  formatScheduledActionErrorBR,
  getScheduledBookingId,
  getScheduledChatId,
  getScheduledTripDisplayBadge,
  groupDriverScheduledTripsIntoSections,
  isScheduledChatOpenForSending,
  isScheduledDiagnosticError,
  isScheduledTripEligibleFor24hDeletion,
  isScheduledTripHistoryStaleRepairNeeded,
  isScheduledTripReservationsClosed,
  MANDATORY_BOOKING_CUTOFF_NOTICE,
  MAX_DRIVER_ACTIVE_SCHEDULED_TRIPS,
  parseDepartureDateTimeMs,
  partitionScheduledDataFor24hCleanup,
  resolveEffectiveScheduledTripStatus,
  resolveScheduledTripCleanupAtMs,
  SCHEDULED_HISTORY_RETENTION_MS,
  ScheduledDiagnosticError,
  sortScheduledTripsChronologically,
  toLocalDateInputValue,
  validateBookingEligibility,
  validateScheduledTripInput,
} from './scheduledTrips';
import type {
  ScheduledTrip,
  ScheduledTripBooking,
  ScheduledTripChat,
  ScheduledTripMessage,
} from '../types';

function makeLocalDateAndTime(offsetMs: number): { date: string; time: string; ts: number } {
  const shifted = new Date(offsetMs - 3 * 60 * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  const hours = String(shifted.getUTCHours()).padStart(2, '0');
  const mins = String(shifted.getUTCMinutes()).padStart(2, '0');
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
      makeTrip({ id: 'sch_f', status: 'expired', departureTimestamp: past.ts }), // legacy expired terminal, shouldn't count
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

  it('controls passenger cancellation, third-party protection, and temporary chat closing deterministically', () => {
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
    // Third-party user cannot cancel someone else's booking
    assert.equal(canPassengerCancelBooking(booking, trip, 'pax_other', now).allowed, false);
    assert.equal(isScheduledChatOpenForSending(chat, trip, booking, now), true);

    // Even when trip hasn't loaded locally, past departure timestamp blocks cancellation
    assert.equal(
      canPassengerCancelBooking(
        { ...booking, tripDepartureTimestamp: now - 5_000 },
        null,
        'pax_1',
        now
      ).allowed,
      false
    );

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

  it('formats permission and network errors in friendly Portuguese without exposing raw JSON', () => {
    const rawJsonErr = new Error(
      JSON.stringify({
        error: 'Missing or insufficient permissions.',
        operationType: 'update',
        path: 'scheduledTripBookings/bkg_sch_1_pax_1',
      })
    );
    const paxMsg = formatScheduledActionErrorBR(rawJsonErr, 'cancel_booking');
    assert.equal(paxMsg.trim().startsWith('{'), false);
    assert.match(paxMsg, /Não foi possível cancelar esta reserva/i);

    const drvMsg = formatScheduledActionErrorBR(
      new Error('FirebaseError: Missing or insufficient permissions.'),
      'cancel_trip'
    );
    assert.match(drvMsg, /Não foi possível cancelar esta viagem/i);

    const offlineMsg = formatScheduledActionErrorBR(
      new Error('Failed to get document because the client is offline.'),
      'cancel_trip'
    );
    assert.match(offlineMsg, /Sem conexão estável/i);
  });

  it('handles 24h post-expiration and post-cancellation cleanup cleanly without touching active trips or leaving orphans', () => {
    const now = new Date('2026-12-03T12:00:00.000Z').getTime();

    // 1) Future active trip -> NEVER deleted
    const futureTrip = makeTrip({
      id: 'sch_future',
      status: 'available',
      departureTimestamp: now + 6 * 3_600_000,
    });

    // 2) Trip expired < 24h ago (e.g. departed 10h ago) -> stays expired, NOT deleted
    const recentExpiredTrip = makeTrip({
      id: 'sch_exp_recent',
      status: 'expired',
      departureTimestamp: now - 10 * 3_600_000,
      historyExpiresAt: new Date(now + 14 * 3_600_000).toISOString(),
    });
    assert.equal(resolveEffectiveScheduledTripStatus(recentExpiredTrip, now), 'expired');
    assert.equal(isScheduledTripEligibleFor24hDeletion(recentExpiredTrip, [], now), false);

    // 3) Legacy expired trip >= 24h ago (departed 25h ago) -> MUST be deleted with children
    const oldExpiredTrip = makeTrip({
      id: 'sch_exp_old',
      status: 'expired',
      departureTimestamp: now - 25 * 3_600_000,
    });
    assert.equal(resolveEffectiveScheduledTripStatus(oldExpiredTrip, now), 'expired');
    assert.equal(isScheduledTripEligibleFor24hDeletion(oldExpiredTrip, [], now), true);

    // 3b) Unfinalized trip whose departure was 25h ago -> automatically becomes 'in_progress'
    //     and MUST NEVER be deleted or auto-completed until driver/admin manually finalizes!
    const overdueActiveTrip = makeTrip({
      id: 'sch_overdue_active',
      status: 'available',
      departureTimestamp: now - 25 * 3_600_000,
    });
    assert.equal(resolveEffectiveScheduledTripStatus(overdueActiveTrip, now), 'in_progress');
    assert.equal(isScheduledTripEligibleFor24hDeletion(overdueActiveTrip, [], now), false);

    // 4) Cancelled trip < 24h ago (cancelled 5h ago) -> NOT deleted
    const recentCancelledTrip = makeTrip({
      id: 'sch_can_recent',
      status: 'cancelled',
      cancelledAt: new Date(now - 5 * 3_600_000).toISOString(),
      historyExpiresAt: new Date(now + 19 * 3_600_000).toISOString(),
    });
    assert.equal(isScheduledTripEligibleFor24hDeletion(recentCancelledTrip, [], now), false);

    // 5) Cancelled trip >= 24h ago (cancelled 24h + 1min ago) -> MUST be deleted
    const oldCancelledTrip = makeTrip({
      id: 'sch_can_old',
      status: 'cancelled',
      cancelledAt: new Date(now - (SCHEDULED_HISTORY_RETENTION_MS + 60_000)).toISOString(),
      historyExpiresAt: new Date(now - 60_000).toISOString(),
    });

    // 6) In-progress trip (even if departure was >24h ago) -> NEVER deleted while active
    const inProgressTrip = makeTrip({
      id: 'sch_in_progress',
      status: 'in_progress',
      departureTimestamp: now - 26 * 3_600_000,
    });
    assert.equal(isScheduledTripEligibleFor24hDeletion(inProgressTrip, [], now), false);

    // 7) Cancelled trip >=24h ago that STILL has a confirmed booking (incomplete cascade) -> protected
    const incompleteCancelledTrip = makeTrip({
      id: 'sch_can_dirty',
      status: 'cancelled',
      cancelledAt: new Date(now - 26 * 3_600_000).toISOString(),
      historyExpiresAt: new Date(now - 2 * 3_600_000).toISOString(),
    });

    const bookings: ScheduledTripBooking[] = [
      makeBooking({ id: 'bkg_exp_old', tripId: 'sch_exp_old', status: 'cancelled' }),
      makeBooking({ id: 'bkg_can_old_1', tripId: 'sch_can_old', status: 'cancelled' }),
      makeBooking({ id: 'bkg_can_old_2', tripId: 'sch_can_old', passengerId: 'pax_2', status: 'cancelled' }),
      makeBooking({ id: 'bkg_can_recent', tripId: 'sch_can_recent', status: 'cancelled' }),
      makeBooking({ id: 'bkg_dirty', tripId: 'sch_can_dirty', status: 'confirmed' }),
      makeBooking({ id: 'bkg_future', tripId: 'sch_future', status: 'confirmed' }),
      makeBooking({ id: 'bkg_overdue', tripId: 'sch_overdue_active', status: 'confirmed' }),
    ];

    const chats: ScheduledTripChat[] = [
      {
        id: 'schchat_sch_can_old_pax_1',
        tripId: 'sch_can_old',
        bookingId: 'bkg_can_old_1',
        driverId: 'driver_1',
        driverName: 'Carlos',
        passengerId: 'pax_1',
        passengerName: 'Mariana',
        tripOriginCity: 'Pirapemas - MA',
        tripDestinationCity: 'São Luís - MA',
        tripDepartureDate: '2026-12-01',
        tripDepartureTime: '08:00',
        status: 'closed',
        unreadByDriver: 0,
        unreadByPassenger: 0,
        createdAt: new Date(now - 30 * 3_600_000).toISOString(),
        updatedAt: new Date(now - 25 * 3_600_000).toISOString(),
        expiresAt: new Date(now - 60_000).toISOString(),
      },
      {
        id: 'schchat_sch_future_pax_1',
        tripId: 'sch_future',
        bookingId: 'bkg_future',
        driverId: 'driver_1',
        driverName: 'Carlos',
        passengerId: 'pax_1',
        passengerName: 'Mariana',
        tripOriginCity: 'Pirapemas - MA',
        tripDestinationCity: 'São Luís - MA',
        tripDepartureDate: '2026-12-04',
        tripDepartureTime: '08:00',
        status: 'active',
        unreadByDriver: 0,
        unreadByPassenger: 0,
        createdAt: new Date(now).toISOString(),
        updatedAt: new Date(now).toISOString(),
      },
    ];

    const messages: ScheduledTripMessage[] = [
      {
        id: 'smsg_old',
        chatId: 'schchat_sch_can_old_pax_1',
        tripId: 'sch_can_old',
        bookingId: 'bkg_can_old_1',
        driverId: 'driver_1',
        passengerId: 'pax_1',
        senderId: 'pax_1',
        senderName: 'Mariana',
        senderRole: 'passenger',
        text: 'Oi',
        createdAt: new Date(now - 26 * 3_600_000).toISOString(),
      },
      {
        id: 'smsg_future',
        chatId: 'schchat_sch_future_pax_1',
        tripId: 'sch_future',
        bookingId: 'bkg_future',
        driverId: 'driver_1',
        driverName: 'Carlos',
        passengerId: 'pax_1',
        senderId: 'pax_1',
        senderName: 'Mariana',
        senderRole: 'passenger',
        text: 'Tudo certo!',
        createdAt: new Date(now).toISOString(),
      } as ScheduledTripMessage,
    ];

    const res = partitionScheduledDataFor24hCleanup({
      trips: [
        futureTrip,
        recentExpiredTrip,
        oldExpiredTrip,
        recentCancelledTrip,
        oldCancelledTrip,
        inProgressTrip,
        incompleteCancelledTrip,
      ],
      bookings,
      chats,
      messages,
      nowMs: now,
    });

    assert.deepEqual(
      res.tripsToDelete.map((t) => t.id).sort(),
      ['sch_can_old', 'sch_exp_old']
    );
    assert.deepEqual(
      res.bookingsToDelete.map((b) => b.id).sort(),
      ['bkg_can_old_1', 'bkg_can_old_2', 'bkg_exp_old']
    );
    assert.deepEqual(
      res.chatsToDelete.map((c) => c.id),
      ['schchat_sch_can_old_pax_1']
    );
    assert.deepEqual(
      res.messagesToDelete.map((m) => m.id),
      ['smsg_old']
    );

    assert.equal(res.keptTrips.some((t) => t.id === 'sch_future'), true);
    assert.equal(res.keptTrips.some((t) => t.id === 'sch_exp_recent'), true);
    assert.equal(res.keptTrips.some((t) => t.id === 'sch_can_recent'), true);
    assert.equal(res.keptTrips.some((t) => t.id === 'sch_in_progress'), true);
    assert.equal(res.keptTrips.some((t) => t.id === 'sch_can_dirty'), true);
  });

  it('preserves Firestore error code, stage, and doc path without double-masking across UI boundaries', () => {
    const firebasePermError = Object.assign(
      new Error('Missing or insufficient permissions.'),
      { code: 'permission-denied' }
    );

    assert.equal(extractFirebaseErrorCode(firebasePermError), 'permission-denied');

    const diagErr = createScheduledDiagnosticError({
      error: firebasePermError,
      action: 'cancel_booking',
      stage: 'tx_commit',
      path: 'scheduledTrips/sch_1 + scheduledTripBookings/bkg_sch_1_pax_1',
    });

    assert.equal(diagErr instanceof ScheduledDiagnosticError, true);
    assert.equal(isScheduledDiagnosticError(diagErr), true);
    assert.equal(diagErr.code, 'permission-denied');
    assert.equal(diagErr.stage, 'tx_commit');
    assert.match(diagErr.message, /código: permission-denied/);
    assert.match(diagErr.message, /etapa: tx_commit/);
    assert.match(diagErr.message, /doc: scheduledTrips\/sch_1/);

    // Re-formatting at UI layer MUST preserve exact stage/doc without masking
    const uiMessage = formatScheduledActionErrorBR(diagErr, 'cancel_booking');
    assert.equal(uiMessage, diagErr.message);

    // Driver trip cancel stage preservation
    const driverDiagErr = createScheduledDiagnosticError({
      error: firebasePermError,
      action: 'cancel_trip',
      stage: 'batch_phase1_trip_bookings',
      path: 'scheduledTrips/sch_99 (+2 reservas)',
    });
    assert.equal(
      formatScheduledActionErrorBR(driverDiagErr, 'cancel_trip'),
      driverDiagErr.message
    );
    assert.match(driverDiagErr.message, /batch_phase1_trip_bookings/);
    assert.match(driverDiagErr.message, /\(\+2 reservas\)/);
  });

  it('enforces passenger ownership, repeat-cancel protection, seat restoration, and full->available state transitions', () => {
    const now = Date.now();
    const trip1 = makeTrip({ id: 'sch_single', totalSeats: 1, availableSeats: 0, status: 'full' });
    const bookingA = makeBooking({ id: 'bkg_sch_single_pax_a', tripId: 'sch_single', passengerId: 'pax_a', status: 'confirmed' });

    // Owner A can cancel
    assert.equal(canPassengerCancelBooking(bookingA, trip1, 'pax_a', now).allowed, true);
    // Passenger B cannot cancel Passenger A's booking
    assert.equal(canPassengerCancelBooking(bookingA, trip1, 'pax_b', now).allowed, false);
    // Driver cannot use passenger cancellation endpoint for Passenger A's booking
    assert.equal(canPassengerCancelBooking(bookingA, trip1, 'driver_1', now).allowed, false);

    // Releasing seat restores full (0/1) -> available (1/1)
    const afterFullRelease = computeTripStateAfterSeatDelta(trip1, 1);
    assert.deepEqual(afterFullRelease, {
      valid: true,
      nextAvailableSeats: 1,
      nextStatus: 'available',
    });

    // Releasing seat on 4-seat full trip (0/4 -> 1/4) -> partially_reserved
    const trip4 = makeTrip({ id: 'sch_4', totalSeats: 4, availableSeats: 0, status: 'full' });
    assert.deepEqual(computeTripStateAfterSeatDelta(trip4, 1), {
      valid: true,
      nextAvailableSeats: 1,
      nextStatus: 'partially_reserved',
    });

    // Repeat cancel on already-cancelled booking is blocked cleanly
    const cancelledBooking = { ...bookingA, status: 'cancelled' as const };
    const repeatCheck = canPassengerCancelBooking(cancelledBooking, trip1, 'pax_a', now);
    assert.equal(repeatCheck.allowed, false);
    assert.match(repeatCheck.reason || '', /já foi cancelada/i);
  });

  it('deletes expired trips >24h after departure even if marked expired late with shifted historyExpiresAt (screenshot regression)', () => {
    const now = new Date(2026, 11, 4, 11, 53, 0, 0).getTime(); // 04/12/2026 11:53
    const depDec02 = new Date(2026, 11, 2, 7, 0, 0, 0).getTime(); // 02/12/2026 07:00 (> 52h ago)
    const depDec04 = new Date(2026, 11, 4, 6, 0, 0, 0).getTime(); // 04/12/2026 06:00 (~6h ago, < 24h)
    const depDec05 = new Date(2026, 11, 5, 7, 0, 0, 0).getTime(); // 05/12/2026 07:00

    assert.equal(
      computeTripExpirationHistoryMs(depDec02, now),
      depDec02 + SCHEDULED_HISTORY_RETENTION_MS
    );

    // Stuck trip from 02/12 whose historyExpiresAt was erroneously set to 05/12 when marked expired late
    const stuckExpiredTrip = makeTrip({
      id: 'sch_dec02',
      status: 'expired',
      departureDate: '2026-12-02',
      departureTime: '07:00',
      departureTimestamp: depDec02,
      availableSeats: 3,
      totalSeats: 4,
      historyExpiresAt: new Date(now + SCHEDULED_HISTORY_RETENTION_MS).toISOString(),
    });
    assert.equal(isScheduledTripHistoryStaleRepairNeeded(stuckExpiredTrip), true);
    assert.equal(
      resolveScheduledTripCleanupAtMs(stuckExpiredTrip, now),
      depDec02 + SCHEDULED_HISTORY_RETENTION_MS
    );
    assert.equal(isScheduledTripEligibleFor24hDeletion(stuckExpiredTrip, [], now), true);

    // Recent expired trip from 04/12 06:00 (< 24h) -> MUST remain until 05/12 06:00
    const recentExpiredTrip = makeTrip({
      id: 'sch_dec04',
      status: 'expired',
      departureDate: '2026-12-04',
      departureTime: '06:00',
      departureTimestamp: depDec04,
      availableSeats: 3,
      totalSeats: 4,
      historyExpiresAt: new Date(computeTripExpirationHistoryMs(depDec04, now)).toISOString(),
      ttlDeleteAt: new Date(computeTripExpirationHistoryMs(depDec04, now)).toISOString(),
    });
    assert.equal(isScheduledTripHistoryStaleRepairNeeded(recentExpiredTrip), false);
    assert.equal(isScheduledTripEligibleFor24hDeletion(recentExpiredTrip, [], now), false);

    // Recently cancelled trip for 05/12 -> MUST remain for 24h after cancellation
    const recentCancelledTrip = makeTrip({
      id: 'sch_dec05_can',
      status: 'cancelled',
      departureDate: '2026-12-05',
      departureTime: '07:00',
      departureTimestamp: depDec05,
      cancelledAt: new Date(now - 2 * 3_600_000).toISOString(),
      historyExpiresAt: new Date(now + 22 * 3_600_000).toISOString(),
      ttlDeleteAt: new Date(now + 22 * 3_600_000).toISOString(),
    });

    // Expired trip booking left 'confirmed' at departure time MUST also cascade delete with parent trip
    const staleConfirmedBooking = makeBooking({
      id: 'bkg_sch_dec02_pax_1',
      tripId: 'sch_dec02',
      status: 'confirmed',
    });
    const recentBooking = makeBooking({
      id: 'bkg_sch_dec04_pax_1',
      tripId: 'sch_dec04',
      status: 'confirmed',
    });

    const partition = partitionScheduledDataFor24hCleanup({
      trips: [stuckExpiredTrip, recentExpiredTrip, recentCancelledTrip],
      bookings: [staleConfirmedBooking, recentBooking],
      chats: [],
      messages: [],
      nowMs: now,
    });

    assert.deepEqual(
      partition.tripsToDelete.map((t) => t.id),
      ['sch_dec02']
    );
    assert.deepEqual(
      partition.bookingsToDelete.map((b) => b.id),
      ['bkg_sch_dec02_pax_1']
    );
    assert.deepEqual(
      partition.keptTrips.map((t) => t.id),
      ['sch_dec04', 'sch_dec05_can']
    );
    assert.deepEqual(
      partition.keptBookings.map((b) => b.id),
      ['bkg_sch_dec04_pax_1']
    );
  });

  it('starts all scheduled trip creation form fields completely empty (including vehicleType) and rejects incomplete required fields', () => {
    const empty = createEmptyScheduledTripFormValues();
    assert.deepEqual(empty, {
      vehicleType: '',
      originCity: '',
      destinationCity: '',
      departureDate: '',
      departureTime: '',
      totalSeats: '',
      pricePerSeat: '',
      departureLocation: '',
      description: '',
      additionalInfo: '',
    });

    const now = Date.now();
    const emptySubmit = validateScheduledTripInput({
      driverId: 'driver_1',
      existingDriverTrips: [],
      originCity: empty.originCity,
      destinationCity: empty.destinationCity,
      departureDate: empty.departureDate,
      departureTime: empty.departureTime,
      totalSeats: NaN,
      pricePerSeat: NaN,
      departureLocation: empty.departureLocation,
      nowMs: now,
    });
    assert.equal(emptySubmit.valid, false);

    // Missing each individual required field must also fail validation
    const future = makeLocalDateAndTime(now + 24 * 60 * 60 * 1000);
    const missingVehicle = validateScheduledTripInput({
      driverId: 'driver_1',
      existingDriverTrips: [],
      originCity: 'Pirapemas - MA',
      destinationCity: 'São Luís - MA',
      departureDate: future.date,
      departureTime: future.time,
      totalSeats: 4,
      pricePerSeat: 80,
      departureLocation: 'Praça da Matriz',
      vehicleType: '',
      requireVehicleSelection: true,
      nowMs: now,
    });
    assert.equal(missingVehicle.valid, false);
    assert.match(missingVehicle.error || '', /tipo de veículo/i);

    const zeroAvailable = validateScheduledTripInput({
      driverId: 'driver_1',
      existingDriverTrips: [],
      originCity: 'Pirapemas - MA',
      destinationCity: 'São Luís - MA',
      departureDate: future.date,
      departureTime: future.time,
      totalSeats: 4,
      availableSeats: 0,
      pricePerSeat: 80,
      departureLocation: 'Praça da Matriz',
      vehicleType: 'car',
      requireVehicleSelection: true,
      nowMs: now,
    });
    assert.equal(zeroAvailable.valid, false);

    const missingDest = validateScheduledTripInput({
      driverId: 'driver_1',
      existingDriverTrips: [],
      originCity: 'Pirapemas - MA',
      destinationCity: '',
      departureDate: future.date,
      departureTime: future.time,
      totalSeats: 4,
      pricePerSeat: 80,
      departureLocation: 'Praça da Matriz',
      nowMs: now,
    });
    assert.equal(missingDest.valid, false);

    const missingDate = validateScheduledTripInput({
      driverId: 'driver_1',
      existingDriverTrips: [],
      originCity: 'Pirapemas - MA',
      destinationCity: 'São Luís - MA',
      departureDate: '',
      departureTime: future.time,
      totalSeats: 4,
      pricePerSeat: 80,
      departureLocation: 'Praça da Matriz',
      nowMs: now,
    });
    assert.equal(missingDate.valid, false);

    const missingTime = validateScheduledTripInput({
      driverId: 'driver_1',
      existingDriverTrips: [],
      originCity: 'Pirapemas - MA',
      destinationCity: 'São Luís - MA',
      departureDate: future.date,
      departureTime: '',
      totalSeats: 4,
      pricePerSeat: 80,
      departureLocation: 'Praça da Matriz',
      nowMs: now,
    });
    assert.equal(missingTime.valid, false);

    const missingSeats = validateScheduledTripInput({
      driverId: 'driver_1',
      existingDriverTrips: [],
      originCity: 'Pirapemas - MA',
      destinationCity: 'São Luís - MA',
      departureDate: future.date,
      departureTime: future.time,
      totalSeats: NaN,
      pricePerSeat: 80,
      departureLocation: 'Praça da Matriz',
      nowMs: now,
    });
    assert.equal(missingSeats.valid, false);

    const missingPrice = validateScheduledTripInput({
      driverId: 'driver_1',
      existingDriverTrips: [],
      originCity: 'Pirapemas - MA',
      destinationCity: 'São Luís - MA',
      departureDate: future.date,
      departureTime: future.time,
      totalSeats: 4,
      pricePerSeat: NaN,
      departureLocation: 'Praça da Matriz',
      nowMs: now,
    });
    assert.equal(missingPrice.valid, false);

    const missingLocation = validateScheduledTripInput({
      driverId: 'driver_1',
      existingDriverTrips: [],
      originCity: 'Pirapemas - MA',
      destinationCity: 'São Luís - MA',
      departureDate: future.date,
      departureTime: future.time,
      totalSeats: 4,
      pricePerSeat: 80,
      departureLocation: '',
      nowMs: now,
    });
    assert.equal(missingLocation.valid, false);
  });

  it('derives available vs partially_reserved status accurately when driver blocks seats without passenger bookings', () => {
    const now = Date.now();
    const vanStatuses = {
      '1': 'blocked' as const,
      '2': 'blocked' as const,
      '3': 'available' as const,
      '4': 'available' as const,
      '5': 'blocked' as const,
      '6': 'available' as const,
      '7': 'available' as const,
      '8': 'available' as const,
      '9': 'available' as const,
      '10': 'available' as const,
      '11': 'available' as const,
      '12': 'blocked' as const,
      '13': 'available' as const,
      '14': 'available' as const,
      '15': 'blocked' as const,
    };

    const tripWithBlocksOnly = makeTrip({
      vehicleType: 'van',
      totalSeats: 15,
      availableSeats: 10,
      seatStatuses: vanStatuses,
      status: 'available',
    });

    // No passenger bookings yet -> status stays 'available', NOT 'partially_reserved'
    assert.equal(resolveEffectiveScheduledTripStatus(tripWithBlocksOnly, now), 'available');

    // Passenger books 2 seats -> seatStatuses gains reserved -> becomes 'partially_reserved'
    const afterBookStatuses = { ...vanStatuses, '3': 'reserved' as const, '4': 'reserved' as const };
    const afterBook = computeTripStateAfterSeatDelta(
      { ...tripWithBlocksOnly, seatStatuses: afterBookStatuses },
      -2,
      afterBookStatuses
    );
    assert.deepEqual(afterBook, {
      valid: true,
      nextAvailableSeats: 8,
      nextStatus: 'partially_reserved',
    });

    // Passenger cancels those 2 seats -> returns to 10 availableSeats and 'available' (with 5 still blocked!)
    const afterCancel = computeTripStateAfterSeatDelta(
      { totalSeats: 15, availableSeats: 8, seatStatuses: afterBookStatuses },
      2,
      vanStatuses
    );
    assert.deepEqual(afterCancel, {
      valid: true,
      nextAvailableSeats: 10,
      nextStatus: 'available',
    });
  });

  it('enforces exact America/Fortaleza (UTC-3) departure cut-off at 07:59:59 vs 08:00:00 and preserves completed/cancelled immutability', () => {
    const depTs = parseDepartureDateTimeMs('2026-12-10', '08:00')!;
    // 08:00 Fortaleza == 11:00 UTC
    assert.equal(depTs, Date.UTC(2026, 11, 10, 11, 0, 0, 0));

    const oneSecondBefore = Date.UTC(2026, 11, 10, 10, 59, 59, 0); // 07:59:59 Fortaleza
    const exactDeparture = Date.UTC(2026, 11, 10, 11, 0, 0, 0); // 08:00:00 Fortaleza

    const trip = makeTrip({
      id: 'sch_fortaleza',
      departureDate: '2026-12-10',
      departureTime: '08:00',
      departureTimestamp: depTs,
      status: 'partially_reserved',
      availableSeats: 2,
    });

    assert.equal(toLocalDateInputValue(oneSecondBefore), '2026-12-10');
    assert.equal(formatFortalezaDateTimeBR(exactDeparture), '10/12/2026 às 08:00');

    // At 07:59:59 -> still PUBLICADA, booking allowed
    assert.equal(isScheduledTripReservationsClosed(trip, oneSecondBefore), false);
    assert.equal(resolveEffectiveScheduledTripStatus(trip, oneSecondBefore), 'partially_reserved');
    assert.equal(
      validateBookingEligibility({
        trip,
        callerUid: 'pax_99',
        pickupAddress: 'Rua Principal, 50',
        nowMs: oneSecondBefore,
      }).allowed,
      true
    );

    // At 08:00:00 -> RESERVAS ENCERRADAS + EM ANDAMENTO automatically, booking strictly blocked
    assert.equal(isScheduledTripReservationsClosed(trip, exactDeparture), true);
    assert.equal(resolveEffectiveScheduledTripStatus(trip, exactDeparture), 'in_progress');
    assert.equal(getScheduledTripDisplayBadge(trip, exactDeparture).primaryLabel, 'EM ANDAMENTO');
    assert.equal(getScheduledTripDisplayBadge(trip, exactDeparture).isReservationsClosed, true);
    assert.equal(
      validateBookingEligibility({
        trip,
        callerUid: 'pax_99',
        pickupAddress: 'Rua Principal, 50',
        nowMs: exactDeparture,
      }).allowed,
      false
    );

    // Terminal states NEVER reactivate back into in_progress
    assert.equal(
      resolveEffectiveScheduledTripStatus({ ...trip, status: 'completed' }, exactDeparture + 60_000),
      'completed'
    );
    assert.equal(
      resolveEffectiveScheduledTripStatus({ ...trip, status: 'cancelled' }, exactDeparture + 60_000),
      'cancelled'
    );

    // Mandatory text constants present cleanly
    assert.match(MANDATORY_BOOKING_CUTOFF_NOTICE, /somente até o horário de partida/);
    assert.match(DRIVER_COMPLETE_TRIP_CONFIRM_TEXT, /percurso já foi concluído/);
  });

  it('sorts trips chronologically (closest today first) and groups driver MINHAS VIAGENS into clear sections', () => {
    // 2026-12-10 09:30 Fortaleza
    const nowMs = Date.UTC(2026, 11, 10, 12, 30, 0, 0);

    const todayEarlyInProgress = makeTrip({
      id: 't_in_prog',
      departureDate: '2026-12-10',
      departureTime: '08:00',
      departureTimestamp: parseDepartureDateTimeMs('2026-12-10', '08:00')!,
      status: 'available', // past departure -> auto in_progress
    });
    const todaySoon = makeTrip({
      id: 't_today_10',
      departureDate: '2026-12-10',
      departureTime: '10:00',
      departureTimestamp: parseDepartureDateTimeMs('2026-12-10', '10:00')!,
      status: 'available',
    });
    const todayLater = makeTrip({
      id: 't_today_16',
      departureDate: '2026-12-10',
      departureTime: '16:00',
      departureTimestamp: parseDepartureDateTimeMs('2026-12-10', '16:00')!,
      status: 'partially_reserved',
    });
    const tomorrow = makeTrip({
      id: 't_tomorrow',
      departureDate: '2026-12-11',
      departureTime: '07:00',
      departureTimestamp: parseDepartureDateTimeMs('2026-12-11', '07:00')!,
      status: 'available',
    });
    const futureDay = makeTrip({
      id: 't_future',
      departureDate: '2026-12-14',
      departureTime: '14:00',
      departureTimestamp: parseDepartureDateTimeMs('2026-12-14', '14:00')!,
      status: 'available',
    });
    const finished = makeTrip({
      id: 't_done',
      departureDate: '2026-12-10',
      departureTime: '06:00',
      departureTimestamp: parseDepartureDateTimeMs('2026-12-10', '06:00')!,
      status: 'completed',
      completedAt: new Date(nowMs - 60_000).toISOString(),
    });
    const cancelled = makeTrip({
      id: 't_cancel',
      departureDate: '2026-12-11',
      departureTime: '09:00',
      departureTimestamp: parseDepartureDateTimeMs('2026-12-11', '09:00')!,
      status: 'cancelled',
      cancelledAt: new Date(nowMs - 120_000).toISOString(),
    });

    const publicSorted = filterPublicScheduledTrips(
      [futureDay, todayLater, tomorrow, todaySoon, todayEarlyInProgress, finished, cancelled],
      {},
      nowMs
    );
    assert.deepEqual(
      publicSorted.map((t) => t.id),
      ['t_today_10', 't_today_16', 't_tomorrow', 't_future']
    );

    const sections = groupDriverScheduledTripsIntoSections(
      [futureDay, cancelled, todayLater, finished, tomorrow, todayEarlyInProgress, todaySoon],
      nowMs
    );
    assert.deepEqual(sections.hoje.map((t) => t.id), ['t_today_10', 't_today_16']);
    assert.deepEqual(sections.proximas.map((t) => t.id), ['t_tomorrow', 't_future']);
    assert.deepEqual(sections.emAndamento.map((t) => t.id), ['t_in_prog']);
    assert.deepEqual(sections.finalizadas.map((t) => t.id), ['t_done']);
    assert.deepEqual(sections.canceladas.map((t) => t.id), ['t_cancel']);

    // Manual finalization permission checks
    assert.equal(canDriverFinalizeScheduledTrip(todaySoon, 'driver_1', nowMs), true); // departure day
    assert.equal(canDriverFinalizeScheduledTrip(todayEarlyInProgress, 'driver_1', nowMs), true); // in_progress
    assert.equal(canDriverFinalizeScheduledTrip(tomorrow, 'driver_1', nowMs), false); // future day not started
    assert.equal(canDriverFinalizeScheduledTrip(finished, 'driver_1', nowMs), false); // already completed
    assert.equal(canDriverFinalizeScheduledTrip(todaySoon, 'other_driver', nowMs), false);

    // Chronological helper directly
    assert.deepEqual(
      sortScheduledTripsChronologically([futureDay, todaySoon, tomorrow], nowMs).map((t) => t.id),
      ['t_today_10', 't_tomorrow', 't_future']
    );
  });
});


