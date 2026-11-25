import type { ResolvedMapZoomMode } from './mapFraming';

export type MapVisualStyle = 'uber' | 'satellite';
export type MapThemeMode = 'light' | 'dark';

export interface MapTileConfig {
  baseUrl: string;
  labelsOverlayUrl?: string;
  roadsOverlayUrl?: string;
  attribution: string;
  maxZoom: number;
}

export const OPENFREEMAP_STYLES = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
} as const;

export function selectOpenFreeMapStyleOrSpec(params: {
  style: MapVisualStyle;
  theme: MapThemeMode;
}): string | Record<string, unknown> {
  if (params.style === 'satellite') {
    return {
      version: 8,
      sources: {
        esriImagery: {
          type: 'raster',
          tiles: [
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          ],
          tileSize: 256,
          maxzoom: 19,
          attribution: '&copy; Esri',
        },
        esriTransport: {
          type: 'raster',
          tiles: [
            'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
          ],
          tileSize: 256,
          maxzoom: 19,
        },
        esriPlaces: {
          type: 'raster',
          tiles: [
            'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
          ],
          tileSize: 256,
          maxzoom: 19,
        },
      },
      layers: [
        {
          id: 'esri-imagery-layer',
          type: 'raster',
          source: 'esriImagery',
        },
        {
          id: 'esri-transport-layer',
          type: 'raster',
          source: 'esriTransport',
          paint: { 'raster-opacity': 0.85 },
        },
        {
          id: 'esri-places-layer',
          type: 'raster',
          source: 'esriPlaces',
          paint: { 'raster-opacity': 0.95 },
        },
      ],
    };
  }

  return params.theme === 'dark' ? OPENFREEMAP_STYLES.dark : OPENFREEMAP_STYLES.light;
}

/**
 * Watermark-free, zero-API-key fallback tile configuration for Leaflet
 * when WebGL is unavailable on older devices.
 */
export function selectMapTileConfig(params: {
  style: MapVisualStyle;
  theme: MapThemeMode;
}): MapTileConfig {
  if (params.style === 'satellite') {
    return {
      baseUrl:
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      roadsOverlayUrl:
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
      labelsOverlayUrl:
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      attribution: '&copy; Esri &copy; OpenStreetMap',
      maxZoom: 19,
    };
  }

  if (params.theme === 'dark') {
    return {
      baseUrl:
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      labelsOverlayUrl:
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
      attribution: '&copy; Esri &copy; OpenStreetMap',
      maxZoom: 16,
    };
  }

  return {
    baseUrl:
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri &copy; OpenStreetMap',
    maxZoom: 19,
  };
}

export function toLngLatCoordinates(
  points: [number, number][]
): [number, number][] {
  return points.map(([lat, lng]) => [lng, lat]);
}

export function resolveMapCameraPitch(params: {
  is3DEnabled: boolean;
  zoomMode: ResolvedMapZoomMode;
}): number {
  if (!params.is3DEnabled) return 0;
  if (params.zoomMode === 'full_route') return 18;
  return 42;
}

/**
 * Calculates clockwise bearing in degrees (0 = North, 90 = East, 180 = South, 270 = West).
 */
export function calculateBearingDegrees(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number }
): number {
  const latDiff = Math.abs(to.lat - from.lat);
  const lngDiff = Math.abs(to.lng - from.lng);
  if (latDiff < 1e-6 && lngDiff < 1e-6) return 0;

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;

  const phi1 = toRad(from.lat);
  const phi2 = toRad(to.lat);
  const dLambda = toRad(to.lng - from.lng);

  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);

  const theta = toDeg(Math.atan2(y, x));
  return (theta + 360) % 360;
}

/**
 * Resolves the closest tangent heading for the assigned driver icon along an active route
 * or from movement delta, defaulting gracefully when stationary.
 */
export function resolveVehicleHeading(params: {
  current?: { lat: number; lng: number } | null;
  previous?: { lat: number; lng: number } | null;
  target?: { lat: number; lng: number } | null;
  routePoints?: [number, number][] | null;
  fallbackHeading?: number;
}): number {
  const { current, previous, target, routePoints, fallbackHeading = 28 } = params;
  if (!current) return fallbackHeading;

  if (previous) {
    const moved =
      Math.hypot(current.lat - previous.lat, current.lng - previous.lng) > 0.00004;
    if (moved) {
      return calculateBearingDegrees(previous, current);
    }
  }

  if (routePoints && routePoints.length >= 2) {
    let closestIdx = 0;
    let minDist = Infinity;
    for (let i = 0; i < routePoints.length; i += 1) {
      const [lat, lng] = routePoints[i];
      const d = Math.hypot(lat - current.lat, lng - current.lng);
      if (d < minDist) {
        minDist = d;
        closestIdx = i;
      }
    }
    const nextIdx = Math.min(routePoints.length - 1, closestIdx + 1);
    const prevIdx = Math.max(0, nextIdx - 1);
    if (nextIdx !== prevIdx) {
      return calculateBearingDegrees(
        { lat: routePoints[prevIdx][0], lng: routePoints[prevIdx][1] },
        { lat: routePoints[nextIdx][0], lng: routePoints[nextIdx][1] }
      );
    }
  }

  if (target) {
    return calculateBearingDegrees(current, target);
  }

  return fallbackHeading;
}

/**
 * Formats an address into a concise Uber-style floating map tag label.
 */
export function formatCompactMapLabel(address?: string | null, fallback = 'Ponto'): string {
  const raw = (address || '').trim();
  if (!raw) return fallback;
  const firstSegment = raw.split(',')[0].split(' - ')[0].trim();
  const base = firstSegment || raw;
  if (base.length <= 24) return base;
  return `${base.slice(0, 21).trimEnd()}...`;
}

/**
 * Deterministic pseudo-heading for idle street vehicles based on driver uid so vehicles
 * appear naturally oriented on streets rather than all pointing straight North.
 */
export function computeDeterministicStreetBearing(uid: string): number {
  let hash = 0;
  for (let i = 0; i < uid.length; i += 1) {
    hash = (hash * 31 + uid.charCodeAt(i)) % 360;
  }
  return hash;
}

/**
 * Only render the blue user GPS pulse when real device GPS is active (`gpsSource === 'gps'`)
 * and not already represented by the user's own vehicle icon at the exact same coordinates.
 */
export function shouldShowUserGpsDot(params: {
  gpsSource?: 'gps' | 'default';
  center: { lat: number; lng: number };
  driverLocation?: { lat: number; lng: number } | null;
}): boolean {
  if (params.gpsSource !== 'gps') return false;
  if (
    params.driverLocation &&
    Math.abs(params.driverLocation.lat - params.center.lat) < 0.00015 &&
    Math.abs(params.driverLocation.lng - params.center.lng) < 0.00015
  ) {
    return false;
  }
  return true;
}
