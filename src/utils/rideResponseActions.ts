import type { Ride, VehicleCategory } from '../types';
import { doesRideMatchDriverVehicle } from './rideEngine';

export interface LatLngCoordinates {
  lat: number;
  lng: number;
}

/**
 * Normalizes optional driver GPS coordinates into a strict { lat, lng } object
 * accepted by Firestore rules, returning undefined if invalid or non-finite.
 */
export function sanitizeDriverCoordinates(
  location?: { lat?: unknown; lng?: unknown } | null
): LatLngCoordinates | undefined {
  if (!location || typeof location !== 'object') return undefined;
  const lat = Number(location.lat);
  const lng = Number(location.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return undefined;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return undefined;
  return { lat, lng };
}

function extractRawErrorText(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  if (error instanceof Error) {
    const msg = error.message || '';
    if (msg.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(msg) as { error?: unknown };
        if (typeof parsed.error === 'string') {
          return `${parsed.error} ${msg}`;
        }
      } catch {
        // Not valid JSON wrapper
      }
    }
    const code = (error as Error & { code?: unknown }).code;
    return typeof code === 'string' ? `${code} ${msg}` : msg;
  }
  if (typeof error === 'object' && error !== null) {
    const obj = error as { code?: unknown; message?: unknown; error?: unknown };
    return [obj.code, obj.message, obj.error].filter(Boolean).join(' ');
  }
  return String(error);
}

/**
 * Returns true when an error indicates the ride already left the open queue
 * (e.g. accepted by another driver, cancelled, or deleted) so the UI should keep it hidden.
 */
export function isRideUnavailableOrTerminalError(error: unknown): boolean {
  const raw = extractRawErrorText(error).toLowerCase();
  return (
    raw.includes('not-found') ||
    raw.includes('not found') ||
    raw.includes('no document to update') ||
    raw.includes('já foi aceita') ||
    raw.includes('não está mais disponível')
  );
}

/**
 * Returns true when an error stems from offline / flaky mobile signal (common in Median.co WebView).
 */
export function isOfflineOrNetworkError(error: unknown): boolean {
  const raw = extractRawErrorText(error).toLowerCase();
  return (
    raw.includes('offline') ||
    raw.includes('unavailable') ||
    raw.includes('network') ||
    raw.includes('failed to fetch') ||
    raw.includes('timeout') ||
    raw.includes('deadline-exceeded')
  );
}

/**
 * Converts Firestore / transaction / network errors into clear Brazilian Portuguese
 * guidance for the driver UI.
 */
export function formatRideActionErrorBR(
  error: unknown,
  action: 'accept' | 'decline' | 'online' = 'accept'
): string {
  const raw = extractRawErrorText(error).toLowerCase();

  if (isOfflineOrNetworkError(error)) {
    if (action === 'accept') {
      return 'Sem conexão estável com a internet para confirmar o aceite. Verifique seu sinal e tente novamente.';
    }
    if (action === 'decline') {
      return 'Sem conexão no momento. A recusa será sincronizada quando o sinal voltar.';
    }
    return 'Sem conexão com a internet para atualizar seu status online.';
  }

  if (
    raw.includes('permission-denied') ||
    raw.includes('permission_denied') ||
    raw.includes('insufficient permissions')
  ) {
    if (action === 'accept') {
      return 'Não foi possível aceitar esta corrida. Ela pode já ter sido encerrada ou seu cadastro de motorista ainda não está aprovado/verificado.';
    }
    if (action === 'decline') {
      return 'Não foi possível recusar esta solicitação porque ela já foi encerrada ou seu perfil de motorista não tem permissão.';
    }
    return 'Não foi possível ficar online. Verifique se seu cadastro de motorista está aprovado e com e-mail verificado.';
  }

  if (isRideUnavailableOrTerminalError(error)) {
    return 'Esta corrida não está mais disponível.';
  }

  if (raw.includes('aborted') || raw.includes('failed-precondition')) {
    return 'Outro motorista respondeu primeiro ou a solicitação mudou de estado. Atualize e tente outra corrida.';
  }

  if (error instanceof Error && error.message && !error.message.trim().startsWith('{')) {
    return error.message;
  }

  if (action === 'accept') {
    return 'Não foi possível aceitar a corrida agora. Tente novamente em instantes.';
  }
  if (action === 'decline') {
    return 'Não foi possível recusar a corrida agora. Tente novamente.';
  }
  return 'Não foi possível atualizar seu status de motorista.';
}

/**
 * Filters open rides eligible for a driver card list, including optimistic local declines
 * so Recusar responds immediately even on slow mobile networks.
 */
export function filterDriverOpenRides(params: {
  isDriverOnline: boolean;
  hasActiveRide: boolean;
  openRides: Ride[];
  driverUid: string;
  driverVehicleType: VehicleCategory;
  optimisticDeclinedIds: string[];
  nowMs: number;
}): Ride[] {
  if (!params.isDriverOnline || params.hasActiveRide) return [];
  const optimisticSet = new Set(params.optimisticDeclinedIds);
  return params.openRides.filter((ride) => {
    if (ride.passengerId === params.driverUid) return false;
    if (ride.declinedBy?.includes(params.driverUid)) return false;
    if (optimisticSet.has(ride.id)) return false;
    if (ride.expiresAt && ride.expiresAt < params.nowMs) return false;
    if (!doesRideMatchDriverVehicle(ride.vehicleType, params.driverVehicleType)) return false;
    return true;
  });
}
