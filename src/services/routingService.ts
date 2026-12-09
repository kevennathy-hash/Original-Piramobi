import type { FavoriteAddress, GeoPointData } from '../types';
import {
  buildNominatimQueryVariants,
  extractCityMentionFromQuery,
  formatReverseGeocodeResponse,
  getLocalCatalogSuggestions,
  normalizeSearchText,
  parseNominatimSearchResults,
  rankAndDeduplicateSuggestions,
  type AddressSuggestion,
  type NominatimRawAddress,
  type NominatimRawResult,
  type ReverseGeocodeOutcome,
} from '../utils/addressSearch';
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
  coordinates: [number, number][]; // [lat, lng] pairs for MapLibre/Leaflet
  source: 'road' | 'estimate';
  routeError?: 'no_route' | 'network_unavailable';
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
  suggestionCache.clear();
  reverseGeocodeCache.clear();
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
  return `${origin.lat.toFixed(5)},${origin.lng.toFixed(5)}->${destination.lat.toFixed(5)},${destination.lng.toFixed(5)}`;
}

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

  let explicitNoRoute = false;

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
        const json = (await res.json()) as OsrmApiResponse;
        if (json?.code === 'NoRoute' || json?.code === 'NoSegment') {
          explicitNoRoute = true;
          continue;
        }
        const parsed = parseOsrmRouteResponse(json);
        if (!parsed || isDegenerateStraightLineGeometry(parsed.coordinates)) continue;

        routeCache.set(key, parsed);
        persistentRouteCache.set(key, {
          ...parsed,
          coordinates: simplifyRouteCoordinates(parsed.coordinates, 320),
        });
        return parsed;
      } catch {
        if (externalSignal?.aborted) return fallback;
      } finally {
        globalThis.clearTimeout(timeoutId);
        externalSignal?.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  return explicitNoRoute ? { ...fallback, routeError: 'no_route' } : fallback;
}

export { normalizeSearchText };

const DESTINATION_QUERY_ALIASES: Record<string, string> = {
  catanhede: 'cantanhede',
  'sao matheus': 'sao mateus do maranhao',
  'sao matheus do maranhao': 'sao mateus do maranhao',
  'sao mateus': 'sao mateus do maranhao',
  matoes: 'matoes do norte',
  miranda: 'miranda do norte',
  itapecuru: 'itapecuru mirim',
};

export function findMatchingMaranhaoDestination(
  query: string,
  catalog: GeoPointData[]
): GeoPointData | null {
  const norm = normalizeSearchText(query);
  if (norm.length < 3) return null;

  const stripped = norm.replace(/\b(ma|maranhao)\b/g, '').trim();
  const baseTarget = stripped.length >= 3 ? stripped : norm;
  const target = DESTINATION_QUERY_ALIASES[baseTarget] || baseTarget;

  for (const item of catalog) {
    const cityOnly = normalizeSearchText(item.address.split(' - ')[0]);
    if (cityOnly === target) return item;
  }

  const prefixMatches = catalog.filter((item) => {
    const cityOnly = normalizeSearchText(item.address.split(' - ')[0]);
    return cityOnly.startsWith(target);
  });
  if (prefixMatches.length === 1) return prefixMatches[0];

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
  storageKey: 'piramobi_geocode_cache_v2',
  maxEntries: 40,
  ttlMs: 14 * 24 * 60 * 60 * 1000,
});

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

  const variants = buildNominatimQueryVariants(trimmed);

  try {
    for (const variant of variants) {
      if (signal?.aborted) return null;
      const viewboxParam = variant.usePirapemasBias
        ? '&viewbox=-44.6,-3.3,-43.8,-4.1'
        : '';
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=4&countrycodes=br${viewboxParam}&q=${encodeURIComponent(
        variant.queryText
      )}`;
      const res = await fetch(url, {
        signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) continue;
      const results = (await res.json()) as NominatimRawResult[];
      const validated = parseNominatimSearchResults(results, trimmed, {
        scope: 'origin',
      });
      if (validated.length > 0) {
        const best = validated[0];
        const resolved: GeoPointData = {
          address: best.label,
          lat: best.lat,
          lng: best.lng,
        };
        geocodeCache.set(key, resolved);
        persistentGeocodeCache.set(key, resolved);
        return resolved;
      }
    }
    geocodeCache.set(key, null);
    return null;
  } catch {
    return null;
  }
}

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

const suggestionCache = new Map<string, AddressSuggestion[]>();
const persistentSuggestionCache = createPersistentCache<AddressSuggestion[]>({
  storageKey: 'piramobi_suggest_cache_v2',
  maxEntries: 40,
  ttlMs: 7 * 24 * 60 * 60 * 1000,
});

const reverseGeocodeCache = new Map<string, ReverseGeocodeOutcome>();

export async function searchMaranhaoAddressSuggestions(
  queryText: string,
  signal?: AbortSignal,
  options?: {
    scope?: 'origin' | 'destination';
    favorites?: FavoriteAddress[];
    limit?: number;
  }
): Promise<AddressSuggestion[]> {
  const scope = options?.scope || 'origin';
  const limit = options?.limit ?? 7;
  const trimmed = queryText.trim();
  const localHits = getLocalCatalogSuggestions(trimmed, {
    scope,
    favorites: options?.favorites,
    limit,
  });

  if (trimmed.length < 3 || signal?.aborted) {
    return localHits;
  }

  const cityMention = extractCityMentionFromQuery(trimmed);
  const anchorPoint = cityMention || { lat: -3.7267, lng: -44.2225 };
  const cacheKey = `${scope}|${normalizeSearchText(trimmed)}`;

  let onlineHits: AddressSuggestion[] | undefined = suggestionCache.get(cacheKey);
  if (!onlineHits) {
    const diskHits = persistentSuggestionCache.get(cacheKey);
    if (Array.isArray(diskHits)) {
      onlineHits = diskHits;
      suggestionCache.set(cacheKey, diskHits);
    }
  }

  if (!onlineHits) {
    const queryVariants = buildNominatimQueryVariants(trimmed);
    const collected: AddressSuggestion[] = [];

    for (const variant of queryVariants) {
      if (signal?.aborted) break;
      const viewboxParam = variant.usePirapemasBias
        ? '&viewbox=-44.6,-3.3,-43.8,-4.1'
        : '';
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=br&limit=6${viewboxParam}&q=${encodeURIComponent(
        variant.queryText
      )}`;

      try {
        const res = await fetch(url, {
          signal,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) continue;
        const raw = (await res.json()) as NominatimRawResult[];
        const parsedHits = parseNominatimSearchResults(raw, trimmed, {
          scope,
          anchorPoint,
        });
        if (parsedHits.length > 0) {
          collected.push(...parsedHits);
          break;
        }
      } catch {
        if (signal?.aborted) break;
      }
    }

    onlineHits = collected;
    suggestionCache.set(cacheKey, onlineHits);
    if (onlineHits.length > 0) {
      persistentSuggestionCache.set(cacheKey, onlineHits);
    }
  }

  return rankAndDeduplicateSuggestions({
    query: trimmed,
    suggestions: [...localHits, ...(onlineHits || [])],
    scope,
    anchorPoint,
    maxResults: limit,
  });
}

export async function reverseGeocodeCoordinates(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<ReverseGeocodeOutcome> {
  const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
  const cached = reverseGeocodeCache.get(key);
  if (cached) return cached;

  let payload: {
    place_id?: number | string;
    address?: NominatimRawAddress;
    display_name?: string;
    name?: string;
  } | null = null;
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), 6500);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      String(lat)
    )}&lon=${encodeURIComponent(String(lng))}&addressdetails=1&zoom=18`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      payload = (await res.json()) as {
        place_id?: number | string;
        address?: NominatimRawAddress;
        display_name?: string;
        name?: string;
      };
    }
  } catch {
    payload = null;
  } finally {
    globalThis.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }

  const outcome = formatReverseGeocodeResponse(payload, lat, lng);
  if (outcome.ok) {
    reverseGeocodeCache.set(key, outcome);
  }
  return outcome;
}
