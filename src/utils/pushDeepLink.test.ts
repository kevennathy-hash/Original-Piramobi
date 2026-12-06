import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  Ride,
  ScheduledTrip,
  ScheduledTripBooking,
  ScheduledTripChat,
} from '../types';
import {
  buildPushNavigationMetadata,
  clearPendingDeepLink,
  evaluateDeepLinkAccessAndTarget,
  parseDeepLinkFromSearchString,
  parsePushDeepLinkFromEvent,
  persistPendingDeepLink,
  readPendingDeepLink,
  sanitizeInternalTargetPath,
  stripPushDeepLinkSearchParams,
  type StorageLike,
} from './pushDeepLink.ts';

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

const fullHydration = {
  ridesLoaded: true,
  openRidesLoaded: true,
  scheduledTripsLoaded: true,
  scheduledBookingsLoaded: true,
  scheduledChatsLoaded: true,
};

test('buildPushNavigationMetadata maps scheduled booking, trip updates, and chats safely without PII', () => {
  const booked = buildPushNavigationMetadata({
    eventType: 'scheduled_trip_booked',
    tripId: 'sch_10',
    bookingId: 'sch_10__pax1',
    chatId: 'schc_10__pax1',
  });
  assert.equal(booked.screen, 'scheduled_driver_trip_detail');
  assert.equal(booked.userRole, 'driver');
  assert.ok(booked.targetUrl.includes('pm_screen=scheduled_driver_trip_detail'));
  assert.ok(booked.targetUrl.includes('tripId=sch_10'));
  assert.ok(booked.targetUrl.includes('bookingId=sch_10__pax1'));

  const chat = buildPushNavigationMetadata({
    eventType: 'scheduled_trip_chat',
    tripId: 'sch_10',
    bookingId: 'sch_10__pax1',
    chatId: 'schc_10__pax1',
    userRole: 'passenger',
  });
  assert.equal(chat.screen, 'scheduled_chat');
  assert.equal(chat.userRole, 'passenger');

  const rideChat = buildPushNavigationMetadata({
    eventType: 'ride_chat',
    rideId: 'ride_99',
    userRole: 'driver',
  });
  assert.equal(rideChat.screen, 'driver_ride_chat');
  assert.equal(rideChat.userRole, 'driver');
});

test('sanitizeInternalTargetPath rejects external domains and unsafe protocols', () => {
  assert.equal(
    sanitizeInternalTargetPath('https://evil.example.com/?pm_screen=scheduled_chat', [
      'https://original-piramobi.kevennathy.workers.dev/',
    ]),
    undefined
  );
  assert.equal(sanitizeInternalTargetPath('//evil.com/phish'), undefined);
  assert.equal(sanitizeInternalTargetPath('javascript:alert(1)'), undefined);
  assert.equal(
    sanitizeInternalTargetPath(
      'https://original-piramobi.kevennathy.workers.dev/?pm_screen=scheduled_chat&tripId=sch_1',
      ['https://original-piramobi.kevennathy.workers.dev/']
    ),
    '/?pm_screen=scheduled_chat&tripId=sch_1'
  );
});

test('parsePushDeepLinkFromEvent extracts metadata from Median native and OneSignal Web v16 click events', () => {
  const fromMedian = parsePushDeepLinkFromEvent({
    additionalData: {
      eventType: 'scheduled_trip_booked',
      screen: 'scheduled_driver_trip_detail',
      tripId: 'sch_abc',
      bookingId: 'bkg_abc',
      chatId: 'chat_abc',
      userRole: 'driver',
      targetUrl: '/?pm_screen=scheduled_driver_trip_detail&tripId=sch_abc',
    },
  });
  assert.equal(fromMedian?.screen, 'scheduled_driver_trip_detail');
  assert.equal(fromMedian?.tripId, 'sch_abc');
  assert.equal(fromMedian?.bookingId, 'bkg_abc');
  assert.equal(fromMedian?.chatId, 'chat_abc');
  assert.equal(fromMedian?.userRole, 'driver');

  const fromWebV16 = parsePushDeepLinkFromEvent(
    {
      notification: {
        launchURL:
          'https://original-piramobi.kevennathy.workers.dev/?pm_screen=passenger_ride_chat&pm_type=ride_chat&rideId=ride_42&pm_role=passenger',
        additionalData: {
          type: 'ride_chat',
          rideId: 'ride_42',
          userRole: 'passenger',
        },
      },
    },
    ['https://original-piramobi.kevennathy.workers.dev/']
  );
  assert.equal(fromWebV16?.screen, 'passenger_ride_chat');
  assert.equal(fromWebV16?.rideId, 'ride_42');
  assert.equal(fromWebV16?.userRole, 'passenger');
});

test('pending deep link persistence survives login flow and expires cleanly after TTL', () => {
  const storage = makeMemoryStorage();
  const payload = parseDeepLinkFromSearchString(
    '?pm_screen=scheduled_chat&tripId=sch_1&bookingId=b_1&chatId=c_1&pm_role=passenger'
  );
  assert.ok(payload);

  persistPendingDeepLink(payload, storage, 1000);
  const loaded = readPendingDeepLink(storage, 2000);
  assert.equal(loaded?.screen, 'scheduled_chat');
  assert.equal(loaded?.chatId, 'c_1');

  // Expired after > 15 min
  const expired = readPendingDeepLink(storage, 1000 + 16 * 60 * 1000);
  assert.equal(expired, null);

  persistPendingDeepLink(payload, storage, 1000);
  clearPendingDeepLink(storage);
  assert.equal(readPendingDeepLink(storage, 1001), null);
});

test('stripPushDeepLinkSearchParams preserves sandbox mode/role while removing push deep link params', () => {
  const cleaned = stripPushDeepLinkSearchParams(
    '?mode=sandbox&role=driver&pm_screen=scheduled_chat&tripId=sch_1&chatId=c_1'
  );
  assert.equal(cleaned, '/?mode=sandbox&role=driver');
  assert.equal(stripPushDeepLinkSearchParams('?pm_screen=notifications'), '/');
});

test('evaluateDeepLinkAccessAndTarget waits for initial snapshot hydration before flagging missing entities', () => {
  const payload = buildPushNavigationMetadata({
    eventType: 'scheduled_trip_chat',
    tripId: 'sch_1',
    bookingId: 'b_1',
    chatId: 'c_1',
    userRole: 'passenger',
  });

  const waiting = evaluateDeepLinkAccessAndTarget({
    payload,
    uid: 'pax_1',
    activeRole: 'passenger',
    canSwitchMode: false,
    hydration: { ...fullHydration, scheduledChatsLoaded: false },
    rides: [],
    openRides: [],
    scheduledTrips: [],
    scheduledBookings: [],
    scheduledChats: [],
  });
  assert.equal(waiting.status, 'wait_for_hydration');
});

test('evaluateDeepLinkAccessAndTarget handles deleted >24h scheduled trips/chats with friendly fallback', () => {
  const payload = buildPushNavigationMetadata({
    eventType: 'scheduled_trip_chat',
    tripId: 'sch_deleted',
    bookingId: 'b_deleted',
    chatId: 'c_deleted',
    userRole: 'passenger',
  });

  const res = evaluateDeepLinkAccessAndTarget({
    payload,
    uid: 'pax_1',
    activeRole: 'passenger',
    canSwitchMode: false,
    hydration: fullHydration,
    rides: [],
    openRides: [],
    scheduledTrips: [],
    scheduledBookings: [],
    scheduledChats: [],
  });
  assert.equal(res.status, 'ready');
  if (res.status === 'ready') {
    assert.equal(res.passengerTab, 'scheduled');
    assert.equal(res.focusScheduled, undefined);
    assert.ok(res.fallbackNotice?.includes('24 horas'));
  }
});

test('evaluateDeepLinkAccessAndTarget blocks cross-role / unauthorized access and allows admin switching', () => {
  const driverPayload = buildPushNavigationMetadata({
    eventType: 'scheduled_trip_booked',
    tripId: 'sch_1',
    bookingId: 'b_1',
  });

  // Passenger trying to open driver-only notification
  const denied = evaluateDeepLinkAccessAndTarget({
    payload: driverPayload,
    uid: 'pax_1',
    activeRole: 'passenger',
    canSwitchMode: false,
    hydration: fullHydration,
    rides: [],
    openRides: [],
    scheduledTrips: [],
    scheduledBookings: [],
    scheduledChats: [],
  });
  assert.equal(denied.status, 'denied');

  // Admin in passenger view should switch to driver view
  const adminSwitch = evaluateDeepLinkAccessAndTarget({
    payload: driverPayload,
    uid: 'admin_1',
    activeRole: 'passenger',
    canSwitchMode: true,
    hydration: fullHydration,
    rides: [],
    openRides: [],
    scheduledTrips: [],
    scheduledBookings: [],
    scheduledChats: [],
  });
  assert.deepEqual(adminSwitch, { status: 'switch_role', nextRole: 'driver' });

  // Different driver trying to open another driver's trip
  const trip: ScheduledTrip = {
    id: 'sch_1',
    driverId: 'drv_real',
    driverName: 'Carlos',
    vehicleType: 'car',
    originCity: 'Pirapemas - MA',
    destinationCity: 'São Luís - MA',
    departureDate: '2026-12-10',
    departureTime: '06:00',
    departureTimestamp: Date.now() + 86400000,
    departureLocation: 'Praça',
    pricePerSeat: 70,
    totalSeats: 4,
    availableSeats: 3,
    status: 'partially_reserved',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const wrongDriver = evaluateDeepLinkAccessAndTarget({
    payload: driverPayload,
    uid: 'drv_other',
    activeRole: 'driver',
    canSwitchMode: false,
    hydration: fullHydration,
    rides: [],
    openRides: [],
    scheduledTrips: [trip],
    scheduledBookings: [],
    scheduledChats: [],
  });
  assert.equal(wrongDriver.status, 'denied');

  const ownerDriver = evaluateDeepLinkAccessAndTarget({
    payload: driverPayload,
    uid: 'drv_real',
    activeRole: 'driver',
    canSwitchMode: false,
    hydration: fullHydration,
    rides: [],
    openRides: [],
    scheduledTrips: [trip],
    scheduledBookings: [],
    scheduledChats: [],
  });
  assert.equal(ownerDriver.status, 'ready');
  if (ownerDriver.status === 'ready') {
    assert.equal(ownerDriver.driverTab, 'scheduled');
    assert.equal(ownerDriver.focusScheduled?.tripId, 'sch_1');
  }
});

test('evaluateDeepLinkAccessAndTarget opens active ride chat and rejects unauthorized ride chat', () => {
  const activeRide: Ride = {
    id: 'ride_active',
    passengerId: 'pax_1',
    passengerName: 'Ana',
    driverId: 'drv_1',
    driverName: 'Carlos',
    origin: { lat: -3.72, lng: -44.22, address: 'Centro' },
    destination: { lat: -3.73, lng: -44.21, address: 'Rodoviária' },
    distanceKm: 2,
    estimatedPrice: 12,
    paymentMethod: 'pix',
    paymentStatus: 'pending',
    status: 'accepted',
    createdAt: new Date().toISOString(),
  };

  const payload = buildPushNavigationMetadata({
    eventType: 'ride_chat',
    rideId: 'ride_active',
    userRole: 'passenger',
  });

  const allowed = evaluateDeepLinkAccessAndTarget({
    payload,
    uid: 'pax_1',
    activeRole: 'passenger',
    canSwitchMode: false,
    hydration: fullHydration,
    rides: [activeRide],
    openRides: [],
    scheduledTrips: [],
    scheduledBookings: [],
    scheduledChats: [],
  });
  assert.deepEqual(allowed, {
    status: 'ready',
    passengerTab: 'home',
    driverTab: undefined,
    focusRideChatRideId: 'ride_active',
  });

  const forbidden = evaluateDeepLinkAccessAndTarget({
    payload,
    uid: 'pax_intruder',
    activeRole: 'passenger',
    canSwitchMode: false,
    hydration: fullHydration,
    rides: [activeRide],
    openRides: [],
    scheduledTrips: [],
    scheduledBookings: [],
    scheduledChats: [],
  });
  assert.equal(forbidden.status, 'denied');
});

test('evaluateDeepLinkAccessAndTarget resolves scheduled chat & booking for owner', () => {
  const chat: ScheduledTripChat = {
    id: 'schc_1',
    tripId: 'sch_1',
    bookingId: 'bkg_1',
    driverId: 'drv_1',
    driverName: 'Carlos',
    passengerId: 'pax_1',
    passengerName: 'Ana',
    tripOriginCity: 'Pirapemas - MA',
    tripDestinationCity: 'São Luís - MA',
    tripDepartureDate: '2026-12-10',
    tripDepartureTime: '06:00',
    status: 'active',
    unreadByDriver: 1,
    unreadByPassenger: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const booking: ScheduledTripBooking = {
    id: 'bkg_1',
    tripId: 'sch_1',
    driverId: 'drv_1',
    passengerId: 'pax_1',
    passengerName: 'Ana',
    pickupAddress: 'Rua Principal, 10',
    seatsReserved: 1,
    pricePerSeat: 70,
    tripOriginCity: 'Pirapemas - MA',
    tripDestinationCity: 'São Luís - MA',
    tripDepartureDate: '2026-12-10',
    tripDepartureTime: '06:00',
    tripDepartureTimestamp: Date.now() + 86400000,
    tripDepartureLocation: 'Praça',
    driverName: 'Carlos',
    status: 'confirmed',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const chatPayload = buildPushNavigationMetadata({
    eventType: 'scheduled_trip_chat',
    tripId: 'sch_1',
    bookingId: 'bkg_1',
    chatId: 'schc_1',
    userRole: 'driver',
  });

  const chatResult = evaluateDeepLinkAccessAndTarget({
    payload: chatPayload,
    uid: 'drv_1',
    activeRole: 'driver',
    canSwitchMode: false,
    hydration: fullHydration,
    rides: [],
    openRides: [],
    scheduledTrips: [],
    scheduledBookings: [booking],
    scheduledChats: [chat],
  });
  assert.equal(chatResult.status, 'ready');
  if (chatResult.status === 'ready') {
    assert.equal(chatResult.driverTab, 'scheduled');
    assert.deepEqual(chatResult.focusScheduled, {
      tripId: 'sch_1',
      bookingId: 'bkg_1',
      chatId: 'schc_1',
    });
  }
});
