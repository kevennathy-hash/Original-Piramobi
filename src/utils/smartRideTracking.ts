import type { Ride, RideLiveTracking, RideStatus, TariffSettings } from '../types';
import { calculateDirectDistanceMeters, isGpsAccuracyAcceptable } from './rideTracking';

export const DEFAULT_DISTANT_INTERVAL_SEC = 18; // 15-20s range
export const DEFAULT_NEAR_INTERVAL_SEC = 6; // 5-8s range
export const DEFAULT_IN_PROGRESS_INTERVAL_SEC = 15; // 10-20s range
export const DEFAULT_LONG_TRIP_MIN_KM = 15; // Long intercity/highway trips >= 15 km
export const DEFAULT_HIGHWAY_ECO_INTERVAL_SEC = 50; // Eco sync cadence on long highways (>70% savings)
export const DEFAULT_DESTINATION_PROXIMITY_METERS = 1500; // Re-enable frequent alerts within 1.5 km
export const DEFAULT_NEAR_DESTINATION_INTERVAL_SEC = 10; // High precision reactivation near destination
export const DEFAULT_MIN_DISPLACEMENT_METERS = 25;
export const DEFAULT_ARRIVAL_CONSECUTIVE_READINGS = 2;
export const DEFAULT_STALE_LOCATION_THRESHOLD_SEC = 45;
export const DEFAULT_MAX_PLAUSIBLE_SPEED_MPS = 45; // ~162 km/h urban/intercity max plausibility
export const DEFAULT_ROUTE_RECALC_MIN_MOVE_METERS = 120;
export const DEFAULT_ROUTE_RECALC_MIN_INTERVAL_MS = 25_000;

export const TRACKING_ARCHITECTURE_DECISION = {
  chosenArchitecture: 'Firestore Single-Doc Mutável (`rideTracking/{rideId}`) + Marcos em `rides/{rideId}`',
  rtdbAnalyzed: true,
  reasons: [
    'Esta instância Firebase provisionada opera nativamente com Firestore (`round-inkwell-p83d0`) sem Firebase Realtime Database provisionado, evitando dependência externa adicional ou risco de quebra em deploy.',
    'Manter um único documento mutável por corrida ativa em `rideTracking/{rideId}` sobrescreve a última posição no mesmo documento, eliminando completamente coleções históricas de coordenadas.',
    'O documento `rides/{rideId}` só recebe gravações em mudanças de marco (`accepted`, `driver_en_route`, `driver_nearby`, `driver_arrived`, `in_progress`, `completed`, `cancelled`), preservando listeners leves e regras estritas sem varreduras.',
    'Com filtro estacionário (>= 25 m), precisão GPS (<= 100 m) e cadência adaptativa (18s distante / 6s próximo / 15s em corrida), uma corrida típica gera ~15 a 35 gravações totais — bem dentro da cota gratuita Spark (20.000 gravações/dia).',
  ],
} as const;

export type TrackingFrequencyTier =
  | 'off'
  | 'paused_offline'
  | 'near'
  | 'distant'
  | 'in_progress'
  | 'highway_eco'
  | 'near_destination'
  | 'network_saving';

export interface AdaptiveIntervalResult {
  intervalMs: number | null;
  tier: TrackingFrequencyTier;
  label: string;
}

/**
 * 5.1 Adaptive update interval selector.
 * Returns null when ride is not in an active driver-tracked phase.
 */
export function selectAdaptiveTrackingIntervalMs(params: {
  status: RideStatus;
  distanceToTargetMeters?: number | null;
  rideDistanceKm?: number | null;
  settings?: Partial<TariffSettings>;
  isOnline?: boolean;
  networkEffectiveType?: string | null;
  lowBattery?: boolean;
}): AdaptiveIntervalResult {
  const {
    status,
    distanceToTargetMeters = null,
    rideDistanceKm = null,
    settings,
    isOnline = true,
    networkEffectiveType = null,
    lowBattery = false,
  } = params;

  const isTracked =
    status === 'accepted' ||
    status === 'driver_en_route' ||
    status === 'driver_arriving' ||
    status === 'driver_nearby' ||
    status === 'driver_arrived' ||
    status === 'in_progress';

  if (!isTracked) {
    return { intervalMs: null, tier: 'off', label: 'Rastreamento suspenso' };
  }

  if (!isOnline) {
    return {
      intervalMs: 30_000,
      tier: 'paused_offline',
      label: 'Modo offline · rota e GPS locais ativos',
    };
  }

  const distantSec = Math.max(10, Math.min(30, settings?.distantUpdateIntervalSeconds ?? DEFAULT_DISTANT_INTERVAL_SEC));
  const nearSec = Math.max(5, Math.min(12, settings?.nearUpdateIntervalSeconds ?? DEFAULT_NEAR_INTERVAL_SEC));
  const inProgressSec = Math.max(10, Math.min(30, settings?.inProgressUpdateIntervalSeconds ?? DEFAULT_IN_PROGRESS_INTERVAL_SEC));
  const proximityMeters = settings?.proximityAlertMeters ?? 500;
  const isLongTrip =
    typeof rideDistanceKm === 'number' &&
    Number.isFinite(rideDistanceKm) &&
    rideDistanceKm >= DEFAULT_LONG_TRIP_MIN_KM;

  let baseSec = distantSec;
  let tier: TrackingFrequencyTier = 'distant';
  let label = `Econômico (${distantSec}s · distante)`;

  if (
    status === 'driver_nearby' ||
    status === 'driver_arrived' ||
    (status !== 'in_progress' &&
      typeof distanceToTargetMeters === 'number' &&
      distanceToTargetMeters <= proximityMeters)
  ) {
    baseSec = nearSec;
    tier = 'near';
    label = `Alta precisão (${nearSec}s · próximo ao embarque)`;
  } else if (status === 'in_progress') {
    if (
      isLongTrip &&
      typeof distanceToTargetMeters === 'number' &&
      distanceToTargetMeters <= DEFAULT_DESTINATION_PROXIMITY_METERS
    ) {
      baseSec = DEFAULT_NEAR_DESTINATION_INTERVAL_SEC;
      tier = 'near_destination';
      label = `Perto do destino (${DEFAULT_NEAR_DESTINATION_INTERVAL_SEC}s · alertas reativados)`;
    } else if (isLongTrip) {
      baseSec = DEFAULT_HIGHWAY_ECO_INTERVAL_SEC;
      tier = 'highway_eco';
      label = `Viagem longa econômica (${DEFAULT_HIGHWAY_ECO_INTERVAL_SEC}s · economia de dados)`;
    } else {
      baseSec = inProgressSec;
      tier = 'in_progress';
      label = `Em corrida (${inProgressSec}s adaptativo)`;
    }
  }

  const unstableNet = networkEffectiveType === '2g' || networkEffectiveType === 'slow-2g';
  if (unstableNet || lowBattery) {
    const adjustedSec = Math.min(60, Math.round(baseSec * (unstableNet ? 1.8 : 1.5)));
    return {
      intervalMs: adjustedSec * 1000,
      tier: 'network_saving',
      label: unstableNet
        ? `Rede instável · reduzido para ${adjustedSec}s`
        : `Bateria baixa · reduzido para ${adjustedSec}s`,
    };
  }

  return {
    intervalMs: baseSec * 1000,
    tier,
    label,
  };
}

export interface GpsSampleInput {
  lat: number;
  lng: number;
  accuracyMeters: number | null | undefined;
  speedMps?: number | null;
  timestampMs: number;
  gpsSource: 'gps' | 'default';
}

export interface SampleGateDecision {
  acceptForTrackingWrite: boolean;
  acceptForGeofenceTransition: boolean;
  reason:
    | 'ok'
    | 'invalid_coordinates'
    | 'default_fallback_source'
    | 'low_accuracy'
    | 'implausible_jump'
    | 'interval_not_elapsed'
    | 'stationary_or_small_move';
  displacementMeters: number;
  elapsedMs: number;
  computedSpeedMps: number | null;
}

export function isValidCoordinatePair(lat: number, lng: number): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * 5.2 + 5.5 + 5.9 Gatekeeper deciding whether a GPS reading should trigger a Firestore write
 * or be silently filtered to save battery, data, and Firestore write operations.
 */
export function evaluateLocationSampleGate(params: {
  sample: GpsSampleInput;
  lastSentSample?: { lat: number; lng: number; timestampMs: number } | null;
  requiredIntervalMs: number | null;
  forceMilestoneTransition?: boolean;
  settings?: Partial<TariffSettings>;
}): SampleGateDecision {
  const { sample, lastSentSample = null, requiredIntervalMs, forceMilestoneTransition = false, settings } = params;

  if (!isValidCoordinatePair(sample.lat, sample.lng)) {
    return {
      acceptForTrackingWrite: false,
      acceptForGeofenceTransition: false,
      reason: 'invalid_coordinates',
      displacementMeters: 0,
      elapsedMs: 0,
      computedSpeedMps: null,
    };
  }

  if (requiredIntervalMs === null) {
    return {
      acceptForTrackingWrite: false,
      acceptForGeofenceTransition: false,
      reason: 'interval_not_elapsed',
      displacementMeters: 0,
      elapsedMs: 0,
      computedSpeedMps: null,
    };
  }

  if (sample.gpsSource !== 'gps') {
    return {
      acceptForTrackingWrite: false,
      acceptForGeofenceTransition: false,
      reason: 'default_fallback_source',
      displacementMeters: 0,
      elapsedMs: 0,
      computedSpeedMps: null,
    };
  }

  const maxAccMeters = settings?.maxGpsAccuracyMeters ?? 100;
  const minDispMeters = settings?.minDisplacementMeters ?? DEFAULT_MIN_DISPLACEMENT_METERS;
  const maxSpeedMps = settings?.maxPlausibleSpeedMps ?? DEFAULT_MAX_PLAUSIBLE_SPEED_MPS;

  const accuracyGoodForGeofence = isGpsAccuracyAcceptable(sample.accuracyMeters, maxAccMeters);
  // Reject extreme noise (> 250m) even for map updates once we already have a location
  if (!accuracyGoodForGeofence && (lastSentSample !== null || (sample.accuracyMeters ?? 9999) > 250)) {
    return {
      acceptForTrackingWrite: false,
      acceptForGeofenceTransition: false,
      reason: 'low_accuracy',
      displacementMeters: 0,
      elapsedMs: lastSentSample ? Math.max(0, sample.timestampMs - lastSentSample.timestampMs) : 0,
      computedSpeedMps: null,
    };
  }

  if (!lastSentSample) {
    return {
      acceptForTrackingWrite: true,
      acceptForGeofenceTransition: accuracyGoodForGeofence,
      reason: 'ok',
      displacementMeters: 0,
      elapsedMs: 0,
      computedSpeedMps: sample.speedMps ?? null,
    };
  }

  const displacementMeters = calculateDirectDistanceMeters(lastSentSample, sample);
  const elapsedMs = Math.max(0, sample.timestampMs - lastSentSample.timestampMs);
  const elapsedSec = elapsedMs / 1000;
  const computedSpeedMps =
    elapsedSec >= 1 ? Number((displacementMeters / elapsedSec).toFixed(2)) : null;

  // Anti-jump check: reject sudden implausible teleports > 45 m/s (~162 km/h) over >= 1s
  if (computedSpeedMps !== null && computedSpeedMps > maxSpeedMps && displacementMeters > 150) {
    return {
      acceptForTrackingWrite: false,
      acceptForGeofenceTransition: false,
      reason: 'implausible_jump',
      displacementMeters,
      elapsedMs,
      computedSpeedMps,
    };
  }

  if (forceMilestoneTransition && accuracyGoodForGeofence) {
    return {
      acceptForTrackingWrite: true,
      acceptForGeofenceTransition: true,
      reason: 'ok',
      displacementMeters,
      elapsedMs,
      computedSpeedMps,
    };
  }

  if (elapsedMs < requiredIntervalMs) {
    return {
      acceptForTrackingWrite: false,
      acceptForGeofenceTransition: accuracyGoodForGeofence,
      reason: 'interval_not_elapsed',
      displacementMeters,
      elapsedMs,
      computedSpeedMps,
    };
  }

  // Filter out repeated identical or near-stationary coordinates
  if (displacementMeters < minDispMeters) {
    return {
      acceptForTrackingWrite: false,
      acceptForGeofenceTransition: accuracyGoodForGeofence,
      reason: 'stationary_or_small_move',
      displacementMeters,
      elapsedMs,
      computedSpeedMps,
    };
  }

  return {
    acceptForTrackingWrite: true,
    acceptForGeofenceTransition: accuracyGoodForGeofence,
    reason: 'ok',
    displacementMeters,
    elapsedMs,
    computedSpeedMps,
  };
}

export interface AutomatedLifecycleEvaluation {
  nextStatus: RideStatus | null;
  nextConsecutiveArrivalReadings: number;
  triggerNearbyPush: boolean;
  triggerArrivedPush: boolean;
  distanceToPickupMeters: number;
  blockedReason?: string;
}

const APPROACH_RANK: Partial<Record<RideStatus, number>> = {
  accepted: 1,
  driver_en_route: 2,
  driver_arriving: 2,
  driver_nearby: 3,
  driver_arrived: 4,
};

/**
 * 5.4 + 5.5 + 5.6 Automated ride status progression with consecutive-reading anti-spike guard
 * and strict deduplication of OneSignal notifications.
 */
export function evaluateAutomatedRideLifecycle(params: {
  ride: Pick<Ride, 'id' | 'status' | 'origin' | 'proximityNotifiedAt' | 'arrivedNotifiedAt'>;
  driverLocation: { lat: number; lng: number };
  gpsAccuracyMeters?: number | null;
  gpsSource: 'gps' | 'default';
  previousConsecutiveArrivalReadings?: number;
  settings?: Partial<TariffSettings>;
}): AutomatedLifecycleEvaluation {
  const {
    ride,
    driverLocation,
    gpsAccuracyMeters,
    gpsSource,
    previousConsecutiveArrivalReadings = 0,
    settings,
  } = params;

  const proximityMeters = settings?.proximityAlertMeters ?? 500;
  const arrivalMeters = settings?.arrivalRadiusMeters ?? 100;
  const maxAccuracy = settings?.maxGpsAccuracyMeters ?? 100;
  const requiredConsecutive = Math.max(
    1,
    settings?.arrivalConsecutiveReadings ?? DEFAULT_ARRIVAL_CONSECUTIVE_READINGS
  );

  const distanceToPickupMeters = calculateDirectDistanceMeters(driverLocation, ride.origin);
  const currentRank = APPROACH_RANK[ride.status];

  if (!currentRank || currentRank >= 4) {
    return {
      nextStatus: null,
      nextConsecutiveArrivalReadings: previousConsecutiveArrivalReadings,
      triggerNearbyPush: false,
      triggerArrivedPush: false,
      distanceToPickupMeters,
    };
  }

  if (gpsSource !== 'gps' || !isGpsAccuracyAcceptable(gpsAccuracyMeters, maxAccuracy)) {
    return {
      nextStatus: null,
      nextConsecutiveArrivalReadings: 0,
      triggerNearbyPush: false,
      triggerArrivedPush: false,
      distanceToPickupMeters,
      blockedReason: 'low_gps_accuracy',
    };
  }

  let nextConsecutiveArrivalReadings = 0;
  let candidateStatus: RideStatus | null = null;

  if (distanceToPickupMeters <= arrivalMeters) {
    nextConsecutiveArrivalReadings = previousConsecutiveArrivalReadings + 1;
    if (nextConsecutiveArrivalReadings >= requiredConsecutive) {
      candidateStatus = 'driver_arrived';
    } else if (currentRank < 3) {
      candidateStatus = 'driver_nearby';
    }
  } else if (distanceToPickupMeters <= proximityMeters) {
    candidateStatus = 'driver_nearby';
  } else {
    candidateStatus = 'driver_en_route';
  }

  const candidateRank = candidateStatus ? APPROACH_RANK[candidateStatus] ?? 0 : 0;
  const nextStatus = candidateRank > currentRank ? candidateStatus : null;

  const triggerNearbyPush =
    distanceToPickupMeters <= proximityMeters &&
    !ride.proximityNotifiedAt &&
    nextStatus !== 'driver_arrived';

  const triggerArrivedPush =
    nextStatus === 'driver_arrived' && !ride.arrivedNotifiedAt;

  return {
    nextStatus,
    nextConsecutiveArrivalReadings,
    triggerNearbyPush,
    triggerArrivedPush,
    distanceToPickupMeters,
  };
}

export interface DestinationProximityAlertResult {
  triggerDestinationAlert: boolean;
  distanceToDestMeters: number;
}

/**
 * Evaluates whether the passenger should receive the "arriving at destination" alert
 * (<= 1.5 km by default) to re-activate high-precision arrival monitoring after highway eco mode.
 */
export function evaluateDestinationProximityAlert(params: {
  ride: Pick<Ride, 'id' | 'status' | 'destination'>;
  driverLocation: { lat: number; lng: number };
  gpsAccuracyMeters?: number | null;
  gpsSource: 'gps' | 'default';
  alreadyNotified: boolean;
  settings?: Partial<TariffSettings>;
  destinationProximityMeters?: number;
}): DestinationProximityAlertResult {
  const {
    ride,
    driverLocation,
    gpsAccuracyMeters,
    gpsSource,
    alreadyNotified,
    settings,
    destinationProximityMeters = DEFAULT_DESTINATION_PROXIMITY_METERS,
  } = params;

  const distanceToDestMeters = calculateDirectDistanceMeters(driverLocation, ride.destination);
  if (ride.status !== 'in_progress' || alreadyNotified) {
    return { triggerDestinationAlert: false, distanceToDestMeters };
  }

  const maxAccuracy = settings?.maxGpsAccuracyMeters ?? 100;
  if (gpsSource !== 'gps' || !isGpsAccuracyAcceptable(gpsAccuracyMeters, maxAccuracy)) {
    return { triggerDestinationAlert: false, distanceToDestMeters };
  }

  return {
    triggerDestinationAlert: distanceToDestMeters <= destinationProximityMeters,
    distanceToDestMeters,
  };
}

/**
 * 5.7 OSRM Route & ETA deduplication gate: avoids redundant external routing calls on tiny GPS jitter.
 */
export function shouldRefreshRoadRouteEstimate(params: {
  origin: { lat: number; lng: number } | null;
  destination: { lat: number; lng: number } | null;
  lastOrigin: { lat: number; lng: number } | null;
  lastDestination: { lat: number; lng: number } | null;
  lastFetchedAtMs: number | null;
  nowMs: number;
  minMoveMeters?: number;
  minIntervalMs?: number;
}): boolean {
  const {
    origin,
    destination,
    lastOrigin,
    lastDestination,
    lastFetchedAtMs,
    nowMs,
    minMoveMeters = DEFAULT_ROUTE_RECALC_MIN_MOVE_METERS,
    minIntervalMs = DEFAULT_ROUTE_RECALC_MIN_INTERVAL_MS,
  } = params;

  if (!origin || !destination) return false;
  if (!lastOrigin || !lastDestination || lastFetchedAtMs === null) return true;

  const destShift = calculateDirectDistanceMeters(destination, lastDestination);
  if (destShift >= 50) return true;

  const originShift = calculateDirectDistanceMeters(origin, lastOrigin);
  const elapsedMs = Math.max(0, nowMs - lastFetchedAtMs);

  return originShift >= minMoveMeters && elapsedMs >= minIntervalMs;
}

export interface StaleLocationState {
  stale: boolean;
  ageSeconds: number | null;
  message: string | null;
}

export const PASSENGER_LOCATION_UNAVAILABLE_MESSAGE =
  'A localização do motorista está temporariamente indisponível. Aguarde enquanto atualizamos as informações.';

export const DRIVER_WAITING_LOCATION_MESSAGE = 'Aguardando atualização da localização.';

export const BOARDING_CONFIRMATION_WINDOW_MS = 90_000;

/**
 * 5.8 Detects outdated or missing location timestamps so passengers never see stale positions as live.
 * Technical ageSeconds stays available internally/Admin; user-facing copy stays neutral and non-technical.
 */
export function isTrackingLocationStale(
  updatedAtIso?: string | null,
  nowMs = Date.now(),
  thresholdSeconds = DEFAULT_STALE_LOCATION_THRESHOLD_SEC
): StaleLocationState {
  if (!updatedAtIso) {
    return {
      stale: true,
      ageSeconds: null,
      message: PASSENGER_LOCATION_UNAVAILABLE_MESSAGE,
    };
  }
  const parsed = new Date(updatedAtIso).getTime();
  if (Number.isNaN(parsed)) {
    return {
      stale: true,
      ageSeconds: null,
      message: PASSENGER_LOCATION_UNAVAILABLE_MESSAGE,
    };
  }
  const ageSeconds = Math.max(0, Math.round((nowMs - parsed) / 1000));
  if (ageSeconds > thresholdSeconds) {
    return {
      stale: true,
      ageSeconds,
      message: PASSENGER_LOCATION_UNAVAILABLE_MESSAGE,
    };
  }
  return {
    stale: false,
    ageSeconds,
    message: null,
  };
}

/**
 * Technical BR timestamp helper used strictly in Admin diagnostics.
 */
export function formatLastGpsUpdateBR(iso?: string | null): string {
  if (!iso) return 'Aguardando GPS';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Aguardando GPS';
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(d);
}

/**
 * Centralized professional, non-technical status messages for the Passenger live tracking card.
 */
export function formatPassengerTrackingStatusMessage(params: {
  status: RideStatus;
  etaMinutes?: number | null;
  etaAvailable?: boolean;
  distanceMeters?: number | null;
  isLocationUnavailable?: boolean;
}): { headline: string; detail: string } {
  const {
    status,
    etaMinutes = null,
    etaAvailable = false,
    isLocationUnavailable = false,
  } = params;

  const validEta =
    etaAvailable && typeof etaMinutes === 'number' && Number.isFinite(etaMinutes) && etaMinutes > 0
      ? Math.max(1, Math.round(etaMinutes))
      : null;

  switch (status) {
    case 'accepted':
    case 'driver_en_route':
    case 'driver_arriving':
      return {
        headline: 'Seu motorista está a caminho do local de embarque.',
        detail: isLocationUnavailable
          ? PASSENGER_LOCATION_UNAVAILABLE_MESSAGE
          : validEta !== null
            ? `Previsão de chegada: ~${validEta} min.`
            : 'Acompanhe o trajeto pelo mapa.',
      };
    case 'driver_nearby':
      return {
        headline: 'Seu motorista está chegando. Fique atento ao local de embarque.',
        detail: isLocationUnavailable
          ? PASSENGER_LOCATION_UNAVAILABLE_MESSAGE
          : validEta !== null
            ? `Previsão de chegada: ~${validEta} min.`
            : 'Prepare-se para o embarque.',
      };
    case 'driver_arrived':
      return {
        headline: 'Seu motorista chegou ao local de embarque.',
        detail: 'Encontre o motorista no ponto de embarque informado.',
      };
    case 'in_progress':
      return {
        headline: 'Boa viagem! Você está a caminho do seu destino.',
        detail: isLocationUnavailable
          ? PASSENGER_LOCATION_UNAVAILABLE_MESSAGE
          : validEta !== null
            ? `Chegada prevista ao destino em ~${validEta} min.`
            : 'Aproveite sua viagem com o PiraMobi.',
      };
    case 'completed':
      return {
        headline: 'Corrida concluída!',
        detail: 'Obrigado por viajar com o PiraMobi.',
      };
    default:
      return {
        headline: 'Procurando motorista disponível.',
        detail: 'Aguarde enquanto conectamos você a um motorista próximo.',
      };
  }
}

/**
 * Centralized professional, non-technical status messages for the Driver active ride card.
 */
export function formatDriverTrackingStatusMessage(params: {
  status: RideStatus;
  hasLiveLocation?: boolean;
  isOnline?: boolean;
  startedAtIso?: string | null;
  nowMs?: number;
  justBoarded?: boolean;
}): { headline: string; detail: string; isWaitingLocation: boolean } {
  const {
    status,
    hasLiveLocation = true,
    isOnline = true,
    startedAtIso = null,
    nowMs = Date.now(),
    justBoarded,
  } = params;

  const isWaitingLocation = !hasLiveLocation;

  switch (status) {
    case 'accepted':
    case 'driver_en_route':
    case 'driver_arriving':
      return {
        headline: 'Navegue até o endereço de embarque do passageiro.',
        detail: !isOnline
          ? 'Modo offline ativo. A rota salva continua disponível na tela.'
          : isWaitingLocation
            ? DRIVER_WAITING_LOCATION_MESSAGE
            : 'Siga o trajeto indicado no mapa até o ponto de encontro.',
        isWaitingLocation,
      };
    case 'driver_nearby':
      return {
        headline: 'Você está próximo do passageiro.',
        detail: !isOnline
          ? 'Modo offline ativo. A rota salva continua disponível na tela.'
          : isWaitingLocation
            ? DRIVER_WAITING_LOCATION_MESSAGE
            : 'Aproxime-se do ponto de embarque informado.',
        isWaitingLocation,
      };
    case 'driver_arrived':
      return {
        headline: 'Você chegou ao local de embarque.',
        detail: 'Aguarde o passageiro e confirme o embarque ao iniciar a viagem.',
        isWaitingLocation: false,
      };
    case 'in_progress': {
      const startedMs = startedAtIso ? new Date(startedAtIso).getTime() : NaN;
      const withinBoardingWindow =
        typeof justBoarded === 'boolean'
          ? justBoarded
          : Number.isNaN(startedMs) || Math.max(0, nowMs - startedMs) <= BOARDING_CONFIRMATION_WINDOW_MS;

      return {
        headline: withinBoardingWindow
          ? 'Embarque confirmado. Siga para o destino.'
          : 'Viagem em andamento.',
        detail: !isOnline
          ? 'Modo offline ativo. Siga a rota salva até o destino.'
          : isWaitingLocation
            ? DRIVER_WAITING_LOCATION_MESSAGE
            : withinBoardingWindow
              ? 'Viagem em andamento.'
              : 'Siga a rota até o endereço de destino.',
        isWaitingLocation,
      };
    }
    case 'completed':
      return {
        headline: 'Corrida concluída.',
        detail: 'A viagem foi finalizada com sucesso.',
        isWaitingLocation: false,
      };
    default:
      return {
        headline: DRIVER_WAITING_LOCATION_MESSAGE,
        detail: 'Acompanhando informações da corrida.',
        isWaitingLocation: true,
      };
  }
}

export function formatDriverStandbyLocationStatus(params: {
  hasLiveLocation: boolean;
  backgroundHeadline?: string;
  backgroundMessage: string;
}): { headline: string; detail: string } {
  if (!params.hasLiveLocation) {
    return {
      headline: DRIVER_WAITING_LOCATION_MESSAGE,
      detail: 'Ative a localização do dispositivo para acompanhar sua posição no mapa.',
    };
  }
  return {
    headline: params.backgroundHeadline || 'Localização ativa',
    detail: params.backgroundMessage,
  };
}

export interface TrackingConsumptionReport {
  trackedRidesCount: number;
  totalUpdates: number;
  totalSkippedWrites: number;
  totalGpsFailures: number;
  totalNotificationsSent: number;
  avgUpdatesPerRide: number | null;
  avgIntervalSeconds: number | null;
  estimatedTotalWrites: number;
  estimatedTotalReads: number;
  estimatedCostPer1kRidesUsd: number | null;
  methodologyNote: string;
}

/**
 * 5.11 Computes real aggregate tracking consumption telemetry from persisted ride metrics
 * and active live tracking documents — zero full-collection coordinate scans.
 */
export function computeTrackingConsumptionReport(
  rides: Pick<Ride, 'id' | 'status' | 'trackingMetrics'>[],
  activeLiveTrackings: RideLiveTracking[] = []
): TrackingConsumptionReport {
  const byRideId = new Map<string, {
    updates: number;
    skipped: number;
    failures: number;
    notifications: number;
    avgIntervalSec: number | null;
    writes: number;
    reads: number;
  }>();

  for (const ride of rides) {
    if (!ride.trackingMetrics) continue;
    const m = ride.trackingMetrics;
    byRideId.set(ride.id, {
      updates: m.updatesCount || 0,
      skipped: m.skippedCount || 0,
      failures: m.gpsFailuresCount || 0,
      notifications: m.notificationsSentCount || 0,
      avgIntervalSec: m.avgIntervalSeconds > 0 ? m.avgIntervalSeconds : null,
      writes: m.estimatedWrites || m.updatesCount || 0,
      reads: m.estimatedReads || (m.updatesCount || 0) + 1,
    });
  }

  for (const lt of activeLiveTrackings) {
    const avgSec =
      lt.intervalCount > 0 ? Number((lt.intervalSumMs / lt.intervalCount / 1000).toFixed(1)) : null;
    const writes = lt.updatesCount + lt.notificationsSentCount + 1;
    const reads = lt.updatesCount + 2;
    byRideId.set(lt.rideId, {
      updates: lt.updatesCount,
      skipped: lt.skippedStaticCount + lt.skippedLowAccuracyCount,
      failures: lt.gpsFailuresCount,
      notifications: lt.notificationsSentCount,
      avgIntervalSec: avgSec,
      writes,
      reads,
    });
  }

  const entries = Array.from(byRideId.values());
  if (entries.length === 0) {
    return {
      trackedRidesCount: 0,
      totalUpdates: 0,
      totalSkippedWrites: 0,
      totalGpsFailures: 0,
      totalNotificationsSent: 0,
      avgUpdatesPerRide: null,
      avgIntervalSeconds: null,
      estimatedTotalWrites: 0,
      estimatedTotalReads: 0,
      estimatedCostPer1kRidesUsd: null,
      methodologyNote:
        'Aguardando corridas com telemetria ativa. Cálculo baseado exclusivamente em contadores por corrida em `rideTracking/{rideId}` e `rides.trackingMetrics` (sem varredura histórica).',
    };
  }

  const totalUpdates = entries.reduce((s, e) => s + e.updates, 0);
  const totalSkippedWrites = entries.reduce((s, e) => s + e.skipped, 0);
  const totalGpsFailures = entries.reduce((s, e) => s + e.failures, 0);
  const totalNotificationsSent = entries.reduce((s, e) => s + e.notifications, 0);
  const estimatedTotalWrites = entries.reduce((s, e) => s + e.writes, 0);
  const estimatedTotalReads = entries.reduce((s, e) => s + e.reads, 0);

  const intervals = entries
    .map((e) => e.avgIntervalSec)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  const avgIntervalSeconds =
    intervals.length > 0
      ? Number((intervals.reduce((s, v) => s + v, 0) / intervals.length).toFixed(1))
      : null;

  const avgUpdatesPerRide = Number((totalUpdates / entries.length).toFixed(1));
  const avgWritesPerRide = estimatedTotalWrites / entries.length;
  const avgReadsPerRide = estimatedTotalReads / entries.length;
  // Firestore Blaze reference ($0.18 / 100k writes, $0.06 / 100k reads)
  const costPer1kRides =
    ((avgWritesPerRide * 1000) / 100_000) * 0.18 + ((avgReadsPerRide * 1000) / 100_000) * 0.06;

  return {
    trackedRidesCount: entries.length,
    totalUpdates,
    totalSkippedWrites,
    totalGpsFailures,
    totalNotificationsSent,
    avgUpdatesPerRide,
    avgIntervalSeconds,
    estimatedTotalWrites,
    estimatedTotalReads,
    estimatedCostPer1kRidesUsd: Number(costPer1kRides.toFixed(4)),
    methodologyNote:
      'Estimativa calculada a partir dos contadores reais por corrida (gravações filtradas em `rideTracking/{rideId}` + marcos + leituras de listener único). Tarifa de referência Firebase Blaze: US$ 0,18/100 mil gravações e US$ 0,06/100 mil leituras (plano Spark gratuito: 20 mil gravações/dia e 50 mil leituras/dia).',
  };
}
