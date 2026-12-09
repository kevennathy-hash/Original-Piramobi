import {
  DEFAULT_CITY_CENTER,
  MARANHAO_DESTINATIONS,
  PIRAPEMAS_ORIGIN_POINTS,
} from '../constants';
import type { FavoriteAddress, FavoriteAddressSlot, GeoPointData } from '../types';
import { calculateRawDistanceKm } from './mapFraming';

export const FAVORITE_SLOT_LABELS: Record<FavoriteAddressSlot, string> = {
  home: 'Casa',
  work: 'Trabalho',
};

export type AddressPrecision =
  | 'exact_number'
  | 'street_approximate'
  | 'poi'
  | 'neighborhood'
  | 'city'
  | 'manual_pin';

export interface AddressSuggestion {
  id: string;
  label: string;
  primaryText: string;
  secondaryText: string;
  street?: string;
  number?: string;
  neighborhood?: string;
  city: string;
  state?: string;
  postalCode?: string;
  placeId?: string;
  placeName?: string;
  lat: number;
  lng: number;
  source: 'favorite' | 'local_poi' | 'maranhao_city' | 'nominatim';
  category?: string;
  favoriteSlot?: FavoriteAddressSlot;
  precision?: AddressPrecision;
  numberRequested?: string;
  numberConfirmed?: boolean;
  warningMessage?: string;
}

export interface NominatimRawAddress {
  road?: string;
  pedestrian?: string;
  footway?: string;
  residential?: string;
  highway?: string;
  house_number?: string;
  neighbourhood?: string;
  suburb?: string;
  quarter?: string;
  village?: string;
  hamlet?: string;
  city?: string;
  town?: string;
  municipality?: string;
  county?: string;
  state?: string;
  postcode?: string;
  country?: string;
  country_code?: string;
  amenity?: string;
  shop?: string;
  tourism?: string;
  healthcare?: string;
  building?: string;
}

export interface NominatimRawResult {
  place_id?: number | string;
  lat?: string | number;
  lon?: string | number;
  name?: string;
  display_name?: string;
  category?: string;
  class?: string;
  type?: string;
  addresstype?: string;
  importance?: number;
  address?: NominatimRawAddress;
}

export interface ParsedFreeformAddress {
  street?: string;
  number?: string;
  complement?: string;
  neighborhood?: string;
  postalCode?: string;
  cityName?: string;
  stateCode?: string;
  cityMention?: GeoPointData | null;
  isStreetLevelQuery: boolean;
}

export interface ReverseGeocodeOutcome {
  ok: boolean;
  address: string | null;
  fallbackAddress: string;
  street?: string;
  number?: string;
  neighborhood?: string;
  city: string;
  state?: string;
  placeId?: string;
  fromNearbyPoi?: boolean;
  message?: string;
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

const STREET_PREFIX_REGEX =
  /^(rua|r\.|av\.?|avenida|travessa|tv\.?|alameda|al\.?|rodovia|rod\.?|estrada|est\.?|praca|largo|beco|loteamento|condominio|conjunto|quadra|br-\d+|ma-\d+)\b/i;

const COMPLEMENT_REGEX =
  /^(casa|apto\.?|apartamento|ap\.?|bloco|bl\.?|sala|lote|lt\.?|quadra|qd\.?|fundos|loja|terreo|andar|km|setor)\b/i;

const STOPWORDS_STREET = new Set([
  'rua',
  'r',
  'av',
  'avenida',
  'travessa',
  'tv',
  'alameda',
  'al',
  'rodovia',
  'rod',
  'estrada',
  'praca',
  'largo',
  'de',
  'da',
  'do',
  'das',
  'dos',
  'e',
  'em',
  'ma',
  'maranhao',
  'brasil',
]);

const CURATED_PIRAPEMAS_PLACES: Array<{
  id: string;
  primaryText: string;
  secondaryText: string;
  label: string;
  street?: string;
  neighborhood?: string;
  city: string;
  lat: number;
  lng: number;
  category: string;
}> = [
  {
    id: 'poi-praca-matriz',
    primaryText: 'Praça da Matriz (Centro)',
    secondaryText: 'Centro · Pirapemas - MA',
    label: 'Praça da Matriz - Centro, Pirapemas - MA',
    street: 'Praça da Matriz',
    neighborhood: 'Centro',
    city: 'Pirapemas - MA',
    lat: PIRAPEMAS_ORIGIN_POINTS[0].lat,
    lng: PIRAPEMAS_ORIGIN_POINTS[0].lng,
    category: 'Ponto de referência',
  },
  {
    id: 'poi-terminal-rodoviario',
    primaryText: 'Terminal Rodoviário de Pirapemas',
    secondaryText: 'Pirapemas - MA',
    label: 'Terminal Rodoviário de Pirapemas - MA',
    street: 'Terminal Rodoviário',
    city: 'Pirapemas - MA',
    lat: PIRAPEMAS_ORIGIN_POINTS[1].lat,
    lng: PIRAPEMAS_ORIGIN_POINTS[1].lng,
    category: 'Transporte',
  },
  {
    id: 'poi-prefeitura',
    primaryText: 'Prefeitura Municipal de Pirapemas',
    secondaryText: 'Centro · Pirapemas - MA',
    label: 'Prefeitura Municipal de Pirapemas - MA',
    street: 'Prefeitura Municipal',
    neighborhood: 'Centro',
    city: 'Pirapemas - MA',
    lat: PIRAPEMAS_ORIGIN_POINTS[2].lat,
    lng: PIRAPEMAS_ORIGIN_POINTS[2].lng,
    category: 'Serviço público',
  },
  {
    id: 'poi-hospital-municipal',
    primaryText: 'Hospital Municipal de Pirapemas',
    secondaryText: 'Pirapemas - MA',
    label: 'Hospital Municipal de Pirapemas - MA',
    street: 'Hospital Municipal',
    city: 'Pirapemas - MA',
    lat: PIRAPEMAS_ORIGIN_POINTS[3].lat,
    lng: PIRAPEMAS_ORIGIN_POINTS[3].lng,
    category: 'Saúde',
  },
  {
    id: 'poi-entrada-ma332',
    primaryText: 'Entrada da Cidade (MA-332)',
    secondaryText: 'Rodovia MA-332 · Pirapemas - MA',
    label: 'Entrada da Cidade (MA-332), Pirapemas - MA',
    street: 'MA-332',
    city: 'Pirapemas - MA',
    lat: PIRAPEMAS_ORIGIN_POINTS[4].lat,
    lng: PIRAPEMAS_ORIGIN_POINTS[4].lng,
    category: 'Ponto de referência',
  },
  {
    id: 'bairro-centro-pirapemas',
    primaryText: 'Centro, Pirapemas',
    secondaryText: 'Bairro · Pirapemas - MA',
    label: 'Centro, Pirapemas - MA',
    neighborhood: 'Centro',
    city: 'Pirapemas - MA',
    lat: DEFAULT_CITY_CENTER.lat,
    lng: DEFAULT_CITY_CENTER.lng,
    category: 'Bairro',
  },
  {
    id: 'bairro-alto-bela-vista',
    primaryText: 'Alto da Bela Vista, Pirapemas',
    secondaryText: 'Bairro · Pirapemas - MA',
    label: 'Alto da Bela Vista, Pirapemas - MA',
    neighborhood: 'Alto da Bela Vista',
    city: 'Pirapemas - MA',
    lat: -3.7298,
    lng: -44.2262,
    category: 'Bairro',
  },
];

export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\u2012\u2013\u2014\u2015\-,()./]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isValidBrazilCoordinate(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (Math.abs(lat) < 0.001 && Math.abs(lng) < 0.001) return false;
  return lat >= -34.0 && lat <= 5.5 && lng >= -74.5 && lng <= -32.0;
}

export function isInsideMaranhao(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -10.4 &&
    lat <= -1.0 &&
    lng >= -48.9 &&
    lng <= -41.6
  );
}

/**
 * Splits freeform Brazilian addresses across commas AND spaced dashes (en-dash `–`, em-dash `—`,
 * spaced `-`, or `/` separator) while preserving highway codes like `BR-135`, `MA-332`, and CEPs `65460-000`.
 */
function splitAddressSegments(rawQuery: string): string[] {
  const prepared = rawQuery
    .replace(/[\u2012\u2013\u2014\u2015]/g, ',')
    .replace(/\s+-\s+/g, ',')
    .replace(/-(?=\s*(?:MA|Maranh[aã]o)\b)/gi, ',')
    .replace(/\s+\/\s+/g, ',');

  return prepared
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function extractCityMentionFromQuery(
  query: string,
  catalog: GeoPointData[] = MARANHAO_DESTINATIONS
): GeoPointData | null {
  const norm = normalizeSearchText(query);
  if (norm.length < 3) return null;

  const stripped = norm.replace(/\b(ma|maranhao|brasil)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const segments = splitAddressSegments(query)
    .map((part) => normalizeSearchText(part.replace(/\b(ma|maranhao|brasil)\b/gi, '')))
    .filter((part) => part.length >= 3);

  const tryMatch = (candidateNorm: string): GeoPointData | null => {
    const resolvedAlias = DESTINATION_QUERY_ALIASES[candidateNorm] || candidateNorm;
    if (resolvedAlias === 'pirapemas') {
      return {
        address: DEFAULT_CITY_CENTER.label,
        lat: DEFAULT_CITY_CENTER.lat,
        lng: DEFAULT_CITY_CENTER.lng,
      };
    }
    for (const item of catalog) {
      const cityOnly = normalizeSearchText(item.address.split(' - ')[0]);
      if (
        cityOnly === resolvedAlias ||
        (cityOnly.includes(',') && cityOnly.split(',').pop()?.trim() === resolvedAlias)
      ) {
        return item;
      }
    }
    return null;
  };

  for (let i = segments.length - 1; i >= 0; i--) {
    const hit = tryMatch(segments[i]);
    if (hit) return hit;
  }

  for (const item of catalog) {
    const cityOnly = normalizeSearchText(
      item.address
        .split(' - ')[0]
        .split(',')
        .pop() || ''
    );
    if (cityOnly.length >= 4 && stripped.includes(cityOnly)) {
      return item;
    }
  }

  for (const [alias, target] of Object.entries(DESTINATION_QUERY_ALIASES)) {
    if (stripped.includes(alias)) {
      const found = tryMatch(target);
      if (found) return found;
    }
  }

  return null;
}

export function parseFreeformAddressParts(rawQuery: string): ParsedFreeformAddress {
  const trimmed = rawQuery.trim();
  const cepMatch = trimmed.match(/\b(\d{5}-?\d{3})\b/);
  const postalCode = cepMatch ? cepMatch[1].replace(/^(\d{5})(\d{3})$/, '$1-$2') : undefined;

  const withoutCep = cepMatch ? trimmed.replace(cepMatch[0], ' ').replace(/\s+/g, ' ').trim() : trimmed;
  const cityMention = extractCityMentionFromQuery(withoutCep);

  const stateMatch = withoutCep.match(/\b(MA|Maranh[aã]o)\b/i);
  const stateCode = stateMatch || cityMention ? 'MA' : undefined;

  let extractedNumber: string | undefined;
  const numMatch =
    withoutCep.match(
      /(?:,\s*|n[º°o]?\s*|numero\s+)(\d{1,5}[a-zA-Z]{0,2})(?=\s*(?:,|$|[\u2012\u2013\u2014\u2015-]))/i
    ) ||
    withoutCep.match(/\b(\d{1,5}[a-zA-Z]{0,2})\s*,\s*[a-zA-ZÀ-ÿ]/);
  if (numMatch?.[1]) {
    extractedNumber = numMatch[1].trim();
  }

  const rawSegments = splitAddressSegments(withoutCep);

  let dynamicCityName: string | undefined = cityMention
    ? cityMention.address.split(' - ')[0].split(',').pop()?.trim()
    : undefined;

  if (!dynamicCityName && rawSegments.length >= 2) {
    const lastNorm = normalizeSearchText(rawSegments[rawSegments.length - 1]);
    if (lastNorm === 'ma' || lastNorm === 'maranhao' || lastNorm === 'brasil') {
      const idxBeforeState =
        lastNorm === 'brasil' && rawSegments.length >= 3
          ? rawSegments.length - 3
          : rawSegments.length - 2;
      const candidateCity = rawSegments[idxBeforeState];
      if (
        candidateCity &&
        !/^\d{1,5}[a-zA-Z]?$/.test(candidateCity.trim()) &&
        !STREET_PREFIX_REGEX.test(candidateCity.trim())
      ) {
        dynamicCityName = candidateCity.trim();
      }
    }
  }

  let complement: string | undefined;
  const nonCitySegments = rawSegments.filter((seg) => {
    const norm = normalizeSearchText(seg.replace(/\b(ma|maranhao|brasil)\b/gi, ''));
    if (!norm) return false;
    if (extractedNumber && norm === normalizeSearchText(extractedNumber)) return false;
    if (dynamicCityName && norm === normalizeSearchText(dynamicCityName)) return false;
    if (norm === 'pirapemas' || norm === 'pirapemas ma') return false;
    if (COMPLEMENT_REGEX.test(seg.trim())) {
      complement = complement ? `${complement}, ${seg.trim()}` : seg.trim();
      return false;
    }
    return true;
  });

  let street = nonCitySegments[0];
  if (street && !extractedNumber) {
    const trailingNum = street.match(/^(.*?)\s+(\d{1,5}[a-zA-Z]?)$/);
    if (
      trailingNum &&
      trailingNum[1].trim().length >= 3 &&
      !/^(br|ma|km|rua|av|avenida|travessa|quadra|lote)$/i.test(trailingNum[1].trim()) &&
      !/^(13\s+de\s+maio|7\s+de\s+setembro|15\s+de\s+novembro)/i.test(street.trim())
    ) {
      street = trailingNum[1].trim();
      extractedNumber = trailingNum[2].trim();
    }
  }

  const neighborhood =
    nonCitySegments.length > 1 ? nonCitySegments[nonCitySegments.length - 1] : undefined;

  const isStreetLevelQuery = Boolean(
    extractedNumber ||
      postalCode ||
      (street && STREET_PREFIX_REGEX.test(street.trim())) ||
      nonCitySegments.length >= 2
  );

  return {
    street,
    number: extractedNumber,
    complement,
    neighborhood,
    postalCode,
    cityName: dynamicCityName,
    stateCode,
    cityMention,
    isStreetLevelQuery,
  };
}

export function buildNominatimQueryVariants(
  rawQuery: string,
  parsed: ParsedFreeformAddress = parseFreeformAddressParts(rawQuery)
): Array<{
  queryText: string;
  mode: 'full' | 'street_fallback' | 'postal_code';
  usePirapemasBias: boolean;
}> {
  const trimmed = rawQuery.trim();
  if (trimmed.length < 3) return [];

  const cityName = parsed.cityName;
  const hasExplicitOtherCity = Boolean(
    cityName && normalizeSearchText(cityName) !== 'pirapemas'
  );
  const usePirapemasBias = !hasExplicitOtherCity && !parsed.postalCode;

  const normalizedRaw = trimmed
    .replace(/[\u2012\u2013\u2014\u2015]/g, ', ')
    .replace(/\s+-\s+/g, ', ')
    .replace(/,\s*,+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();

  const stateContext = 'Maranhão, Brasil';
  const fullQuery = /maranh[aã]o|\bma\b/i.test(normalizedRaw)
    ? /\bbrasil\b/i.test(normalizedRaw)
      ? normalizedRaw
      : `${normalizedRaw}, Brasil`
    : cityName
      ? `${normalizedRaw}, ${stateContext}`
      : `${normalizedRaw}, Pirapemas, ${stateContext}`;

  const variants: Array<{
    queryText: string;
    mode: 'full' | 'street_fallback' | 'postal_code';
    usePirapemasBias: boolean;
  }> = [{ queryText: fullQuery, mode: 'full', usePirapemasBias }];

  if (parsed.street && (parsed.number || parsed.complement || parsed.postalCode)) {
    const cityPart = cityName || 'Pirapemas';
    const cleanParts = [parsed.street, parsed.neighborhood, cityPart, 'Maranhão', 'Brasil'].filter(
      Boolean
    );
    const streetFallbackQuery = cleanParts.join(', ');
    if (normalizeSearchText(streetFallbackQuery) !== normalizeSearchText(fullQuery)) {
      variants.push({
        queryText: streetFallbackQuery,
        mode: 'street_fallback',
        usePirapemasBias,
      });
    }
  }

  if (!cityName && parsed.street && normalizeSearchText(fullQuery).includes('pirapemas')) {
    const stateWideQuery = [parsed.street, parsed.neighborhood, 'Maranhão', 'Brasil']
      .filter(Boolean)
      .join(', ');
    if (normalizeSearchText(stateWideQuery) !== normalizeSearchText(fullQuery)) {
      variants.push({
        queryText: stateWideQuery,
        mode: 'street_fallback',
        usePirapemasBias: false,
      });
    }
  }

  if (parsed.postalCode) {
    variants.push({
      queryText: `${parsed.postalCode}, Maranhão, Brasil`,
      mode: 'postal_code',
      usePirapemasBias: false,
    });
  }

  return variants;
}

function cleanCityState(
  cityRaw: string | undefined,
  stateRaw: string | undefined,
  isMaCoords: boolean
): string {
  const city = (cityRaw || '').trim();
  const stateNorm = normalizeSearchText(stateRaw || '');
  const isMaranhaoState =
    stateNorm.includes('maranhao') || stateNorm === 'ma' || (!stateRaw && isMaCoords);

  if (city) {
    if (/\bma\b/i.test(city)) return city;
    return isMaranhaoState ? `${city} - MA` : stateRaw ? `${city} - ${stateRaw}` : city;
  }
  return isMaranhaoState ? 'Maranhão - MA' : 'Brasil';
}

export function buildCleanSuggestionFromParts(parts: {
  poiName?: string;
  street?: string;
  number?: string;
  neighborhood?: string;
  city: string;
}): { label: string; primaryText: string; secondaryText: string } {
  const poi = (parts.poiName || '').trim();
  const street = (parts.street || '').trim();
  const number = (parts.number || '').trim();
  const neighborhood = (parts.neighborhood || '').trim();
  const city = parts.city.trim();

  const streetWithNum = street ? (number ? `${street}, ${number}` : street) : '';
  const hasDistinctPoi =
    Boolean(poi) &&
    normalizeSearchText(poi) !== normalizeSearchText(street) &&
    normalizeSearchText(poi) !== normalizeSearchText(neighborhood) &&
    normalizeSearchText(poi) !== normalizeSearchText(city.split(' - ')[0]);

  if (hasDistinctPoi) {
    const detail = [streetWithNum, neighborhood, city].filter(Boolean).join(', ');
    return {
      label: streetWithNum ? `${poi} - ${detail}` : [poi, neighborhood, city].filter(Boolean).join(', '),
      primaryText: poi,
      secondaryText: [streetWithNum, neighborhood, city].filter(Boolean).join(' · '),
    };
  }

  if (streetWithNum) {
    const left = [streetWithNum, neighborhood].filter(Boolean).join(' - ');
    const label = city ? `${left}, ${city}` : left;
    return {
      label,
      primaryText: streetWithNum,
      secondaryText: [neighborhood, city].filter(Boolean).join(' · '),
    };
  }

  if (neighborhood) {
    return {
      label: city ? `${neighborhood}, ${city}` : neighborhood,
      primaryText: neighborhood,
      secondaryText: city,
    };
  }

  return {
    label: city,
    primaryText: city.split(' - ')[0] || city,
    secondaryText: city.includes(' - ') ? 'Maranhão' : city,
  };
}

function extractSignificantStreetTokens(streetText: string): string[] {
  return normalizeSearchText(streetText)
    .split(' ')
    .filter((tok) => tok.length >= 2 && !STOPWORDS_STREET.has(tok) && !/^\d+[a-z]?$/.test(tok));
}

function isAdministrativeCityOnlyHit(item: NominatimRawResult): boolean {
  const cat = normalizeSearchText(item.category || item.class || '');
  const type = normalizeSearchText(item.type || item.addresstype || '');
  const hasRoad = Boolean(
    item.address?.road ||
      item.address?.pedestrian ||
      item.address?.residential ||
      item.address?.footway ||
      item.address?.highway
  );
  const hasPoi = Boolean(
    item.address?.amenity ||
      item.address?.healthcare ||
      item.address?.shop ||
      item.address?.tourism ||
      item.address?.building
  );
  if (hasRoad || hasPoi) return false;
  return (
    cat === 'boundary' ||
    cat === 'place' ||
    type === 'administrative' ||
    type === 'city' ||
    type === 'town' ||
    type === 'municipality'
  );
}

export function validateNominatimResultAgainstQuery(
  item: NominatimRawResult,
  parsedQuery: ParsedFreeformAddress
): { valid: boolean; reason?: string } {
  const lat = Number(item.lat);
  const lng = Number(item.lon);
  if (!isValidBrazilCoordinate(lat, lng)) {
    return { valid: false, reason: 'invalid_coordinates' };
  }

  const addr = item.address || {};
  const returnedCity = normalizeSearchText(
    addr.city || addr.town || addr.municipality || addr.village || addr.county || ''
  );

  if (parsedQuery.cityName) {
    const expectedCityNorm = normalizeSearchText(parsedQuery.cityName);
    if (returnedCity) {
      const cityMatches =
        returnedCity === expectedCityNorm ||
        returnedCity.includes(expectedCityNorm) ||
        expectedCityNorm.includes(returnedCity);
      if (!cityMatches) {
        return { valid: false, reason: 'city_mismatch' };
      }
    } else if (parsedQuery.cityMention) {
      const distKm = calculateRawDistanceKm(parsedQuery.cityMention, { lat, lng });
      if (distKm > 40) {
        return { valid: false, reason: 'city_distance_mismatch' };
      }
    }
  }

  if (parsedQuery.isStreetLevelQuery && isAdministrativeCityOnlyHit(item)) {
    return { valid: false, reason: 'administrative_fallback_rejected' };
  }

  if (parsedQuery.street) {
    const queryTokens = extractSignificantStreetTokens(parsedQuery.street);
    const returnedRoad =
      addr.road ||
      addr.pedestrian ||
      addr.residential ||
      addr.footway ||
      addr.highway ||
      item.name ||
      '';
    const returnedHaystack = normalizeSearchText(
      `${returnedRoad} ${addr.neighbourhood || ''} ${addr.suburb || ''} ${item.display_name || ''}`
    );

    if (queryTokens.length > 0) {
      const matchedCount = queryTokens.filter((tok) => returnedHaystack.includes(tok)).length;
      const requiredMatches = queryTokens.length >= 2 ? Math.ceil(queryTokens.length * 0.5) : 1;
      if (matchedCount < requiredMatches) {
        return { valid: false, reason: 'street_mismatch' };
      }
    }
  }

  return { valid: true };
}

export function parseNominatimSearchResults(
  rawResults: NominatimRawResult[],
  rawQuery: string,
  options?: {
    scope?: 'origin' | 'destination';
    anchorPoint?: { lat: number; lng: number } | null;
  }
): AddressSuggestion[] {
  if (!Array.isArray(rawResults) || rawResults.length === 0) return [];
  const parsedQuery = parseFreeformAddressParts(rawQuery);
  const queryNorm = normalizeSearchText(rawQuery);
  const suggestions: AddressSuggestion[] = [];

  for (let idx = 0; idx < rawResults.length; idx++) {
    const item = rawResults[idx];
    const validation = validateNominatimResultAgainstQuery(item, parsedQuery);
    if (!validation.valid) continue;

    const lat = Number(item.lat);
    const lng = Number(item.lon);
    const addr = item.address || {};
    const inMa =
      normalizeSearchText(addr.state || '').includes('maranhao') ||
      isInsideMaranhao(lat, lng);

    const rawStreet = (
      addr.road ||
      addr.pedestrian ||
      addr.residential ||
      addr.footway ||
      addr.highway ||
      ''
    ).trim();
    const rawNeighborhood = (
      addr.neighbourhood ||
      addr.suburb ||
      addr.quarter ||
      addr.village ||
      addr.hamlet ||
      ''
    ).trim();
    const rawCity = (addr.city || addr.town || addr.municipality || addr.county || '').trim();
    const cityLabel = cleanCityState(rawCity, addr.state, inMa);

    const isPoiCategory = Boolean(
      item.name &&
        item.name.trim() &&
        normalizeSearchText(item.name) !== normalizeSearchText(rawStreet) &&
        normalizeSearchText(item.name) !== normalizeSearchText(rawNeighborhood) &&
        normalizeSearchText(item.name) !== normalizeSearchText(rawCity)
    );
    const poiName = isPoiCategory
      ? item.name!.trim()
      : addr.amenity || addr.healthcare || addr.shop || addr.tourism || addr.building || undefined;

    const streetNorm = normalizeSearchText(rawStreet);
    const returnedHouseNumber = (addr.house_number || '').trim();
    const requestedNumber = parsedQuery.number?.trim();

    const matchesSameStreet =
      Boolean(streetNorm) &&
      (queryNorm.includes(streetNorm) ||
        (parsedQuery.street
          ? extractSignificantStreetTokens(parsedQuery.street).some((tok) =>
              streetNorm.includes(tok)
            )
          : false));

    const exactNumberMatched = Boolean(
      returnedHouseNumber &&
        (!requestedNumber ||
          normalizeSearchText(returnedHouseNumber) === normalizeSearchText(requestedNumber))
    );

    const displayNumber = returnedHouseNumber || (requestedNumber && matchesSameStreet ? requestedNumber : undefined);
    const neighborhood = rawNeighborhood || undefined;
    const street = rawStreet || undefined;

    let precision: AddressPrecision = 'street_approximate';
    let numberConfirmed: boolean | undefined = undefined;
    let warningMessage: string | undefined = undefined;

    if (requestedNumber) {
      if (exactNumberMatched) {
        precision = 'exact_number';
        numberConfirmed = true;
      } else {
        precision = 'street_approximate';
        numberConfirmed = false;
        warningMessage = street
          ? `Número ${requestedNumber} não confirmado no mapa; exibindo a localização aproximada da ${street}. Você pode ajustar o pino manualmente no mapa.`
          : `Número ${requestedNumber} não confirmado no mapa; ajuste o pino manualmente se necessário.`;
      }
    } else if (poiName) {
      precision = 'poi';
    } else if (street) {
      precision = 'street_approximate';
    } else if (neighborhood) {
      precision = 'neighborhood';
    } else {
      precision = 'city';
    }

    const formatted = buildCleanSuggestionFromParts({
      poiName,
      street,
      number: displayNumber,
      neighborhood,
      city: cityLabel,
    });

    suggestions.push({
      id: `nom-${String(item.place_id ?? idx)}-${lat.toFixed(5)}-${lng.toFixed(5)}`,
      label: formatted.label || (item.display_name || rawQuery).trim(),
      primaryText: formatted.primaryText || (item.display_name || rawQuery).split(',')[0].trim(),
      secondaryText: formatted.secondaryText || cityLabel,
      street,
      number: displayNumber,
      neighborhood,
      city: cityLabel,
      state: addr.state || (inMa ? 'Maranhão' : undefined),
      postalCode: addr.postcode || parsedQuery.postalCode,
      placeId: item.place_id !== undefined ? String(item.place_id) : undefined,
      placeName: poiName,
      lat,
      lng,
      source: 'nominatim',
      category: poiName
        ? item.type || 'Local'
        : street
          ? requestedNumber && !numberConfirmed
            ? 'Via aproximada'
            : 'Endereço'
          : 'Cidade',
      precision,
      numberRequested: requestedNumber,
      numberConfirmed,
      warningMessage,
    });
  }

  return rankAndDeduplicateSuggestions({
    query: rawQuery,
    suggestions,
    scope: options?.scope || 'origin',
    anchorPoint: options?.anchorPoint || parsedQuery.cityMention || DEFAULT_CITY_CENTER,
  });
}

export function getLocalCatalogSuggestions(
  query: string,
  options?: {
    scope?: 'origin' | 'destination';
    favorites?: FavoriteAddress[];
    limit?: number;
  }
): AddressSuggestion[] {
  const norm = normalizeSearchText(query);
  const scope = options?.scope || 'origin';
  const favorites = options?.favorites || [];
  const limit = options?.limit ?? 8;
  const parsed = parseFreeformAddressParts(query);
  const tokens = norm.split(' ').filter((t) => t.length >= 2);

  const candidates: AddressSuggestion[] = [];

  for (const fav of favorites) {
    const slotLabel = FAVORITE_SLOT_LABELS[fav.slot] || fav.label;
    candidates.push({
      id: `fav-${fav.slot}`,
      label: fav.address,
      primaryText: `${slotLabel} · Favorito`,
      secondaryText: fav.address,
      street: fav.street,
      number: fav.number,
      neighborhood: fav.neighborhood,
      city: fav.city,
      state: 'Maranhão',
      lat: fav.lat,
      lng: fav.lng,
      source: 'favorite',
      category: slotLabel,
      favoriteSlot: fav.slot,
      precision: fav.number ? 'exact_number' : 'poi',
      numberConfirmed: true,
    });
  }

  const queriedCityNorm = parsed.cityName ? normalizeSearchText(parsed.cityName) : '';
  const allowPirapemasLocalPois = !queriedCityNorm || queriedCityNorm === 'pirapemas';

  if (allowPirapemasLocalPois) {
    for (const poi of CURATED_PIRAPEMAS_PLACES) {
      if (parsed.isStreetLevelQuery && poi.category === 'Bairro') {
        continue;
      }
      candidates.push({
        id: poi.id,
        label: poi.label,
        primaryText: poi.primaryText,
        secondaryText: poi.secondaryText,
        street: poi.street,
        neighborhood: poi.neighborhood,
        city: poi.city,
        state: 'Maranhão',
        lat: poi.lat,
        lng: poi.lng,
        source: 'local_poi',
        category: poi.category,
        precision: poi.category === 'Bairro' ? 'neighborhood' : 'poi',
      });
    }
  }

  if (!parsed.isStreetLevelQuery) {
    for (const dest of MARANHAO_DESTINATIONS) {
      if (normalizeSearchText(dest.address) === normalizeSearchText('Centro, Pirapemas - MA')) {
        continue;
      }
      const cityShort = dest.address.split(' - ')[0].trim();
      candidates.push({
        id: `ma-${normalizeSearchText(cityShort).replace(/\s+/g, '-')}`,
        label: dest.address,
        primaryText: cityShort,
        secondaryText: dest.address.includes('(Capital)') ? 'Capital · Maranhão' : 'Município · Maranhão',
        city: dest.address,
        state: 'Maranhão',
        lat: dest.lat,
        lng: dest.lng,
        source: 'maranhao_city',
        category: 'Cidade',
        precision: 'city',
      });
    }
  }

  if (!norm) {
    const defaults =
      scope === 'origin'
        ? candidates.filter((c) => c.source === 'favorite' || c.source === 'local_poi')
        : candidates.filter(
            (c) =>
              c.source === 'favorite' ||
              c.source === 'local_poi' ||
              [
                'sao luis',
                'cantanhede',
                'coroata',
                'itapecuru mirim',
                'miranda do norte',
                'matoes do norte',
              ].some((city) => normalizeSearchText(c.label).includes(city))
          );
    return defaults.slice(0, limit);
  }

  const matched = candidates.filter((c) => {
    const haystack = normalizeSearchText(
      `${c.primaryText} ${c.secondaryText} ${c.label} ${c.category || ''}`
    );
    const aliasNormalizedQuery = DESTINATION_QUERY_ALIASES[norm] || norm;
    if (haystack.includes(norm) || haystack.includes(aliasNormalizedQuery)) {
      return true;
    }
    return tokens.length > 0 && tokens.every((tok) => haystack.includes(tok));
  });

  return rankAndDeduplicateSuggestions({
    query,
    suggestions: matched,
    scope,
    anchorPoint: parsed.cityMention || DEFAULT_CITY_CENTER,
    maxResults: limit,
  });
}

function scoreSuggestion(
  item: AddressSuggestion,
  query: string,
  scope: 'origin' | 'destination',
  anchorPoint: { lat: number; lng: number }
): number {
  const normQuery = normalizeSearchText(query);
  const normLabel = normalizeSearchText(item.label);
  const normPrimary = normalizeSearchText(item.primaryText);
  const tokens = normQuery.split(' ').filter((t) => t.length >= 2);
  const parsed = parseFreeformAddressParts(query);

  let score = 0;

  if (isInsideMaranhao(item.lat, item.lng)) {
    score += 220;
  } else {
    score -= 420;
  }

  if (item.source === 'favorite') {
    score += 180;
  } else if (item.source === 'nominatim') {
    score += 140;
    if (item.precision === 'exact_number') score += 45;
    if (item.precision === 'street_approximate') score += 25;
  } else if (item.source === 'local_poi') {
    score += scope === 'origin' ? 120 : 95;
  } else if (item.source === 'maranhao_city') {
    score += parsed.isStreetLevelQuery ? -120 : scope === 'destination' ? 120 : 60;
  }

  const distToAnchor = calculateRawDistanceKm(anchorPoint, { lat: item.lat, lng: item.lng });
  if (distToAnchor <= 12) {
    score += 110;
  } else if (distToAnchor <= 60) {
    score += 50;
  } else if (distToAnchor <= 250) {
    score += 20;
  }

  if (normQuery) {
    if (normPrimary === normQuery || normLabel === normQuery) {
      score += 140;
    } else if (normPrimary.startsWith(normQuery) || normLabel.startsWith(normQuery)) {
      score += 95;
    } else if (normLabel.includes(normQuery)) {
      score += 60;
    }

    if (tokens.length > 0) {
      const matchedTokens = tokens.filter((t) => normLabel.includes(t) || normPrimary.includes(t));
      score += matchedTokens.length * 22;
      if (matchedTokens.length === tokens.length) {
        score += 40;
      }
    }
  }

  return score;
}

export function rankAndDeduplicateSuggestions(params: {
  query: string;
  suggestions: AddressSuggestion[];
  scope: 'origin' | 'destination';
  anchorPoint?: { lat: number; lng: number } | null;
  maxResults?: number;
}): AddressSuggestion[] {
  const anchor = params.anchorPoint || DEFAULT_CITY_CENTER;
  const maxResults = params.maxResults ?? 8;

  const scored = params.suggestions
    .map((item) => ({
      item,
      score: scoreSuggestion(item, params.query, params.scope, anchor),
    }))
    .sort((a, b) => b.score - a.score);

  const hasMaranhaoHit = scored.some(({ item }) => isInsideMaranhao(item.lat, item.lng));

  const deduped: AddressSuggestion[] = [];
  const seenLabels = new Set<string>();

  for (const { item } of scored) {
    if (hasMaranhaoHit && !isInsideMaranhao(item.lat, item.lng)) {
      continue;
    }
    const labelKey = normalizeSearchText(item.label);
    if (seenLabels.has(labelKey)) continue;

    const nearDuplicate = deduped.some(
      (existing) =>
        existing.source !== 'favorite' &&
        item.source !== 'favorite' &&
        normalizeSearchText(existing.primaryText) === normalizeSearchText(item.primaryText) &&
        calculateRawDistanceKm(existing, item) < 0.15
    );
    if (nearDuplicate) continue;

    seenLabels.add(labelKey);
    deduped.push(item);
    if (deduped.length >= maxResults) break;
  }

  return deduped;
}

export function formatReverseGeocodeResponse(
  payload: {
    place_id?: number | string;
    address?: NominatimRawAddress;
    display_name?: string;
    name?: string;
  } | null | undefined,
  lat: number,
  lng: number,
  knownPoints: GeoPointData[] = PIRAPEMAS_ORIGIN_POINTS
): ReverseGeocodeOutcome {
  const fallbackCoordText = `Ponto no mapa (${lat.toFixed(5)}, ${lng.toFixed(5)})`;

  let nearestPoi: { point: GeoPointData; distKm: number } | null = null;
  for (const pt of knownPoints) {
    const distKm = calculateRawDistanceKm({ lat, lng }, pt);
    if (distKm <= 0.12 && (!nearestPoi || distKm < nearestPoi.distKm)) {
      nearestPoi = { point: pt, distKm };
    }
  }

  const addr = payload?.address;
  if (addr) {
    const street = (
      addr.road ||
      addr.pedestrian ||
      addr.residential ||
      addr.footway ||
      addr.highway ||
      ''
    ).trim();
    const number = (addr.house_number || '').trim() || undefined;
    const neighborhood = (
      addr.neighbourhood ||
      addr.suburb ||
      addr.quarter ||
      addr.village ||
      ''
    ).trim() || undefined;
    const rawCity = (addr.city || addr.town || addr.municipality || addr.county || '').trim();
    const inMa =
      normalizeSearchText(addr.state || '').includes('maranhao') ||
      isInsideMaranhao(lat, lng);
    const city = cleanCityState(rawCity, addr.state, inMa);

    if (street || neighborhood || rawCity) {
      const formatted = buildCleanSuggestionFromParts({
        poiName: nearestPoi && !street ? nearestPoi.point.address.split(',')[0] : undefined,
        street: street || undefined,
        number,
        neighborhood,
        city,
      });

      if (formatted.label && formatted.label.length >= 3) {
        return {
          ok: true,
          address: formatted.label,
          fallbackAddress: formatted.label,
          street: street || undefined,
          number,
          neighborhood,
          city,
          state: addr.state || (inMa ? 'Maranhão' : undefined),
          placeId: payload?.place_id !== undefined ? String(payload.place_id) : undefined,
        };
      }
    }
  }

  if (nearestPoi) {
    return {
      ok: true,
      address: nearestPoi.point.address,
      fallbackAddress: nearestPoi.point.address,
      city: DEFAULT_CITY_CENTER.label,
      state: 'Maranhão',
      fromNearbyPoi: true,
    };
  }

  return {
    ok: false,
    address: null,
    fallbackAddress: fallbackCoordText,
    city: isInsideMaranhao(lat, lng) ? 'Maranhão - MA' : 'Brasil',
    message:
      'Não foi possível identificar o nome completo da rua nesse ponto. As coordenadas foram salvas e você pode editar a descrição manualmente.',
  };
}

export function validateFavoriteAddressDraft(input: {
  uid: string;
  slot: FavoriteAddressSlot;
  address: string;
  lat: number;
  lng: number;
  street?: string;
  number?: string;
  neighborhood?: string;
  city?: string;
}):
  | {
      ok: true;
      data: Omit<FavoriteAddress, 'createdAt' | 'updatedAt'>;
    }
  | {
      ok: false;
      error: string;
    } {
  const uid = input.uid.trim();
  if (!uid) {
    return { ok: false, error: 'Usuário não autenticado para salvar favorito.' };
  }
  const slot: FavoriteAddressSlot = input.slot === 'work' ? 'work' : 'home';
  const cleanAddress = input.address.trim().slice(0, 240);
  if (cleanAddress.length < 3) {
    return {
      ok: false,
      error: 'Informe e selecione um endereço válido antes de salvar nos favoritos.',
    };
  }
  if (!isValidBrazilCoordinate(input.lat, input.lng)) {
    return { ok: false, error: 'Selecione uma sugestão válida para definir a localização no mapa.' };
  }

  const label = FAVORITE_SLOT_LABELS[slot];
  const parsed = parseFreeformAddressParts(cleanAddress);
  const city = (
    input.city ||
    parsed.cityMention?.address ||
    (parsed.cityName ? `${parsed.cityName} - MA` : DEFAULT_CITY_CENTER.label)
  )
    .trim()
    .slice(0, 120);

  return {
    ok: true,
    data: {
      id: slot,
      uid,
      slot,
      label,
      address: cleanAddress,
      ...(input.street || parsed.street
        ? { street: (input.street || parsed.street || '').trim().slice(0, 140) }
        : {}),
      ...(input.number || parsed.number
        ? { number: (input.number || parsed.number || '').trim().slice(0, 30) }
        : {}),
      ...(input.neighborhood || parsed.neighborhood
        ? {
            neighborhood: (input.neighborhood || parsed.neighborhood || '')
              .trim()
              .slice(0, 120),
          }
        : {}),
      city: city || DEFAULT_CITY_CENTER.label,
      lat: Number(input.lat.toFixed(6)),
      lng: Number(input.lng.toFixed(6)),
    },
  };
}

export function resolveFavoriteTargetField(params: {
  activeField: 'origin' | 'destination' | null;
  hasOrigin: boolean;
  hasDestination: boolean;
}): 'origin' | 'destination' {
  if (params.activeField === 'origin' || params.activeField === 'destination') {
    return params.activeField;
  }
  if (!params.hasOrigin) return 'origin';
  if (!params.hasDestination) return 'destination';
  return 'destination';
}
