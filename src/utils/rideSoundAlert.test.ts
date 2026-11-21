import test from 'node:test';
import assert from 'node:assert/strict';
import { getActiveAlertRideIds, shouldPlayRideAlertLoop } from './rideSoundAlert';

test('shouldPlayRideAlertLoop plays only when driver is online, free, unmuted, and has unmuted open rides', () => {
  assert.equal(
    shouldPlayRideAlertLoop({
      isDriverOnline: true,
      hasActiveRide: false,
      openRides: [{ id: 'r1' }, { id: 'r2' }],
      mutedRideIds: [],
      globalMuted: false,
    }),
    true
  );

  // Offline stops alert
  assert.equal(
    shouldPlayRideAlertLoop({
      isDriverOnline: false,
      hasActiveRide: false,
      openRides: [{ id: 'r1' }],
      mutedRideIds: [],
      globalMuted: false,
    }),
    false
  );

  // Active ride accepted stops alert
  assert.equal(
    shouldPlayRideAlertLoop({
      isDriverOnline: true,
      hasActiveRide: true,
      openRides: [{ id: 'r1' }],
      mutedRideIds: [],
      globalMuted: false,
    }),
    false
  );

  // Global mute silences alert
  assert.equal(
    shouldPlayRideAlertLoop({
      isDriverOnline: true,
      hasActiveRide: false,
      openRides: [{ id: 'r1' }],
      mutedRideIds: [],
      globalMuted: true,
    }),
    false
  );
});

test('getActiveAlertRideIds stops alerting muted rides but resumes when a new ride arrives', () => {
  const mutedOnly = getActiveAlertRideIds({
    isDriverOnline: true,
    hasActiveRide: false,
    openRides: [{ id: 'r1' }],
    mutedRideIds: ['r1'],
    globalMuted: false,
  });
  assert.deepEqual(mutedOnly, []);

  const newRideArrived = getActiveAlertRideIds({
    isDriverOnline: true,
    hasActiveRide: false,
    openRides: [{ id: 'r1' }, { id: 'r2' }],
    mutedRideIds: ['r1'],
    globalMuted: false,
  });
  assert.deepEqual(newRideArrived, ['r2']);
});
