import type { GeoPointData, Ride, RideStatus, TariffSettings } from '../types';

export const HOME_COMPLETION_SUMMARY_WINDOW_MS = 5 * 60 * 1000;
export const DEFAULT_PROXIMITY_ALERT_METERS = 500;
export const DEFAULT_ARRIVAL_RADIUS_METERS = 100;
export const DEFAULT_MAX_GPS_ACCURACY_METERS = 100;

export const PROXIMITY_PUSH_TITLE = 'Motorista muito próximo!';
export const PROXIMITY_PUSH_BODY = 'Seu motorista está muito próximo de você!';
export const ARRIVED_PUSH_TITLE = 'Motorista chegou ao local de embarque';
export const ARRIVED_PUSH_BODY = 'Seu motorista chegou ao local de embarque.';

function parseIsoMs(iso?: string): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Returns remaining whole seconds during which the completed ride summary & Pix key
 * must stay visible on Passenger Home (strictly 5 minutes after backend `completedAt`).
 */
export function getRemainingCompletionSummarySeconds(
  ride: Pick<Ride, 'status' | 'completedAt'> | null | undefined,
  nowMs = Date.now(),
  windowMs = HOME_COMPLETION_SUMMARY_WINDOW_MS
): number {
  if (!ride || ride.status !== 'completed') return 0;
  const completedMs = parseIsoMs(ride.completedAt);
  if (completedMs === null) return 0;
  const remainingMs = completedMs + windowMs - nowMs;
  if (remainingMs <= 0) return 0;
  return Math.ceil(remainingMs / 1000);
}

/**
 * Returns true strictly within the 5-minute window after completion.
 * Does NOT reset on browser reload because it depends solely on persisted `completedAt`.
 */
export function isCompletionSummaryVisibleOnHome(
  ride: Pick<Ride, 'status' | 'completedAt'> | null | undefined,
  nowMs = Date.now(),
  windowMs = HOME_COMPLETION_SUMMARY_WINDOW_MS
): boolean {
  return getRemainingCompletionSummarySeconds(ride, nowMs, windowMs) > 0;
}

/**
 * Validates that a GPS accuracy reading (in meters) is reliable enough
 * to trigger automatic proximity notifications or arrival transitions.
 */
export function isGpsAccuracyAcceptable(
  accuracyMeters: number | null | undefined,
  maxAllowedMeters = DEFAULT_MAX_GPS_ACCURACY_METERS
): boolean {
  if (typeof accuracyMeters !== 'number' || !Number.isFinite(accuracyMeters)) return false;
  if (accuracyMeters <= 0) return false;
  return accuracyMeters <= maxAllowedMeters;
}

/**
 * Exact great-circle straight-line distance in meters between two GPS points
 * (without urban road multiplier, suitable for geofence radius detection).
 */
export function calculateDirectDistanceMeters(
  a: Pick<GeoPointData, 'lat' | 'lng'>,
  b: Pick<GeoPointData, 'lat' | 'lng'>
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6_371_000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinDLng * sinDLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Math.round(R * c);
}

export interface ApproachAutomationResult {
  nextStatus: RideStatus | null;
  triggerProximityPush: boolean;
  triggerArrivalPush: boolean;
  distanceMeters: number;
}

/**
 * Pure automatic state/alert evaluator driven exclusively by real GPS coordinates & accuracy.
 */
export function evaluateDriverApproachAutomation(params: {
  ride: Pick<
    Ride,
    'id' | 'status' | 'origin' | 'proximityNotifiedAt' | 'arrivedNotifiedAt'
  >;
  driverLocation: { lat: number; lng: number };
  gpsAccuracyMeters?: number | null;
  gpsSource: 'gps' | 'default';
  settings?: Pick<
    TariffSettings,
    'proximityAlertMeters' | 'arrivalRadiusMeters' | 'maxGpsAccuracyMeters'
  >;
}): ApproachAutomationResult {
  const proximityMeters =
    params.settings?.proximityAlertMeters ?? DEFAULT_PROXIMITY_ALERT_METERS;
  const arrivalMeters =
    params.settings?.arrivalRadiusMeters ?? DEFAULT_ARRIVAL_RADIUS_METERS;
  const maxAccuracy =
    params.settings?.maxGpsAccuracyMeters ?? DEFAULT_MAX_GPS_ACCURACY_METERS;

  const distanceMeters = calculateDirectDistanceMeters(
    params.driverLocation,
    params.ride.origin
  );

  if (
    params.ride.status !== 'accepted' &&
    params.ride.status !== 'driver_en_route' &&
    params.ride.status !== 'driver_arriving' &&
    params.ride.status !== 'driver_nearby'
  ) {
    return {
      nextStatus: null,
      triggerProximityPush: false,
      triggerArrivalPush: false,
      distanceMeters,
    };
  }

  const accuracyOk =
    params.gpsSource === 'gps' &&
    isGpsAccuracyAcceptable(params.gpsAccuracyMeters, maxAccuracy);

  if (!accuracyOk) {
    return {
      nextStatus: null,
      triggerProximityPush: false,
      triggerArrivalPush: false,
      distanceMeters,
    };
  }

  let nextStatus: RideStatus | null = null;
  if (distanceMeters <= arrivalMeters) {
    nextStatus = 'driver_arrived';
  } else if (distanceMeters <= proximityMeters) {
    nextStatus = 'driver_nearby';
  } else if (params.ride.status === 'accepted') {
    nextStatus = 'driver_en_route';
  }

  const withinProximityZone = distanceMeters <= proximityMeters;
  const triggerProximityPush =
    withinProximityZone &&
    !params.ride.proximityNotifiedAt &&
    nextStatus !== 'driver_arrived';

  const triggerArrivalPush =
    nextStatus === 'driver_arrived' && !params.ride.arrivedNotifiedAt;

  return {
    nextStatus,
    triggerProximityPush,
    triggerArrivalPush,
    distanceMeters,
  };
}

/**
 * Generates authentic passenger-facing approach messages driven by OSRM ETA and GPS distance.
 */
export function formatAutomaticApproachMessage(params: {
  status: RideStatus;
  etaMinutes?: number | null;
  distanceMeters?: number | null;
  proximityAlertMeters?: number;
}): string {
  if (params.status === 'driver_arrived') {
    return ARRIVED_PUSH_BODY;
  }
  if (params.status === 'in_progress') {
    return 'Viagem em andamento rumo ao destino informado.';
  }
  if (params.status === 'searching_driver' || params.status === 'requested') {
    return 'Procurando motorista disponível próximo ao ponto de embarque.';
  }
  const threshold = params.proximityAlertMeters ?? DEFAULT_PROXIMITY_ALERT_METERS;
  if (
    typeof params.distanceMeters === 'number' &&
    params.distanceMeters <= threshold
  ) {
    return PROXIMITY_PUSH_BODY;
  }
  if (typeof params.etaMinutes === 'number' && Number.isFinite(params.etaMinutes)) {
    const mins = Math.max(1, Math.round(params.etaMinutes));
    if (mins <= 2) {
      return 'Seu motorista está chegando.';
    }
    return `Seu motorista está a ${mins} minutos de você.`;
  }
  if (params.status === 'accepted') {
    return 'Sua corrida foi aceita! Seu motorista está a caminho do local de embarque.';
  }
  return 'Seu motorista está a caminho do local de embarque.';
}
