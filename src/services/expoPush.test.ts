import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANDROID_PUSH_CHANNEL_ID,
  buildExpoPushMessages,
  isValidExpoPushToken,
  parseExpoPushTickets,
} from './expoPush';

test('isValidExpoPushToken validates real Expo token formats and rejects invalid strings', () => {
  assert.equal(isValidExpoPushToken('ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]'), true);
  assert.equal(isValidExpoPushToken('ExpoPushToken[abc123_DEF-456]'), true);
  assert.equal(isValidExpoPushToken('web-local-token-123'), false);
  assert.equal(isValidExpoPushToken('ExponentPushToken[]'), false);
  assert.equal(isValidExpoPushToken(''), false);
});

test('buildExpoPushMessages deduplicates tokens, filters invalid ones, and sets Android channel', () => {
  const messages = buildExpoPushMessages(
    [
      'ExponentPushToken[abc123456789]',
      'ExponentPushToken[abc123456789]',
      'invalid-browser-token',
      'ExpoPushToken[xyz987654321]',
    ],
    {
      title: 'Motorista aceitou a corrida',
      body: 'Carlos Eduardo está a caminho em Pirapemas - MA.',
      data: { rideId: 'ride_123', status: 'accepted', ignored: undefined },
    }
  );

  assert.equal(messages.length, 2);
  assert.equal(messages[0].channelId, ANDROID_PUSH_CHANNEL_ID);
  assert.equal(messages[0].priority, 'high');
  assert.equal(messages[0].sound, 'default');
  assert.deepEqual(messages[0].data, { rideId: 'ride_123', status: 'accepted' });
});

test('parseExpoPushTickets summarizes ok, errors, and DeviceNotRegistered tokens', () => {
  const tokens = [
    'ExponentPushToken[good_token_01]',
    'ExponentPushToken[dead_token_02]',
  ];
  const summary = parseExpoPushTickets(tokens, {
    data: [
      { status: 'ok', id: 'ticket-1' },
      {
        status: 'error',
        message: 'The device is no longer registered.',
        details: { error: 'DeviceNotRegistered' },
      },
    ],
  });

  assert.equal(summary.sent, 1);
  assert.equal(summary.failed, 1);
  assert.deepEqual(summary.invalidTokens, ['ExponentPushToken[dead_token_02]']);
  assert.equal(summary.details[0].id, 'ticket-1');
});
