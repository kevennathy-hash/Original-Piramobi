import type { AppNotification } from '../types';

const IMPORTANT_NOTIFICATION_TYPES = new Set<AppNotification['type']>([
  'ride_requested',
  'ride_accepted',
  'driver_en_route',
  'driver_arriving',
  'driver_nearby',
  'driver_arrived',
  'ride_started',
  'ride_cancelled',
  'driver_approved',
  'driver_rejected',
  'driver_correction',
  'moderation_notice',
  'admin_broadcast',
  'commission_confirmed',
  'scheduled_trip_booked',
  'scheduled_trip_booking_cancelled',
  'scheduled_trip_cancelled',
  'scheduled_trip_started',
  'scheduled_trip_chat',
]);

export function isImportantNotification(notification: Pick<AppNotification, 'type'>): boolean {
  return IMPORTANT_NOTIFICATION_TYPES.has(notification.type);
}

export function getUnreadNotificationCount(
  notifications: Pick<AppNotification, 'read'>[]
): number {
  let count = 0;
  for (const item of notifications) {
    if (!item.read) count += 1;
  }
  return count;
}

export function formatBellBadgeCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '';
  if (count > 99) return '99+';
  return String(Math.floor(count));
}

export function sortNotificationsForDisplay(
  notifications: AppNotification[]
): AppNotification[] {
  return [...notifications].sort((a, b) => {
    if (a.read !== b.read) {
      return a.read ? 1 : -1;
    }
    const aImportant = isImportantNotification(a) ? 1 : 0;
    const bImportant = isImportantNotification(b) ? 1 : 0;
    if (aImportant !== bImportant) {
      return bImportant - aImportant;
    }
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

export function getBellSummaryNotifications(
  notifications: AppNotification[],
  limit = 6
): AppNotification[] {
  const sorted = sortNotificationsForDisplay(notifications);
  const unreadOrImportant = sorted.filter((n) => !n.read || isImportantNotification(n));
  return (unreadOrImportant.length > 0 ? unreadOrImportant : sorted).slice(0, limit);
}
