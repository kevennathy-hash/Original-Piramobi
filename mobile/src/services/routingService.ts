import type { GeoPointData } from '../types';
import { calculateHaversineKm } from '../utils/rideEngine';
import { CACHE_TTL, getCached, setCached } from './localCache';

export interface RoadRouteResult {
  distanceKm: number;
  durationMinutes: number | null;
  source: 'road' | 'estimate';
}

export interface AddressParts {
  street?: string;
  number?: string;
  neighborhood?: string;
  city: string;
}

export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[-,()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatDurationBR(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes) || minutes <= 0) return '—';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  return mins > 0 ? `${hours}h ${mins}min` : `${hours}h`;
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

export function findMatchingMaranhaoDestination(
  query: string,
  catalog: GeoPointData[]
): GeoPointData | null {
  const norm = normalizeSearchText(query);
  if (norm.length < 3) return null;
  const stripped = norm.replace(/\b(ma|maranhao)\b/g, '').trim();
  const target = stripped.length >= 3 ? stripped : norm;

  for (const item of catalog) {
    const cityOnly = normalizeSearchText(item.address.split(' - ')[0]);
    if (cityOnly === target) return item;
  }

  const prefixMatches = catalog.filter((item) =>
    normalizeSearchText(item.address.split(' - ')[0]).startsWith(target)
  );
  if (prefixMatches.length === 1) return prefixMatches[0];

  const containsMatches = catalog.filter((item) =>
    normalizeSearchText(item.address).includes(target)
  );
  if (containsMatches.length === 1) return containsMatches[0];

  return null;
}

export async function fetchRoadRoute(
  origin: Pick<GeoPointData, 'lat' | 'lng'>,
  destination: Pick<GeoPointData, 'lat' | 'lng'>
): Promise<RoadRouteResult> {
  const cacheKey = `route_${origin.lat.toFixed(3)}_${origin.lng.toFixed(3)}_${destination.lat.toFixed(3)}_${destination.lng.toFixed(3)}`;
  const cached = await getCached<RoadRouteResult>(cacheKey);
  if (cached) return cached;

  const fallback: RoadRouteResult = {
    distanceKm: calculateHaversineKm(origin, destination),
    durationMinutes: null,
    source: 'estimate',
  };

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?overview=false`;
    const res = await fetch(url);
    if (!res.ok) return fallback;
    const json = (await res.json()) as {
      code?: string;
      routes?: Array<{ distance?: number; duration?: number }>;
    };
    const best = json.routes?.[0];
    if (json.code !== 'Ok' || !best || typeof best.distance !== 'number') {
      return fallback;
    }
    const result: RoadRouteResult = {
      distanceKm: Math.max(0.5, Number((best.distance / 1000).toFixed(1))),
      durationMinutes:
        typeof best.duration === 'number' && best.duration > 0
          ? Math.max(1, Math.round(best.duration / 60))
          : null,
      source: 'road',
    };
    await setCached(cacheKey, result, CACHE_TTL.ROAD_ROUTE);
    return result;
  } catch {
    return fallback;
  }
}

export async function geocodeMaranhaoAddress(query: string): Promise<GeoPointData | null> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return null;

  const cacheKey = `geo_${normalizeSearchText(trimmed)}`;
  const cached = await getCached<GeoPointData>(cacheKey);
  if (cached) return { ...cached, address: trimmed };

  const searchQuery = /maranh[aã]o|\bma\b/i.test(trimmed)
    ? `${trimmed}, Brasil`
    : `${trimmed}, Maranhão, Brasil`;
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=${encodeURIComponent(
      searchQuery
    )}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const results = (await res.json()) as Array<{ lat?: string; lon?: string }>;
    const top = results[0];
    if (!top) return null;
    const lat = Number(top.lat);
    const lng = Number(top.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const point: GeoPointData = { address: trimmed, lat, lng };
    await setCached(cacheKey, point, CACHE_TTL.GEOCODE);
    return point;
  } catch {
    return null;
  }
}
