import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countUnreadChatMessages,
  isRideChatAvailable,
  MAX_CHAT_MESSAGE_LENGTH,
  sanitizeChatMessageText,
  validateChatMessageText,
} from './rideChat';
import type { RideChatMessage } from '../types';

test('isRideChatAvailable allows chat only when accepted or in progress with assigned driver', () => {
  assert.equal(isRideChatAvailable(null), false);
  assert.equal(
    isRideChatAvailable({ status: 'searching_driver', driverId: undefined }),
    false
  );
  assert.equal(
    isRideChatAvailable({ status: 'accepted', driverId: '' }),
    false
  );
  assert.equal(
    isRideChatAvailable({ status: 'accepted', driverId: 'drv_1' }),
    true
  );
  assert.equal(
    isRideChatAvailable({ status: 'driver_en_route', driverId: 'drv_1' }),
    true
  );
  assert.equal(
    isRideChatAvailable({ status: 'driver_arriving', driverId: 'drv_1' }),
    true
  );
  assert.equal(
    isRideChatAvailable({ status: 'driver_nearby', driverId: 'drv_1' }),
    true
  );
  assert.equal(
    isRideChatAvailable({ status: 'driver_arrived', driverId: 'drv_1' }),
    true
  );
  assert.equal(
    isRideChatAvailable({ status: 'in_progress', driverId: 'drv_1' }),
    true
  );
  assert.equal(
    isRideChatAvailable({ status: 'completed', driverId: 'drv_1' }),
    false
  );
  assert.equal(
    isRideChatAvailable({ status: 'cancelled', driverId: 'drv_1' }),
    false
  );
  assert.equal(
    isRideChatAvailable({ status: 'expired', driverId: 'drv_1' }),
    false
  );
});

test('sanitizeChatMessageText trims whitespace, normalizes spacing, and caps at max length', () => {
  assert.equal(sanitizeChatMessageText('   Olá   motorista!   '), 'Olá motorista!');
  const longInput = 'a'.repeat(MAX_CHAT_MESSAGE_LENGTH + 50);
  assert.equal(sanitizeChatMessageText(longInput).length, MAX_CHAT_MESSAGE_LENGTH);
});

test('validateChatMessageText rejects blank strings and accepts valid messages', () => {
  assert.equal(validateChatMessageText('   \n\n  ').valid, false);
  const ok = validateChatMessageText('Estou no portão azul');
  assert.equal(ok.valid, true);
  assert.equal(ok.sanitized, 'Estou no portão azul');
});

test('countUnreadChatMessages counts only messages from the other participant after lastReadAtMs', () => {
  const baseMs = 1_700_000_000_000;
  const messages: RideChatMessage[] = [
    {
      id: 'm1',
      rideId: 'r1',
      passengerId: 'p1',
      driverId: 'd1',
      senderId: 'd1',
      senderName: 'Carlos',
      senderRole: 'driver',
      text: 'Estou chegando',
      createdAt: new Date(baseMs + 1000).toISOString(),
    },
    {
      id: 'm2',
      rideId: 'r1',
      passengerId: 'p1',
      driverId: 'd1',
      senderId: 'p1',
      senderName: 'Mariana',
      senderRole: 'passenger',
      text: 'Beleza!',
      createdAt: new Date(baseMs + 2000).toISOString(),
    },
    {
      id: 'm3',
      rideId: 'r1',
      passengerId: 'p1',
      driverId: 'd1',
      senderId: 'd1',
      senderName: 'Carlos',
      senderRole: 'driver',
      text: 'Cheguei na esquina',
      createdAt: new Date(baseMs + 3000).toISOString(),
    },
  ];

  assert.equal(countUnreadChatMessages(messages, 'p1', baseMs), 2);
  assert.equal(countUnreadChatMessages(messages, 'p1', baseMs + 1500), 1);
  assert.equal(countUnreadChatMessages(messages, 'p1', baseMs + 5000), 0);
  assert.equal(countUnreadChatMessages(messages, 'd1', baseMs), 1);
});
