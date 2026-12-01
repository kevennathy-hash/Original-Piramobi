import type { RoadRouteResult } from '../services/routingService';
import type { GeoPointData } from '../types';
import { calculateHaversineKm } from './rideEngine';
import { createPersistentCache, simplifyRouteCoordinates } from './persistentCache';
import { isDegenerateStraightLineGeometry } from './routeNavigation';

export type RideRouteStopPhase = 'pickup' | 'destination';

export interface StoredOfflineRideRoute {
  rideId: string;
  phase: RideRouteStopPhase;
  coordinates: [number, number][];
  distanceKm: number;
  durationMinutes: number | null;
  savedAtMs: number;
}

const offlineRideRouteStorage = createPersistentCache<StoredOfflineRideRoute>({
  storageKey: 'piramobi_offline_ride_routes_v1',
  maxEntries: 12,
  ttlMs: 24 * 60 * 60 * 1000,
});

function buildKey(rideId: string, phase: RideRouteStopPhase): string {
  return `${rideId}:${phase}`;
}

export function saveOfflineRideRoute(params: {
  rideId: string;
  phase: RideRouteStopPhase;
  route: RoadRouteResult;
  nowMs?: number;
}): void {
  const { rideId, phase, route, nowMs = Date.now() } = params;
  if (
    !rideId ||
    route.source !== 'road' ||
    !Array.isArray(route.coordinates) ||
    isDegenerateStraightLineGeometry(route.coordinates)
  ) {
    return;
  }
  offlineRideRouteStorage.set(
    buildKey(rideId, phase),
    {
      rideId,
      phase,
      coordinates: simplifyRouteCoordinates(route.coordinates, 360),
      distanceKm: route.distanceKm,
      durationMinutes: route.durationMinutes,
      savedAtMs: nowMs,
    },
    nowMs
  );
}

export function loadOfflineRideRoute(
  rideId: string,
  phase: RideRouteStopPhase,
  nowMs = Date.now()
): StoredOfflineRideRoute | null {
  if (!rideId) return null;
  const hit = offlineRideRouteStorage.get(buildKey(rideId, phase), nowMs);
  if (
    !hit ||
    !Array.isArray(hit.coordinates) ||
    isDegenerateStraightLineGeometry(hit.coordinates)
  ) {
    return null;
  }
  return hit;
}

/**
 * Finds the nearest vertex on a cached road polyline to the driver's live GPS point
 * and returns [driverPoint, ...remainingPolyline] so offline navigation remains anchored
 * to the driver's current progress without losing the saved road geometry.
 */
export function sliceRemainingRouteFromDriver(
  coordinates: [number, number][],
  driverPoint: Pick<GeoPointData, 'lat' | 'lng'> | null | undefined
): [number, number][] {
  if (!Array.isArray(coordinates) || coordinates.length < 2) {
    return coordinates;
  }
  if (!driverPoint || !Number.isFinite(driverPoint.lat) || !Number.isFinite(driverPoint.lng)) {
    return coordinates;
  }

  let bestIndex = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < coordinates.length; i++) {
    const [lat, lng] = coordinates[i];
    const dLat = lat - driverPoint.lat;
    const dLng = lng - driverPoint.lng;
    const distSq = dLat * dLat + dLng * dLng;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestIndex = i;
    }
  }

  // If driver is more than ~25km away from any point on the cached polyline, keep full route
  if (bestDistSq > 0.06) {
    return coordinates;
  }

  const tail = coordinates.slice(Math.min(bestIndex, coordinates.length - 2));
  return [[driverPoint.lat, driverPoint.lng], ...tail];
}

/**
 * Prevents offline/transient OSRM failures from wiping out a previously fetched or locally
 * stored road polyline. Computes updated remaining distance via Haversine when offline.
 */
export function resolveOfflineResilientRoute(params: {
  liveRoute: RoadRouteResult | null;
  fallbackStoredRoute: StoredOfflineRideRoute | null;
  origin: Pick<GeoPointData, 'lat' | 'lng'> | null | undefined;
  destination: Pick<GeoPointData, 'lat' | 'lng'> | null | undefined;
}): {
  route: RoadRouteResult | null;
  usingOfflineSavedRoute: boolean;
} {
  const { liveRoute, fallbackStoredRoute, origin, destination } = params;

  if (
    liveRoute &&
    liveRoute.source === 'road' &&
    !isDegenerateStraightLineGeometry(liveRoute.coordinates)
  ) {
    return { route: liveRoute, usingOfflineSavedRoute: false };
  }

  if (
    fallbackStoredRoute &&
    !isDegenerateStraightLineGeometry(fallbackStoredRoute.coordinates)
  ) {
    const remainingCoords = sliceRemainingRouteFromDriver(
      fallbackStoredRoute.coordinates,
      origin
    );
    const remainingKm =
      origin && destination
        ? calculateHaversineKm(origin, destination)
        : fallbackStoredRoute.distanceKm;

    return {
      route: {
        distanceKm: remainingKm,
        durationMinutes: fallbackStoredRoute.durationMinutes,
        coordinates: remainingCoords,
        source: 'road',
      },
      usingOfflineSavedRoute: true,
    };
  }

  return { route: liveRoute, usingOfflineSavedRoute: false };
}
