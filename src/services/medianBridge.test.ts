import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractMedianOneSignalId,
  isMedianApp,
  openExternalUrl,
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
