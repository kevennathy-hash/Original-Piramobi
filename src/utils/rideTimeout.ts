import type { Ride } from '../types';

export const DEFAULT_REQUEST_TIMEOUT_SECONDS = 120;

export const NO_DRIVER_TIMEOUT_REASON =
  'Cancelada automaticamente: nenhum motorista aceitou dentro de 2 minutos.';

export function formatNoDriverTimeoutReason(
  timeoutSeconds = DEFAULT_REQUEST_TIMEOUT_SECONDS
): string {
  const safeSeconds = Math.max(10, Math.round(timeoutSeconds || DEFAULT_REQUEST_TIMEOUT_SECONDS));
  if (safeSeconds === 120) {
    return NO_DRIVER_TIMEOUT_REASON;
  }
  if (safeSeconds % 60 === 0) {
    const mins = safeSeconds / 60;
    return `Cancelada automaticamente: nenhum motorista aceitou dentro de ${mins} ${
      mins === 1 ? 'minuto' : 'minutos'
    }.`;
  }
  return `Cancelada automaticamente: nenhum motorista aceitou dentro de ${safeSeconds} segundos.`;
}

export function getRideTimeoutDeadlineMs(
  ride: Pick<Ride, 'expiresAt' | 'createdAt'>,
  fallbackSeconds = DEFAULT_REQUEST_TIMEOUT_SECONDS
): number {
  if (typeof ride.expiresAt === 'number' && Number.isFinite(ride.expiresAt) && ride.expiresAt > 0) {
    return ride.expiresAt;
  }
  const createdMs = Date.parse(ride.createdAt);
  const safeFallbackMs =
    Math.max(10, fallbackSeconds || DEFAULT_REQUEST_TIMEOUT_SECONDS) * 1000;
  if (Number.isFinite(createdMs) && createdMs > 0) {
    return createdMs + safeFallbackMs;
  }
  return 0;
}

export function getRemainingRequestSeconds(
  ride: Pick<Ride, 'expiresAt' | 'createdAt'>,
  nowMs = Date.now(),
  fallbackSeconds = DEFAULT_REQUEST_TIMEOUT_SECONDS
): number {
  const deadlineMs = getRideTimeoutDeadlineMs(ride, fallbackSeconds);
  if (!deadlineMs) return 0;
  return Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
}

export function formatCountdownMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function isUnacceptedRideTimedOut(
  ride: Pick<Ride, 'status' | 'driverId' | 'expiresAt' | 'createdAt'>,
  nowMs = Date.now(),
  fallbackSeconds = DEFAULT_REQUEST_TIMEOUT_SECONDS
): boolean {
  if (ride.status !== 'requested' && ride.status !== 'searching_driver') {
    return false;
  }
  if (ride.driverId && ride.driverId.trim() !== '') {
    return false;
  }
  const deadlineMs = getRideTimeoutDeadlineMs(ride, fallbackSeconds);
  if (!deadlineMs) return false;
  return nowMs >= deadlineMs;
}

export function findTimedOutUnacceptedRides<
  T extends Pick<Ride, 'status' | 'driverId' | 'expiresAt' | 'createdAt'>,
>(
  rides: T[],
  nowMs = Date.now(),
  fallbackSeconds = DEFAULT_REQUEST_TIMEOUT_SECONDS
): T[] {
  return rides.filter((ride) => isUnacceptedRideTimedOut(ride, nowMs, fallbackSeconds));
}

export function getNextTimeoutDelayMs(
  rides: Array<Pick<Ride, 'status' | 'driverId' | 'expiresAt' | 'createdAt'>>,
  nowMs = Date.now(),
  fallbackSeconds = DEFAULT_REQUEST_TIMEOUT_SECONDS
): number | null {
  let minDelay: number | null = null;
  for (const ride of rides) {
    if (ride.status !== 'requested' && ride.status !== 'searching_driver') continue;
    if (ride.driverId && ride.driverId.trim() !== '') continue;
    const deadlineMs = getRideTimeoutDeadlineMs(ride, fallbackSeconds);
    if (!deadlineMs) continue;
    const delay = Math.max(0, deadlineMs - nowMs);
    if (minDelay === null || delay < minDelay) {
      minDelay = delay;
    }
  }
  return minDelay;
}
