import type { AppNotification, Ride } from '../types';
import { isTerminalRideStatus } from './rideEngine';

export const RIDE_HISTORY_RETENTION_HOURS = 24;
export const RIDE_HISTORY_RETENTION_MS = RIDE_HISTORY_RETENTION_HOURS * 60 * 60 * 1000;
export const NOTIFICATION_RETENTION_HOURS = 24;
export const NOTIFICATION_RETENTION_MS = NOTIFICATION_RETENTION_HOURS * 60 * 60 * 1000;

function parseIsoMs(iso?: string): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function formatRemainingMsBR(remainingMs: number): string {
  if (remainingMs <= 0) return 'Apagando...';
  const totalMinutes = Math.max(1, Math.ceil(remainingMs / 60_000));
  if (totalMinutes < 60) {
    return `Apaga em ${totalMinutes}min`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `Apaga em ${hours}h ${mins}m` : `Apaga em ${hours}h`;
}

/**
 * Computes the ISO timestamp at which a finished ride expires (24 hours from now by default).
 */
export function computeRideHistoryExpiresAtIso(nowMs = Date.now()): string {
  return new Date(nowMs + RIDE_HISTORY_RETENTION_MS).toISOString();
}

/**
 * Computes the ISO timestamp at which a notification expires (24 hours from now by default).
 */
export function computeNotificationExpiresAtIso(nowMs = Date.now()): string {
  return new Date(nowMs + NOTIFICATION_RETENTION_MS).toISOString();
}

/**
 * Returns the exact epoch ms when a terminal ride's 24h history retention expires,
 * or null if the ride is still active.
 */
export function getRideHistoryExpiryMs(
  ride: Pick<
    Ride,
    'status' | 'createdAt' | 'completedAt' | 'cancelledAt' | 'historyExpiresAt'
  >
): number | null {
  if (!isTerminalRideStatus(ride.status)) {
    return null;
  }

  const explicitExpiry = parseIsoMs(ride.historyExpiresAt);
  if (explicitExpiry !== null) {
    return explicitExpiry;
  }

  const terminalBaseMs =
    parseIsoMs(ride.completedAt) ??
    parseIsoMs(ride.cancelledAt) ??
    parseIsoMs(ride.createdAt);

  if (terminalBaseMs === null) {
    return null;
  }

  return terminalBaseMs + RIDE_HISTORY_RETENTION_MS;
}

/**
 * Returns true strictly for finished rides (`completed`, `cancelled`, `expired`)
 * whose 24-hour retention window has elapsed.
 */
export function isRideHistoryExpired(
  ride: Pick<
    Ride,
    'status' | 'createdAt' | 'completedAt' | 'cancelledAt' | 'historyExpiresAt'
  >,
  nowMs = Date.now()
): boolean {
  const expiryMs = getRideHistoryExpiryMs(ride);
  if (expiryMs === null) return false;
  return nowMs >= expiryMs;
}

/**
 * Separates rides into visible active/recent rides vs. expired rides ready to be purged.
 */
export function partitionRidesByRetention<
  T extends Pick<
    Ride,
    'status' | 'createdAt' | 'completedAt' | 'cancelledAt' | 'historyExpiresAt'
  >,
>(
  rides: T[],
  nowMs = Date.now()
): { kept: T[]; expired: T[] } {
  const kept: T[] = [];
  const expired: T[] = [];

  for (const ride of rides) {
    if (isRideHistoryExpired(ride, nowMs)) {
      expired.push(ride);
    } else {
      kept.push(ride);
    }
  }

  return { kept, expired };
}

/**
 * Formats a concise human-readable countdown until automatic 24h deletion.
 */
export function formatRemainingHistoryTtlBR(
  ride: Pick<
    Ride,
    'status' | 'createdAt' | 'completedAt' | 'cancelledAt' | 'historyExpiresAt'
  >,
  nowMs = Date.now()
): string | null {
  const expiryMs = getRideHistoryExpiryMs(ride);
  if (expiryMs === null) return null;
  return formatRemainingMsBR(expiryMs - nowMs);
}

/**
 * Returns the exact epoch ms when a notification's 24h retention expires.
 */
export function getNotificationExpiryMs(
  notif: Pick<AppNotification, 'createdAt' | 'expiresAt'>
): number | null {
  const explicitExpiry = parseIsoMs(notif.expiresAt);
  if (explicitExpiry !== null) {
    return explicitExpiry;
  }
  const createdMs = parseIsoMs(notif.createdAt);
  if (createdMs === null) {
    return null;
  }
  return createdMs + NOTIFICATION_RETENTION_MS;
}

/**
 * Returns true once 24 hours have passed since the notification was created (or past expiresAt).
 */
export function isNotificationExpired(
  notif: Pick<AppNotification, 'createdAt' | 'expiresAt'>,
  nowMs = Date.now()
): boolean {
  const expiryMs = getNotificationExpiryMs(notif);
  if (expiryMs === null) return false;
  return nowMs >= expiryMs;
}

/**
 * Separates notifications into visible recent items (< 24h) vs. expired items (>= 24h).
 */
export function partitionNotificationsByRetention<
  T extends Pick<AppNotification, 'createdAt' | 'expiresAt'>,
>(
  notifications: T[],
  nowMs = Date.now()
): { kept: T[]; expired: T[] } {
  const kept: T[] = [];
  const expired: T[] = [];

  for (const notif of notifications) {
    if (isNotificationExpired(notif, nowMs)) {
      expired.push(notif);
    } else {
      kept.push(notif);
    }
  }

  return { kept, expired };
}

/**
 * Formats remaining time until a notification is automatically purged after 24h.
 */
export function formatRemainingNotificationTtlBR(
  notif: Pick<AppNotification, 'createdAt' | 'expiresAt'>,
  nowMs = Date.now()
): string | null {
  const expiryMs = getNotificationExpiryMs(notif);
  if (expiryMs === null) return null;
  return formatRemainingMsBR(expiryMs - nowMs);
}
