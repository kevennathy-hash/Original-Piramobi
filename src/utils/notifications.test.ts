import test from 'node:test';
import assert from 'node:assert/strict';
import type { AppNotification } from '../types';
import {
  formatBellBadgeCount,
  getBellSummaryNotifications,
  getUnreadNotificationCount,
  isImportantNotification,
  sortNotificationsForDisplay,
} from './notifications';

function makeNotif(
  overrides: Partial<AppNotification> & { id: string; type: AppNotification['type'] }
): AppNotification {
  return {
    userId: 'u1',
    title: 'Aviso',
    body: 'Corpo',
    read: false,
    createdAt: '2026-11-23T10:00:00.000Z',
    ...overrides,
  };
}

test('formatBellBadgeCount formats zero, regular numbers, and 99+ overflow', () => {
  assert.equal(formatBellBadgeCount(0), '');
  assert.equal(formatBellBadgeCount(-2), '');
  assert.equal(formatBellBadgeCount(1), '1');
  assert.equal(formatBellBadgeCount(99), '99');
  assert.equal(formatBellBadgeCount(100), '99+');
});

test('getUnreadNotificationCount counts unread records accurately', () => {
  const list = [
    makeNotif({ id: '1', type: 'driver_approved', read: false }),
    makeNotif({ id: '2', type: 'ride_completed', read: true }),
    makeNotif({ id: '3', type: 'admin_broadcast', read: false }),
  ];
  assert.equal(getUnreadNotificationCount(list), 2);
});

test('isImportantNotification identifies critical operational, approval, and admin alerts', () => {
  assert.equal(isImportantNotification({ type: 'driver_approved' }), true);
  assert.equal(isImportantNotification({ type: 'ride_accepted' }), true);
  assert.equal(isImportantNotification({ type: 'driver_arrived' }), true);
  assert.equal(isImportantNotification({ type: 'admin_broadcast' }), true);
  assert.equal(isImportantNotification({ type: 'commission_confirmed' }), true);
  assert.equal(isImportantNotification({ type: 'system' }), false);
  assert.equal(isImportantNotification({ type: 'ride_completed' }), false);
});

test('sortNotificationsForDisplay places unread important alerts first, then newest', () => {
  const list = [
    makeNotif({
      id: 'read_old',
      type: 'ride_completed',
      read: true,
      createdAt: '2026-11-23T12:00:00.000Z',
    }),
    makeNotif({
      id: 'unread_sys',
      type: 'system',
      read: false,
      createdAt: '2026-11-23T11:30:00.000Z',
    }),
    makeNotif({
      id: 'unread_imp',
      type: 'driver_arrived',
      read: false,
      createdAt: '2026-11-23T11:00:00.000Z',
    }),
  ];
  const sorted = sortNotificationsForDisplay(list);
  assert.deepEqual(
    sorted.map((n) => n.id),
    ['unread_imp', 'unread_sys', 'read_old']
  );

  const summary = getBellSummaryNotifications(list, 2);
  assert.deepEqual(
    summary.map((n) => n.id),
    ['unread_imp', 'unread_sys']
  );
});
