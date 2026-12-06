import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractMedianOneSignalId,
  isMedianApp,
  openExternalUrl,
  registerMedianPushOpenHandlers,
} from './medianBridge.ts';

test('isMedianApp detects Median and GoNative user agents accurately', () => {
  assert.equal(isMedianApp('Mozilla/5.0 (Linux; Android 14) Median/1.0'), true);
  assert.equal(isMedianApp('Mozilla/5.0 (Linux; Android 14) GoNative/2.0'), true);
  assert.equal(isMedianApp('Mozilla/5.0 (Linux; Android 14) Chrome/126.0'), false);
});

test('extractMedianOneSignalId handles v5 subscription and legacy player IDs', () => {
  assert.equal(
    extractMedianOneSignalId({ subscription: { id: 'sub-1234567890' } }),
    'sub-1234567890'
  );
  assert.equal(
    extractMedianOneSignalId({ oneSignalUserId: 'player-abcdef1234' }),
    'player-abcdef1234'
  );
  assert.equal(extractMedianOneSignalId({ oneSignalUserId: 'short' }), null);
  assert.equal(extractMedianOneSignalId(null), null);
});

test('openExternalUrl rejects non-http(s) URLs safely', () => {
  assert.equal(openExternalUrl('javascript:alert(1)'), false);
  assert.equal(openExternalUrl(''), false);
});

test('registerMedianPushOpenHandlers buffers early cold-start push clicks until subscriber attaches', () => {
  const originalWindow = (globalThis as Record<string, unknown>).window;
  const mockWindow: Record<string, unknown> = {};
  (globalThis as Record<string, unknown>).window = mockWindow;

  try {
    registerMedianPushOpenHandlers();
    const hook = mockWindow.median_onesignal_push_opened as (p: Record<string, unknown>) => void;
    assert.equal(typeof hook, 'function');

    // Simulate cold start callback before React attaches listener
    hook({ additionalData: { eventType: 'scheduled_trip_booked', tripId: 'sch_cold' } });

    const received: Record<string, unknown>[] = [];
    const unsubscribe = registerMedianPushOpenHandlers((payload) => {
      received.push(payload);
    });

    assert.equal(received.length, 1);
    assert.equal(
      (received[0].additionalData as Record<string, unknown>).tripId,
      'sch_cold'
    );
    unsubscribe();
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = originalWindow;
    }
  }
});
