import type { GeoPointData } from '../types';

export interface OsrmRouteStep {
  name?: string;
  ref?: string;
  distance?: number;
  duration?: number;
  mode?: string;
}

export interface OsrmRouteCandidate {
  distance?: number;
  duration?: number;
  geometry?: {
    type?: string;
    coordinates?: [number, number][]; // GeoJSON [lng, lat]
  };
  legs?: Array<{
    steps?: OsrmRouteStep[];
  }>;
}

export type StepSurfaceClassification = 'paved' | 'unpaved' | 'unknown';

export interface EvaluatedOsrmCandidate {
  index: number;
  candidate: OsrmRouteCandidate;
  totalDistanceMeters: number;
  totalUnpavedMeters: number;
  initialUnpavedMeters: number;
  postExitUnpavedMeters: number;
  startsOnUnpaved: boolean;
  hasPavedSegment: boolean;
}

export interface SelectedOsrmRouteMeta {
  candidate: OsrmRouteCandidate;
  includesUnpavedSegment: boolean;
  startedOnUnpaved: boolean;
  avoidedUnpavedAlternative: boolean;
}

const UNPAVED_ROAD_KEYWORDS = [
  'estrada de terra',
  'estrada vicinal',
  'vicinal',
  'ramal',
  'picarra',
  'chao batido',
  'cascalho',
  'estrada de barro',
  'nao pavimentada',
  'sem pavimentacao',
  'sem asfalto',
  'estrada rural',
  'estrada fazenda',
  'fazenda',
  'povoado',
  'assentamento',
  'gleba',
  'unpaved',
  'dirt',
  'gravel',
  'track',
];

const PAVED_ROAD_PATTERN =
  /\b(br|ma|rodovia|avenida|av|rua|travessa|alameda|praca|viaduto|anel viario)\b/i;

function normalizeRoadLabel(raw?: string): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[-_,./]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Classifies an OSRM route step as paved, unpaved/dirt, or unknown using
 * OpenStreetMap road names/refs and realistic speed-based rural heuristics.
 */
export function classifyStepUnpavedRisk(step: OsrmRouteStep): StepSurfaceClassification {
  const combinedLabel = normalizeRoadLabel(`${step.name || ''} ${step.ref || ''}`);
  if (combinedLabel) {
    for (const kw of UNPAVED_ROAD_KEYWORDS) {
      if (combinedLabel.includes(kw)) {
        return 'unpaved';
      }
    }
    if (PAVED_ROAD_PATTERN.test(combinedLabel)) {
      return 'paved';
    }
  }

  const distance = typeof step.distance === 'number' && Number.isFinite(step.distance) ? step.distance : 0;
  const duration = typeof step.duration === 'number' && Number.isFinite(step.duration) ? step.duration : 0;

  if (distance >= 250 && duration > 0) {
    const speedMps = distance / duration;
    // Unnamed rural segments moving slower than ~23 km/h in OSM typically indicate dirt tracks
    if (!combinedLabel && speedMps < 6.4) {
      return 'unpaved';
    }
    if (speedMps >= 9.0) {
      return 'paved';
    }
  }

  return combinedLabel ? 'paved' : 'unknown';
}

export function evaluateOsrmCandidateSurface(
  candidate: OsrmRouteCandidate,
  index: number
): EvaluatedOsrmCandidate {
  const steps: OsrmRouteStep[] = [];
  if (Array.isArray(candidate.legs)) {
    for (const leg of candidate.legs) {
      if (Array.isArray(leg.steps)) {
        steps.push(...leg.steps);
      }
    }
  }

  let totalUnpavedMeters = 0;
  let initialUnpavedMeters = 0;
  let postExitUnpavedMeters = 0;
  let reachedPavedRoad = false;
  let startsOnUnpaved = false;
  let cumulativeMeters = 0;

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const stepDist =
      typeof step.distance === 'number' && Number.isFinite(step.distance) && step.distance > 0
        ? step.distance
        : 0;
    const surface = classifyStepUnpavedRisk(step);

    if (surface === 'unpaved') {
      totalUnpavedMeters += stepDist;
      if (!reachedPavedRoad && cumulativeMeters <= 400) {
        if (i === 0 || cumulativeMeters <= 120) {
          startsOnUnpaved = true;
        }
        initialUnpavedMeters += stepDist;
      } else {
        postExitUnpavedMeters += stepDist;
      }
    } else if (surface === 'paved' && stepDist >= 50) {
      reachedPavedRoad = true;
    }

    cumulativeMeters += stepDist;
  }

  const totalDistanceMeters =
    typeof candidate.distance === 'number' && Number.isFinite(candidate.distance) && candidate.distance > 0
      ? candidate.distance
      : cumulativeMeters;

  return {
    index,
    candidate,
    totalDistanceMeters,
    totalUnpavedMeters,
    initialUnpavedMeters,
    postExitUnpavedMeters,
    startsOnUnpaved,
    hasPavedSegment: reachedPavedRoad || totalUnpavedMeters === 0,
  };
}

/**
 * Selects the best OSRM candidate route:
 * - Avoids dirt/unpaved roads whenever a reasonable paved route exists.
 * - If the driver/origin is already on a dirt road (`startsOnUnpaved`), continues smoothly along
 *   the dirt road until reaching paved highways (preferring minimal post-exit dirt segments)
 *   and NEVER fails or stalls routing.
 */
export function selectBestOsrmRouteCandidate(
  routes: OsrmRouteCandidate[]
): SelectedOsrmRouteMeta | null {
  const validRoutes = routes.filter(
    (r) => Array.isArray(r.geometry?.coordinates) && r.geometry.coordinates.length >= 2
  );
  if (validRoutes.length === 0) return null;

  const evaluated = validRoutes.map((r, idx) => evaluateOsrmCandidateSurface(r, idx));
  const primary = evaluated[0];
  const minDistance = Math.min(...evaluated.map((e) => e.totalDistanceMeters || Infinity));

  const originAlreadyOnDirt =
    primary.startsOnUnpaved || evaluated.every((e) => e.totalUnpavedMeters > 0 && e.startsOnUnpaved);

  // Filter out extreme detours (> +45% + 1.5km over shortest path)
  const maxAllowedDetourMeters =
    Number.isFinite(minDistance) && minDistance > 0 ? minDistance * 1.45 + 1500 : Infinity;

  const reasonableCandidates = evaluated.filter(
    (e) => e.totalDistanceMeters <= maxAllowedDetourMeters
  );
  const pool = reasonableCandidates.length > 0 ? reasonableCandidates : evaluated;

  let chosen = primary;

  if (originAlreadyOnDirt) {
    // Already on dirt road: pick route that exits to pavement cleanly (lowest post-exit dirt)
    chosen = [...pool].sort((a, b) => {
      if (a.postExitUnpavedMeters !== b.postExitUnpavedMeters) {
        return a.postExitUnpavedMeters - b.postExitUnpavedMeters;
      }
      const aDur = a.candidate.duration ?? Infinity;
      const bDur = b.candidate.duration ?? Infinity;
      if (aDur !== bDur) return aDur - bDur;
      return a.totalDistanceMeters - b.totalDistanceMeters;
    })[0];
  } else {
    // Normal origin: strongly avoid dirt roads whenever a paved alternative exists
    chosen = [...pool].sort((a, b) => {
      const aHasDirt = a.totalUnpavedMeters > 0 ? 1 : 0;
      const bHasDirt = b.totalUnpavedMeters > 0 ? 1 : 0;
      if (aHasDirt !== bHasDirt) return aHasDirt - bHasDirt;
      if (a.totalUnpavedMeters !== b.totalUnpavedMeters) {
        return a.totalUnpavedMeters - b.totalUnpavedMeters;
      }
      const aDur = a.candidate.duration ?? Infinity;
      const bDur = b.candidate.duration ?? Infinity;
      if (aDur !== bDur) return aDur - bDur;
      return a.totalDistanceMeters - b.totalDistanceMeters;
    })[0];
  }

  return {
    candidate: chosen.candidate,
    includesUnpavedSegment: chosen.totalUnpavedMeters > 0,
    startedOnUnpaved: originAlreadyOnDirt,
    avoidedUnpavedAlternative:
      chosen.index !== 0 &&
      primary.totalUnpavedMeters > chosen.totalUnpavedMeters,
  };
}

/**
 * Computes minimum perpendicular distance in meters from `point` to a [lat, lng][] polyline.
 */
export function calculateDistanceToPolylineMeters(
  point: Pick<GeoPointData, 'lat' | 'lng'>,
  polyline: [number, number][] | null | undefined
): number {
  if (!Array.isArray(polyline) || polyline.length < 2) {
    return Infinity;
  }
  const latScale = 111_320;
  const lngScale = 111_320 * Math.max(0.1, Math.cos((point.lat * Math.PI) / 180));
  const px = point.lng * lngScale;
  const py = point.lat * latScale;

  let minDistSq = Infinity;

  for (let i = 0; i < polyline.length - 1; i++) {
    const [aLat, aLng] = polyline[i];
    const [bLat, bLng] = polyline[i + 1];
    const ax = aLng * lngScale;
    const ay = aLat * latScale;
    const bx = bLng * lngScale;
    const by = bLat * latScale;

    const abx = bx - ax;
    const aby = by - ay;
    const abLenSq = abx * abx + aby * aby;

    let projX = ax;
    let projY = ay;
    if (abLenSq > 0.0001) {
      const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / abLenSq));
      projX = ax + t * abx;
      projY = ay + t * aby;
    }

    const dx = px - projX;
    const dy = py - projY;
    const distSq = dx * dx + dy * dy;
    if (distSq < minDistSq) {
      minDistSq = distSq;
    }
  }

  return Number.isFinite(minDistSq) ? Math.round(Math.sqrt(minDistSq)) : Infinity;
}

export interface OffRouteEvaluation {
  offRoute: boolean;
  distanceToRouteMeters: number;
  reason: 'no_route' | 'low_gps_accuracy' | 'cooldown' | 'on_route' | 'off_route_threshold';
}

/**
 * Determines whether the driver has missed a turn/entrance and gone off-route
 * and needs an immediate route recalculation.
 */
export function evaluateOffRouteRecalculation(params: {
  driverPoint: Pick<GeoPointData, 'lat' | 'lng'>;
  routeCoordinates: [number, number][] | null | undefined;
  lastRecalcAtMs?: number | null;
  nowMs?: number;
  thresholdMeters?: number;
  minCooldownMs?: number;
  gpsAccuracyMeters?: number;
}): OffRouteEvaluation {
  const {
    driverPoint,
    routeCoordinates,
    lastRecalcAtMs = null,
    nowMs = Date.now(),
    thresholdMeters = 55,
    minCooldownMs = 8000,
    gpsAccuracyMeters,
  } = params;

  const dist = calculateDistanceToPolylineMeters(driverPoint, routeCoordinates);
  if (!Number.isFinite(dist)) {
    return { offRoute: false, distanceToRouteMeters: Infinity, reason: 'no_route' };
  }

  // Reject noisy GPS readings (> 100m accuracy) so poor indoor signal doesn't cause spurious recalculations
  if (typeof gpsAccuracyMeters === 'number' && gpsAccuracyMeters > 100) {
    return { offRoute: false, distanceToRouteMeters: dist, reason: 'low_gps_accuracy' };
  }

  const effectiveThreshold =
    typeof gpsAccuracyMeters === 'number' && gpsAccuracyMeters > 30
      ? Math.max(thresholdMeters, Math.round(gpsAccuracyMeters + 20))
      : thresholdMeters;

  if (dist < effectiveThreshold) {
    return { offRoute: false, distanceToRouteMeters: dist, reason: 'on_route' };
  }

  if (lastRecalcAtMs !== null && nowMs - lastRecalcAtMs < minCooldownMs) {
    return { offRoute: false, distanceToRouteMeters: dist, reason: 'cooldown' };
  }

  return { offRoute: true, distanceToRouteMeters: dist, reason: 'off_route_threshold' };
}

export function calculatePolylineEndpointsMeters(
  coordinates: [number, number][] | null | undefined
): number {
  if (!Array.isArray(coordinates) || coordinates.length < 2) return 0;
  const [lat1, lng1] = coordinates[0];
  const [lat2, lng2] = coordinates[coordinates.length - 1];
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * sinLng * sinLng;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Returns true when a polyline collapses into a single straight-line chord across >= minSpanMeters
 * (e.g., 2 endpoints without intermediate street turns), preventing straight-line rendering on the map.
 */
export function isDegenerateStraightLineGeometry(
  coordinates: [number, number][] | null | undefined,
  minSpanMeters = 200
): boolean {
  if (!Array.isArray(coordinates) || coordinates.length < 2) return true;
  const spanMeters = calculatePolylineEndpointsMeters(coordinates);
  if (spanMeters < minSpanMeters) {
    return false;
  }

  const distinct = new Set<string>();
  for (const pt of coordinates) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const lat = Number(pt[0]);
    const lng = Number(pt[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    distinct.add(`${lat.toFixed(5)},${lng.toFixed(5)}`);
    if (distinct.size >= 3) {
      return false;
    }
  }
  return true;
}
