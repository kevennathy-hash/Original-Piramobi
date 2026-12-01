import type { GeoPointData } from '../types';
import {
  createPersistentCache,
  simplifyRouteCoordinates,
} from '../utils/persistentCache';
import { calculateHaversineKm } from '../utils/rideEngine';
import {
  isDegenerateStraightLineGeometry,
  selectBestOsrmRouteCandidate,
  type OsrmRouteCandidate,
} from '../utils/routeNavigation';

export interface RoadRouteResult {
  distanceKm: number;
  durationMinutes: number | null;
  coordinates: [number, number][]; // [lat, lng] pairs for Leaflet
  source: 'road' | 'estimate';
  includesUnpavedSegment?: boolean;
  startedOnUnpaved?: boolean;
  avoidedUnpavedAlternative?: boolean;
}

interface OsrmApiResponse {
  code?: string;
  routes?: OsrmRouteCandidate[];
}

export function clearRoutingInMemoryCaches(): void {
  routeCache.clear();
  geocodeCache.clear();
}

const routeCache = new Map<string, RoadRouteResult>();
const persistentRouteCache = createPersistentCache<RoadRouteResult>({
  storageKey: 'piramobi_route_cache_v1',
  maxEntries: 25,
  ttlMs: 7 * 24 * 60 * 60 * 1000,
});

function makeCacheKey(
  origin: Pick<GeoPointData, 'lat' | 'lng'>,
  destination: Pick<GeoPointData, 'lat' | 'lng'>
): string {
  return `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}->${destination.lat.toFixed(4)},${destination.lng.toFixed(4)}`;
}

/**
 * Pure parser for OSRM GeoJSON route payloads.
 * Converts [lng, lat] GeoJSON coordinates to [lat, lng] for Leaflet.
 */
export function parseOsrmRouteResponse(payload: unknown): RoadRouteResult | null {
  if (!payload || typeof payload !== 'object') return null;
  const data = payload as OsrmApiResponse;
  if (data.code !== 'Ok' || !Array.isArray(data.routes) || data.routes.length === 0) {
    return null;
  }

  const selected = selectBestOsrmRouteCandidate(data.routes);
  if (!selected) return null;

  const best = selected.candidate;
  const rawCoords = best.geometry?.coordinates;
  if (!Array.isArray(rawCoords) || rawCoords.length < 2) {
    return null;
  }

  const coordinates: [number, number][] = rawCoords
    .filter(
      (pt): pt is [number, number] =>
        Array.isArray(pt) &&
        pt.length >= 2 &&
        typeof pt[0] === 'number' &&
        typeof pt[1] === 'number'
    )
    .map(([lng, lat]) => [lat, lng]);

  if (coordinates.length < 2 || isDegenerateStraightLineGeometry(coordinates)) return null;

  const distanceMeters = typeof best.distance === 'number' ? best.distance : 0;
  const durationSeconds = typeof best.duration === 'number' ? best.duration : 0;

  return {
    distanceKm: Math.max(0.5, Number((distanceMeters / 1000).toFixed(1))),
    durationMinutes: durationSeconds > 0 ? Math.max(1, Math.round(durationSeconds / 60)) : null,
    coordinates,
    source: 'road',
    includesUnpavedSegment: selected.includesUnpavedSegment,
    startedOnUnpaved: selected.startedOnUnpaved,
    avoidedUnpavedAlternative: selected.avoidedUnpavedAlternative,
  };
}

/**
 * Formats travel duration in Brazilian Portuguese (e.g., "42 min", "2h 15min").
 */
export function formatDurationBR(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes) || minutes <= 0) return '—';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  return mins > 0 ? `${hours}h ${mins}min` : `${hours}h`;
}

const OSRM_ROUTING_ENDPOINTS = [
  'https://router.project-osrm.org/route/v1/driving',
  'https://routing.openstreetmap.de/routed-car/route/v1/driving',
] as const;

/**
 * Fetches a real driving route along roads using free public OSRM servers (OpenStreetMap data)
 * with automatic multi-provider fallback so mobile drivers stay on real streets.
 */
export async function fetchRoadRoute(
  origin: Pick<GeoPointData, 'lat' | 'lng'>,
  destination: Pick<GeoPointData, 'lat' | 'lng'>,
  signalOrOptions?: AbortSignal | { signal?: AbortSignal; bypassCache?: boolean }
): Promise<RoadRouteResult> {
  const externalSignal =
    signalOrOptions && 'aborted' in signalOrOptions
      ? signalOrOptions
      : signalOrOptions?.signal;
  const bypassCache =
    signalOrOptions && !('aborted' in signalOrOptions)
      ? Boolean(signalOrOptions.bypassCache)
      : false;

  const fallback: RoadRouteResult = {
    distanceKm: calculateHaversineKm(origin, destination),
    durationMinutes: null,
    coordinates: [],
    source: 'estimate',
  };

  // Identical coordinates (< ~10m): skip network call
  if (
    Math.abs(origin.lat - destination.lat) < 0.00008 &&
    Math.abs(origin.lng - destination.lng) < 0.00008
  ) {
    return fallback;
  }

  const key = makeCacheKey(origin, destination);
  if (!bypassCache) {
    const cached = routeCache.get(key);
    if (
      cached &&
      cached.source === 'road' &&
      !isDegenerateStraightLineGeometry(cached.coordinates)
    ) {
      return cached;
    }

    const diskCached = persistentRouteCache.get(key);
    if (
      diskCached &&
      diskCached.source === 'road' &&
      Array.isArray(diskCached.coordinates) &&
      !isDegenerateStraightLineGeometry(diskCached.coordinates)
    ) {
      routeCache.set(key, diskCached);
      return diskCached;
    }
  }

  if (externalSignal?.aborted) {
    return fallback;
  }

  const queryVariants = [
    '?overview=full&geometries=geojson&alternatives=3&steps=true',
    '?overview=full&geometries=geojson&alternatives=3&steps=true&radiuses=250;250',
  ];

  for (const querySuffix of queryVariants) {
    for (const baseEndpoint of OSRM_ROUTING_ENDPOINTS) {
      if (externalSignal?.aborted) return fallback;

      const controller = new AbortController();
      const timeoutId = globalThis.setTimeout(() => controller.abort(), 7500);
      const onExternalAbort = () => controller.abort();
      externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

      try {
        const url = `${baseEndpoint}/${origin.lng},${origin.lat};${destination.lng},${destination.lat}${querySuffix}`;
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) continue;
        const json = await res.json();
        const parsed = parseOsrmRouteResponse(json);
        if (!parsed || isDegenerateStraightLineGeometry(parsed.coordinates)) continue;

        routeCache.set(key, parsed);
        persistentRouteCache.set(key, {
          ...parsed,
          coordinates: simplifyRouteCoordinates(parsed.coordinates, 320),
        });
        return parsed;
      } catch {
        // Try next OSM routing provider unless caller aborted
        if (externalSignal?.aborted) return fallback;
      } finally {
        globalThis.clearTimeout(timeoutId);
        externalSignal?.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  return fallback;
}

/**
 * Strips diacritics/accents and normalizes whitespace for forgiving Brazilian city matching.
 */
export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[-,()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const DESTINATION_QUERY_ALIASES: Record<string, string> = {
  catanhede: 'cantanhede',
  'sao matheus': 'sao mateus do maranhao',
  'sao matheus do maranhao': 'sao mateus do maranhao',
  'sao mateus': 'sao mateus do maranhao',
  matoes: 'matoes do norte',
  miranda: 'miranda do norte',
  itapecuru: 'itapecuru mirim',
};

/**
 * Finds the best matching city from a local GeoPointData list (accent-insensitive).
 */
export function findMatchingMaranhaoDestination(
  query: string,
  catalog: GeoPointData[]
): GeoPointData | null {
  const norm = normalizeSearchText(query);
  if (norm.length < 3) return null;

  // Strip trailing "ma" or "maranhao" if user typed "Sao Luis MA"
  const stripped = norm.replace(/\b(ma|maranhao)\b/g, '').trim();
  const baseTarget = stripped.length >= 3 ? stripped : norm;
  const target = DESTINATION_QUERY_ALIASES[baseTarget] || baseTarget;

  // 1. Exact city name match (before " - MA")
  for (const item of catalog) {
    const cityOnly = normalizeSearchText(item.address.split(' - ')[0]);
    if (cityOnly === target) return item;
  }

  // 2. Unique prefix match (e.g. "sao lu" -> "São Luís - MA (Capital)")
  const prefixMatches = catalog.filter((item) => {
    const cityOnly = normalizeSearchText(item.address.split(' - ')[0]);
    return cityOnly.startsWith(target);
  });
  if (prefixMatches.length === 1) return prefixMatches[0];

  // 3. Unique substring match
  const containsMatches = catalog.filter((item) =>
    normalizeSearchText(item.address).includes(target)
  );
  if (containsMatches.length === 1) return containsMatches[0];

  return null;
}

export interface AddressParts {
  street?: string;
  number?: string;
  neighborhood?: string;
  city: string;
}

/**
 * Formats a structured Brazilian address: "Rua, Número - Bairro, Cidade - MA".
 */
export function formatFullAddressBR(parts: AddressParts): string {
  const street = (parts.street || '').trim();
  const number = (parts.number || '').trim();
  const neighborhood = (parts.neighborhood || '').trim();
  const city = parts.city.trim();

  const streetSegment = street ? (number ? `${street}, ${number}` : street) : '';
  const left = [streetSegment, neighborhood].filter(Boolean).join(' - ');

  if (left && city) return `${left}, ${city}`;
  return left || city;
}

const geocodeCache = new Map<string, GeoPointData | null>();
const persistentGeocodeCache = createPersistentCache<GeoPointData>({
  storageKey: 'piramobi_geocode_cache_v1',
  maxEntries: 40,
  ttlMs: 14 * 24 * 60 * 60 * 1000,
});

/**
 * Free OpenStreetMap Nominatim geocoding scoped to Maranhão, Brazil (no paid API key).
 * Covers all 217 municipalities, streets, neighborhoods, and house numbers in Maranhão.
 */
export async function geocodeMaranhaoAddress(
  query: string,
  signal?: AbortSignal
): Promise<GeoPointData | null> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return null;

  const key = normalizeSearchText(trimmed);
  if (geocodeCache.has(key)) return geocodeCache.get(key) ?? null;

  const diskHit = persistentGeocodeCache.get(key);
  if (diskHit && Number.isFinite(diskHit.lat) && Number.isFinite(diskHit.lng)) {
    geocodeCache.set(key, diskHit);
    return diskHit;
  }

  const searchQuery = /maranh[aã]o|\bma\b/i.test(trimmed)
    ? `${trimmed}, Brasil`
    : `${trimmed}, Maranhão, Brasil`;

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=${encodeURIComponent(
      searchQuery
    )}`;
    const res = await fetch(url, {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const results = (await res.json()) as Array<{
      display_name?: string;
      lat?: string;
      lon?: string;
    }>;
    if (!Array.isArray(results) || results.length === 0) {
      geocodeCache.set(key, null);
      return null;
    }
    const top = results[0];
    const lat = Number(top.lat);
    const lng = Number(top.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    const resolved: GeoPointData = {
      address: trimmed,
      lat,
      lng,
    };
    geocodeCache.set(key, resolved);
    persistentGeocodeCache.set(key, resolved);
    return resolved;
  } catch {
    return null;
  }
}

/**
 * Tries to geocode an exact street/number/neighborhood/city via free Nominatim,
 * falling back to street+city or neighborhood+city if the house number is not mapped in OSM.
 * When anchorCoords is provided, rejects out-of-city false matches (> maxAnchorKm away).
 */
export async function geocodeStructuredMaranhaoAddress(
  parts: AddressParts,
  signal?: AbortSignal,
  anchorCoords?: { lat: number; lng: number } | null,
  maxAnchorKm = 25
): Promise<GeoPointData | null> {
  const isNearAnchor = (pt: GeoPointData | null): pt is GeoPointData => {
    if (!pt) return false;
    if (!anchorCoords) return true;
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const dLat = toRad(pt.lat - anchorCoords.lat);
    const dLng = toRad(pt.lng - anchorCoords.lng);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(anchorCoords.lat)) *
        Math.cos(toRad(pt.lat)) *
        Math.sin(dLng / 2) ** 2;
    const km = 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
    return km <= maxAnchorKm;
  };

  const full = formatFullAddressBR(parts);
  const exact = await geocodeMaranhaoAddress(full, signal);
  if (isNearAnchor(exact)) return { ...exact, address: full };

  if (parts.street?.trim() && parts.city.trim()) {
    const streetCity = `${parts.street.trim()}, ${parts.city.trim()}`;
    const byStreet = await geocodeMaranhaoAddress(streetCity, signal);
    if (isNearAnchor(byStreet)) return { ...byStreet, address: full };
  }

  if (parts.neighborhood?.trim() && parts.city.trim()) {
    const bairroCity = `${parts.neighborhood.trim()}, ${parts.city.trim()}`;
    const byBairro = await geocodeMaranhaoAddress(bairroCity, signal);
    if (isNearAnchor(byBairro)) return { ...byBairro, address: full };
  }

  return null;
}
