import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearSensitiveLocalCaches,
  evaluateOneSignalPushAuthPolicy,
  formatDisplayFirstNameInitial,
  maskPhoneBR,
  sanitizeSafeImageUrl,
  SENSITIVE_LOCAL_CACHE_KEYS,
  shouldExposeDriverPixKeyOnRide,
} from './securityPrivacy.ts';

test('sanitizeSafeImageUrl allows HTTPS and safe relative paths while rejecting dangerous schemes', () => {
  assert.equal(
    sanitizeSafeImageUrl('https://lh3.googleusercontent.com/avatar.jpg'),
    'https://lh3.googleusercontent.com/avatar.jpg'
  );
  assert.equal(sanitizeSafeImageUrl('/piramobi-icon.png'), '/piramobi-icon.png');
  assert.equal(sanitizeSafeImageUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeSafeImageUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(sanitizeSafeImageUrl('http://insecure.example.com/pic.png'), '');
  assert.equal(sanitizeSafeImageUrl('//evil.example.com/pic.png'), '');
});

test('maskPhoneBR and formatDisplayFirstNameInitial protect PII without breaking readability', () => {
  assert.equal(maskPhoneBR('(98) 98412-3456'), '(98) •••••-3456');
  assert.equal(maskPhoneBR('98999991234'), '(98) •••••-1234');
  assert.equal(formatDisplayFirstNameInitial('Maria Silva Santos'), 'Maria S.');
  assert.equal(formatDisplayFirstNameInitial('Carlos'), 'Carlos');
  assert.equal(formatDisplayFirstNameInitial(''), 'Passageiro');
});

test('shouldExposeDriverPixKeyOnRide exposes Pix key exclusively on Pix rides', () => {
  assert.equal(shouldExposeDriverPixKeyOnRide('pix'), true);
  assert.equal(shouldExposeDriverPixKeyOnRide('cash'), false);
  assert.equal(shouldExposeDriverPixKeyOnRide(null), false);
});

test('clearSensitiveLocalCaches removes cached routes, geocodes, and offline corridors on logout', () => {
  const store = new Map<string, string>();
  for (const key of SENSITIVE_LOCAL_CACHE_KEYS) {
    store.set(key, '{"secret":"data"}');
  }
  store.set('piramobi_theme', 'dark');

  clearSensitiveLocalCaches({
    removeItem(key) {
      store.delete(key);
    },
  });

  for (const key of SENSITIVE_LOCAL_CACHE_KEYS) {
    assert.equal(store.has(key), false);
  }
  assert.equal(store.get('piramobi_theme'), 'dark');
});

test('evaluateOneSignalPushAuthPolicy enforces Bearer auth on all calls and admin auth on broadcasts/privileged events', () => {
  const broadcastPolicy = evaluateOneSignalPushAuthPolicy({
    eventType: 'broadcast',
    targetAudience: 'all',
  });
  assert.equal(broadcastPolicy.requireUserAuth, true);
  assert.equal(broadcastPolicy.requireAdminAuth, true);

  // Even if eventType is spoofed as 'ride_requested', targeting 'all' requires admin!
  const spoofedAllPolicy = evaluateOneSignalPushAuthPolicy({
    eventType: 'ride_requested',
    targetAudience: 'all',
  });
  assert.equal(spoofedAllPolicy.requireUserAuth, true);
  assert.equal(spoofedAllPolicy.requireAdminAuth, true);

  const driverApprovedPolicy = evaluateOneSignalPushAuthPolicy({
    eventType: 'driver_approved',
    externalUserIds: ['drv_123'],
  });
  assert.equal(driverApprovedPolicy.requireUserAuth, true);
  assert.equal(driverApprovedPolicy.requireAdminAuth, true);

  const rideNotifyDriversPolicy = evaluateOneSignalPushAuthPolicy({
    eventType: 'ride_requested',
    targetAudience: 'online_drivers',
  });
  assert.equal(rideNotifyDriversPolicy.requireUserAuth, true);
  assert.equal(rideNotifyDriversPolicy.requireAdminAuth, false);
});
