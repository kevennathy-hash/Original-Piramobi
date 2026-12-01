import type { PaymentMethod, Ride, RideTrackingMetrics, Vehicle, VehicleCategory } from '../types';
import { doesRideMatchDriverVehicle, sanitizePixKey } from './rideEngine';
import { sanitizeSafeImageUrl, shouldExposeDriverPixKeyOnRide } from './securityPrivacy';

export interface LatLngCoordinates {
  lat: number;
  lng: number;
}

export interface RideAcceptScalarPayload {
  driverId: string;
  driverName: string;
  driverPhone: string;
  driverRating: number;
  vehicleInfo: {
    vehicleType: VehicleCategory;
    brand: string;
    model: string;
    color: string;
    plate: string;
    year: number;
  };
  driverLocation: LatLngCoordinates;
  status: 'accepted';
  driverPhotoURL?: string;
  driverPixKey?: string;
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

/**
 * Builds the sanitized Firestore update fields (excluding acceptedAt serverTimestamp)
 * for exclusive ride acceptance, strictly matching firestore.rules affectedKeys allowlist.
 */
export function buildRideAcceptPayload(params: {
  driverId: string;
  driverName: string;
  driverPhone: string;
  driverPhotoURL?: string;
  driverPixKey?: string;
  driverRating?: number;
  paymentMethod?: PaymentMethod | null;
  vehicle: Vehicle;
  driverLocation?: { lat?: unknown; lng?: unknown } | null;
  fallbackOrigin?: { lat?: unknown; lng?: unknown } | null;
}): RideAcceptScalarPayload {
  const vehicleType: VehicleCategory = params.vehicle.vehicleType === 'moto' ? 'moto' : 'car';
  const safeDriverLocation = sanitizeDriverCoordinates(params.driverLocation);
  const safeOrigin = sanitizeDriverCoordinates(params.fallbackOrigin) || { lat: 0, lng: 0 };
  const rawRating =
    typeof params.driverRating === 'number' && Number.isFinite(params.driverRating)
      ? Math.min(5, Math.max(0, params.driverRating))
      : 5.0;
  const safePhoto = sanitizeSafeImageUrl(params.driverPhotoURL || '');
  const includePixKey = shouldExposeDriverPixKeyOnRide(params.paymentMethod);
  const cleanPixKey = includePixKey ? sanitizePixKey(params.driverPixKey || '') : '';
  const rawYear = Number(params.vehicle.year);
  const safeYear =
    Number.isFinite(rawYear) && rawYear >= 1995 && rawYear <= 2030
      ? Math.round(rawYear)
      : new Date().getFullYear();

  const payload: RideAcceptScalarPayload = {
    driverId: params.driverId.trim(),
    driverName: (params.driverName || 'Motorista').trim().slice(0, 100) || 'Motorista',
    driverPhone: (params.driverPhone || '').trim().slice(0, 25),
    driverRating: rawRating,
    vehicleInfo: {
      vehicleType,
      brand: (params.vehicle.brand || 'Veículo').trim().slice(0, 60) || 'Veículo',
      model: (params.vehicle.model || 'Modelo').trim().slice(0, 60) || 'Modelo',
      color: (params.vehicle.color || 'Padrão').trim().slice(0, 40) || 'Padrão',
      plate: (params.vehicle.plate || 'SEMPLACA').trim().toUpperCase().slice(0, 10) || 'SEMPLACA',
      year: safeYear,
    },
    driverLocation: safeDriverLocation || safeOrigin,
    status: 'accepted',
  };

  if (safePhoto && safePhoto.length <= 500) {
    payload.driverPhotoURL = safePhoto;
  }
  if (cleanPixKey) {
    payload.driverPixKey = cleanPixKey;
  }

  return payload;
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
 * Returns true when an error is a Firestore security rules / permission-denied failure.
 */
export function isPermissionDeniedError(error: unknown): boolean {
  const raw = extractRawErrorText(error).toLowerCase();
  return (
    raw.includes('permission-denied') ||
    raw.includes('permission_denied') ||
    raw.includes('insufficient permissions')
  );
}

export type RideCancelActor = 'passenger' | 'driver' | 'admin' | 'system';

export interface RideCancelScalarPayload {
  status: 'cancelled';
  cancelledBy: RideCancelActor;
  cancelReason: string;
  trackingMetrics?: RideTrackingMetrics;
}

function toFiniteNonNegativeInt(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num);
}

/**
 * Normalizes optional ride tracking metrics strictly to the 9 allowlisted keys
 * enforced by firestore.rules isValidRide().
 */
export function sanitizeTrackingMetrics(
  metrics?: Partial<RideTrackingMetrics> | null
): RideTrackingMetrics | undefined {
  if (!metrics || typeof metrics !== 'object') return undefined;
  const rawAvg = Number(metrics.avgIntervalSeconds);
  const safeAvg =
    Number.isFinite(rawAvg) && rawAvg >= 0 ? Number(rawAvg.toFixed(1)) : 0;

  return {
    updatesCount: toFiniteNonNegativeInt(metrics.updatesCount),
    skippedCount: toFiniteNonNegativeInt(metrics.skippedCount),
    skippedStaticCount: toFiniteNonNegativeInt(metrics.skippedStaticCount),
    skippedLowAccuracyCount: toFiniteNonNegativeInt(metrics.skippedLowAccuracyCount),
    gpsFailuresCount: toFiniteNonNegativeInt(metrics.gpsFailuresCount),
    notificationsSentCount: toFiniteNonNegativeInt(metrics.notificationsSentCount),
    avgIntervalSeconds: safeAvg,
    estimatedWrites: toFiniteNonNegativeInt(metrics.estimatedWrites),
    estimatedReads: toFiniteNonNegativeInt(metrics.estimatedReads),
  };
}

/**
 * Reconciles cancelledBy against the ride document's passengerId/driverId so
 * firestore.rules cancel checks never fail when a user switches views or roles.
 */
export function resolveEffectiveCancelledBy(params: {
  requestedCancelledBy: RideCancelActor;
  callerUid: string;
  passengerId?: unknown;
  driverId?: unknown;
}): RideCancelActor {
  const uid = params.callerUid.trim();
  const passengerId = typeof params.passengerId === 'string' ? params.passengerId : '';
  const driverId = typeof params.driverId === 'string' ? params.driverId : '';

  if (params.requestedCancelledBy === 'system' && uid && passengerId === uid) {
    return 'system';
  }
  if (params.requestedCancelledBy === 'driver' && uid && driverId === uid) {
    return 'driver';
  }
  if (uid && passengerId === uid) {
    return 'passenger';
  }
  if (uid && driverId === uid) {
    return 'driver';
  }
  return params.requestedCancelledBy;
}

/**
 * Builds sanitized scalar cancel fields matching firestore.rules cancel affectedKeys.
 */
export function buildRideCancelPayload(params: {
  cancelledBy: RideCancelActor;
  reason: string;
  trackingMetrics?: Partial<RideTrackingMetrics> | null;
}): RideCancelScalarPayload {
  const safeReason = (params.reason || '').trim().slice(0, 240);
  const safeMetrics = sanitizeTrackingMetrics(params.trackingMetrics);
  const payload: RideCancelScalarPayload = {
    status: 'cancelled',
    cancelledBy: params.cancelledBy,
    cancelReason: safeReason,
  };
  if (safeMetrics) {
    payload.trackingMetrics = safeMetrics;
  }
  return payload;
}

/**
 * Distinguishes exact reasons when Firestore raises permission-denied during ride acceptance.
 */
export function classifyAcceptPermissionDenied(params: {
  stage: 'tx_get' | 'tx_update';
  uidMatchesAuth: boolean;
  driverDocExists: boolean;
  driverApprovalStatus?: string | null;
  userRestricted?: boolean;
  isVerifiedAdmin?: boolean;
}): string {
  if (!params.uidMatchesAuth) {
    return 'Sua sessão de autenticação expirou. Faça login novamente para aceitar corridas.';
  }
  if (params.userRestricted) {
    return 'Sua conta está temporariamente restrita ou desativada no momento.';
  }
  if (!params.isVerifiedAdmin && (!params.driverDocExists || params.driverApprovalStatus !== 'approved')) {
    return 'Seu cadastro de motorista ainda não está aprovado no servidor. Verifique a aba Perfil/Admin.';
  }
  if (params.stage === 'tx_get') {
    return 'Outro motorista já aceitou esta corrida ou ela acabou de ser encerrada.';
  }
  return 'Não foi possível concluir o aceite desta corrida no servidor. Atualize as solicitações e tente novamente.';
}

/**
 * Distinguishes exact reasons when Firestore raises permission-denied during ride cancellation.
 */
export function classifyCancelPermissionDenied(params: {
  stage: 'tx_get' | 'tx_update';
  uidMatchesAuth: boolean;
  rideExists: boolean;
  isParticipant: boolean;
  isVerifiedAdmin?: boolean;
  rideStatus?: string | null;
  cancelledBy?: string | null;
}): string {
  if (!params.uidMatchesAuth) {
    return 'Sua sessão de autenticação expirou. Faça login novamente para cancelar a corrida.';
  }
  if (!params.rideExists) {
    return 'Esta corrida não está mais ativa no servidor.';
  }
  if (
    params.rideStatus === 'cancelled' ||
    params.rideStatus === 'completed' ||
    params.rideStatus === 'expired'
  ) {
    return 'Esta corrida já foi encerrada ou cancelada anteriormente.';
  }
  if (
    params.rideStatus === 'in_progress' &&
    (params.cancelledBy === 'passenger' || params.cancelledBy === 'system') &&
    !params.isVerifiedAdmin
  ) {
    return 'Não é possível cancelar pelo aplicativo do passageiro depois que a viagem já foi iniciada.';
  }
  if (!params.isParticipant && !params.isVerifiedAdmin) {
    return 'Você não tem permissão para cancelar esta corrida porque não é o passageiro nem o motorista responsável.';
  }
  if (params.stage === 'tx_get') {
    return 'Não foi possível acessar esta corrida para cancelamento. Atualize a tela e tente novamente.';
  }
  return 'Não foi possível cancelar esta corrida no servidor. Atualize a tela e tente novamente.';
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
    raw.includes('já foi encerrada') ||
    raw.includes('encerrada ou não está mais disponível') ||
    raw.includes('não está mais disponível') ||
    raw.includes('corrida não encontrada')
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
  action: 'accept' | 'decline' | 'online' | 'cancel' = 'accept'
): string {
  const raw = extractRawErrorText(error).toLowerCase();

  if (isOfflineOrNetworkError(error)) {
    if (action === 'accept') {
      return 'Sem conexão estável com a internet para confirmar o aceite. Verifique seu sinal e tente novamente.';
    }
    if (action === 'decline') {
      return 'Sem conexão no momento. A recusa será sincronizada quando o sinal voltar.';
    }
    if (action === 'cancel') {
      return 'Sem conexão estável para cancelar a corrida agora. Verifique sua internet e tente novamente.';
    }
    return 'Sem conexão com a internet para atualizar seu status online.';
  }

  if (isPermissionDeniedError(error)) {
    if (action === 'accept') {
      return 'Não foi possível aceitar esta corrida. Ela pode já ter sido encerrada ou seu cadastro de motorista ainda não está aprovado/verificado.';
    }
    if (action === 'decline') {
      return 'Não foi possível recusar esta solicitação porque ela já foi encerrada ou seu perfil de motorista não tem permissão.';
    }
    if (action === 'cancel') {
      return 'Não foi possível cancelar esta corrida no servidor. Atualize a tela e tente novamente.';
    }
    return 'Não foi possível ficar online. Verifique se seu cadastro de motorista está aprovado e com e-mail verificado.';
  }

  if (isRideUnavailableOrTerminalError(error)) {
    return action === 'cancel'
      ? 'Esta corrida já foi encerrada ou não está mais ativa para cancelamento.'
      : 'Esta corrida não está mais disponível.';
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
  if (action === 'cancel') {
    return 'Não foi possível cancelar a corrida agora. Tente novamente em instantes.';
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
