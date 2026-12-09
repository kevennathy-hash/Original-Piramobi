import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNominatimQueryVariants,
  extractCityMentionFromQuery,
  formatReverseGeocodeResponse,
  getLocalCatalogSuggestions,
  parseFreeformAddressParts,
  parseNominatimSearchResults,
  rankAndDeduplicateSuggestions,
  resolveFavoriteTargetField,
  validateFavoriteAddressDraft,
  validateNominatimResultAgainstQuery,
} from './addressSearch';

test('parseFreeformAddressParts handles commas, unicode dashes, house numbers like 18A, complements, and CEPs', () => {
  const local = parseFreeformAddressParts('Rua Principal, 123, Centro, Pirapemas');
  assert.equal(local.street, 'Rua Principal');
  assert.equal(local.number, '123');
  assert.equal(local.neighborhood, 'Centro');
  assert.equal(local.cityName, 'Pirapemas');
  assert.equal(local.cityMention?.address, 'Pirapemas - MA');
  assert.equal(local.isStreetLevelQuery, true);

  const unicodeDash = parseFreeformAddressParts('Rua Deputado Lister Caldas, 18A – Pirapemas – MA');
  assert.equal(unicodeDash.street, 'Rua Deputado Lister Caldas');
  assert.equal(unicodeDash.number, '18A');
  assert.equal(unicodeDash.cityName, 'Pirapemas');
  assert.equal(unicodeDash.stateCode, 'MA');
  assert.equal(unicodeDash.isStreetLevelQuery, true);

  const intercityWithComplementAndCep = parseFreeformAddressParts(
    'Av. Colares Moreira, 450, Apto 302, Renascença, São Luís - MA, 65075-441'
  );
  assert.equal(intercityWithComplementAndCep.street, 'Av. Colares Moreira');
  assert.equal(intercityWithComplementAndCep.number, '450');
  assert.equal(intercityWithComplementAndCep.complement, 'Apto 302');
  assert.equal(intercityWithComplementAndCep.neighborhood, 'Renascença');
  assert.equal(intercityWithComplementAndCep.postalCode, '65075-441');
  assert.ok(intercityWithComplementAndCep.cityMention?.address.includes('São Luís'));

  const dynamicMaCity = parseFreeformAddressParts('Avenida Presidente Médici, 100, Timon - MA');
  assert.equal(dynamicMaCity.street, 'Avenida Presidente Médici');
  assert.equal(dynamicMaCity.number, '100');
  assert.equal(dynamicMaCity.cityName, 'Timon');
});

test('buildNominatimQueryVariants drops house number/complement cleanly on street fallback and skips Pirapemas bias for other cities', () => {
  const listerVariants = buildNominatimQueryVariants('Rua Deputado Lister Caldas, 18A – Pirapemas – MA');
  assert.equal(listerVariants[0].usePirapemasBias, true);
  assert.ok(listerVariants.some((v) => v.mode === 'street_fallback' && v.queryText === 'Rua Deputado Lister Caldas, Pirapemas, Maranhão, Brasil'));

  const imperatrizVariants = buildNominatimQueryVariants('Avenida Getúlio Vargas, 500, Centro, Imperatriz - MA');
  assert.equal(imperatrizVariants[0].usePirapemasBias, false);
  assert.ok(imperatrizVariants.some((v) => v.queryText.includes('Imperatriz')));
});

test('getLocalCatalogSuggestions finds POIs, prioritizes favorites, and hides generic neighborhood/city centers during street queries', () => {
  const favorites = [
    {
      id: 'home' as const,
      uid: 'u1',
      slot: 'home' as const,
      label: 'Casa',
      address: 'Rua Principal, 123 - Centro, Pirapemas - MA',
      city: 'Pirapemas - MA',
      lat: -3.7267,
      lng: -44.2225,
      createdAt: '2026-12-06T00:00:00Z',
      updatedAt: '2026-12-06T00:00:00Z',
    },
  ];

  const hosp = getLocalCatalogSuggestions('Hospital Municipal', { scope: 'origin' });
  assert.ok(hosp.length >= 1);
  assert.equal(hosp[0].label, 'Hospital Municipal de Pirapemas - MA');

  const saoLuis = getLocalCatalogSuggestions('São Luís', { scope: 'destination' });
  assert.ok(saoLuis.some((item) => item.label.includes('São Luís - MA')));

  const favHit = getLocalCatalogSuggestions('Casa', { scope: 'origin', favorites });
  assert.equal(favHit[0].source, 'favorite');
  assert.equal(favHit[0].favoriteSlot, 'home');

  const streetQuery = getLocalCatalogSuggestions('Rua Inexistente XYZ, 999, Centro, Pirapemas', {
    scope: 'origin',
  });
  assert.equal(streetQuery.length, 0);
});

test('parseNominatimSearchResults marks unmapped house numbers as street_approximate with warning and exact house numbers as confirmed', () => {
  const unconfirmedNumber = parseNominatimSearchResults(
    [
      {
        place_id: 13329773,
        lat: '-3.7278898',
        lon: '-44.2281983',
        name: 'Rua Deputado Lister Caldas',
        category: 'highway',
        type: 'residential',
        address: {
          road: 'Rua Deputado Lister Caldas',
          town: 'Pirapemas',
          state: 'Maranhão',
          country: 'Brasil',
        },
      },
    ],
    'Rua Deputado Lister Caldas, 18A – Pirapemas – MA',
    { scope: 'origin' }
  );

  assert.equal(unconfirmedNumber.length, 1);
  assert.equal(unconfirmedNumber[0].lat, -3.7278898);
  assert.equal(unconfirmedNumber[0].lng, -44.2281983);
  assert.equal(unconfirmedNumber[0].placeId, '13329773');
  assert.equal(unconfirmedNumber[0].precision, 'street_approximate');
  assert.equal(unconfirmedNumber[0].numberRequested, '18A');
  assert.equal(unconfirmedNumber[0].numberConfirmed, false);
  assert.ok(unconfirmedNumber[0].warningMessage?.includes('18A'));

  const confirmedNumber = parseNominatimSearchResults(
    [
      {
        place_id: 999999,
        lat: '-2.5021',
        lon: '-44.2892',
        address: {
          road: 'Avenida Colares Moreira',
          house_number: '450',
          suburb: 'Renascença',
          city: 'São Luís',
          state: 'Maranhão',
        },
      },
    ],
    'Av. Colares Moreira, 450, Renascença, São Luís',
    { scope: 'destination' }
  );

  assert.equal(confirmedNumber.length, 1);
  assert.equal(confirmedNumber[0].precision, 'exact_number');
  assert.equal(confirmedNumber[0].numberConfirmed, true);
  assert.equal(confirmedNumber[0].warningMessage, undefined);
});

test('validateNominatimResultAgainstQuery rejects cross-city mismatches and generic city centers on street queries', () => {
  const crossCity = validateNominatimResultAgainstQuery(
    {
      place_id: 500,
      lat: '-2.5307',
      lon: '-44.3068',
      name: 'Escola Estadual Modelo',
      address: {
        amenity: 'school',
        road: 'Rua Grande',
        city: 'São Luís',
        state: 'Maranhão',
      },
    },
    parseFreeformAddressParts('Escola, Pirapemas - MA')
  );
  assert.equal(crossCity.valid, false);
  assert.equal(crossCity.reason, 'city_mismatch');

  const adminCenter = validateNominatimResultAgainstQuery(
    {
      place_id: 600,
      lat: '-3.7267',
      lon: '-44.2225',
      category: 'boundary',
      type: 'administrative',
      address: {
        town: 'Pirapemas',
        state: 'Maranhão',
      },
    },
    parseFreeformAddressParts('Rua Inexistente XYZ, 999, Pirapemas')
  );
  assert.equal(adminCenter.valid, false);
  assert.equal(adminCenter.reason, 'administrative_fallback_rejected');
});

test('parseNominatimSearchResults rejects out-of-state hits when Maranhão match exists and avoids duplicating neighborhood names', () => {
  const results = parseNominatimSearchResults(
    [
      {
        place_id: 1,
        lat: '-23.5505',
        lon: '-46.6333',
        name: 'Rua Principal',
        address: {
          road: 'Rua Principal',
          suburb: 'Centro',
          city: 'São Paulo',
          state: 'São Paulo',
        },
      },
      {
        place_id: 2,
        lat: '-3.7269',
        lon: '-44.2229',
        name: 'Rua Principal',
        address: {
          road: 'Rua Principal',
          suburb: 'Centro',
          town: 'Pirapemas',
          state: 'Maranhão',
        },
      },
    ],
    'Rua Principal, 123, Centro, Pirapemas',
    { scope: 'origin' }
  );

  assert.equal(results.length, 1);
  assert.equal(results[0].city, 'Pirapemas - MA');
  assert.equal(results[0].number, '123');

  const cohab = parseNominatimSearchResults(
    [
      {
        place_id: 3,
        lat: '-2.5411',
        lon: '-44.2188',
        name: 'Cohab Anil',
        address: {
          suburb: 'Cohab Anil',
          city: 'São Luís',
          state: 'Maranhão',
        },
      },
    ],
    'Cohab Anil, São Luís - MA',
    { scope: 'destination' }
  );
  assert.equal(cohab.length, 1);
  assert.equal(cohab[0].label, 'Cohab Anil, São Luís - MA');
  assert.equal(cohab[0].precision, 'neighborhood');
});

test('rankAndDeduplicateSuggestions excludes out-of-state hits when Maranhão match exists', () => {
  const ranked = rankAndDeduplicateSuggestions({
    query: 'Centro',
    scope: 'origin',
    suggestions: [
      {
        id: 'sp',
        label: 'Centro, Campinas - SP',
        primaryText: 'Centro',
        secondaryText: 'Campinas - SP',
        city: 'Campinas - SP',
        lat: -22.9056,
        lng: -47.0608,
        source: 'nominatim',
      },
      {
        id: 'ma',
        label: 'Centro, Pirapemas - MA',
        primaryText: 'Centro',
        secondaryText: 'Pirapemas - MA',
        city: 'Pirapemas - MA',
        lat: -3.7267,
        lng: -44.2225,
        source: 'local_poi',
      },
    ],
  });

  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].id, 'ma');
});

test('formatReverseGeocodeResponse handles Nominatim reverse, nearby POI fallback, and failure fallback', () => {
  const full = formatReverseGeocodeResponse(
    {
      place_id: 777,
      address: {
        road: 'Avenida Tiradentes',
        house_number: '210',
        suburb: 'Centro',
        town: 'Pirapemas',
        state: 'Maranhão',
      },
    },
    -3.7267,
    -44.2225
  );
  assert.equal(full.ok, true);
  assert.equal(full.placeId, '777');
  assert.equal(full.address, 'Avenida Tiradentes, 210 - Centro, Pirapemas - MA');

  const nearbyPoi = formatReverseGeocodeResponse(null, -3.7291, -44.2252);
  assert.equal(nearbyPoi.ok, true);
  assert.equal(nearbyPoi.fromNearbyPoi, true);
  assert.equal(nearbyPoi.address, 'Hospital Municipal de Pirapemas - MA');

  const failed = formatReverseGeocodeResponse(null, -3.9, -44.4);
  assert.equal(failed.ok, false);
  assert.equal(failed.address, null);
  assert.ok(failed.message?.includes('manualmente'));
});

test('validateFavoriteAddressDraft enforces user ownership, bounds, and slot normalization', () => {
  const invalid = validateFavoriteAddressDraft({
    uid: '',
    slot: 'home',
    address: 'Rua Principal, 10',
    lat: -3.7267,
    lng: -44.2225,
  });
  assert.equal(invalid.ok, false);

  const valid = validateFavoriteAddressDraft({
    uid: 'passenger_123',
    slot: 'work',
    address: 'Hospital Municipal de Pirapemas - MA',
    lat: -3.7291,
    lng: -44.2252,
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.data.id, 'work');
    assert.equal(valid.data.label, 'Trabalho');
    assert.equal(valid.data.uid, 'passenger_123');
  }
});

test('resolveFavoriteTargetField respects active field and sensible defaults', () => {
  assert.equal(
    resolveFavoriteTargetField({ activeField: 'origin', hasOrigin: true, hasDestination: false }),
    'origin'
  );
  assert.equal(
    resolveFavoriteTargetField({ activeField: 'destination', hasOrigin: true, hasDestination: false }),
    'destination'
  );
  assert.equal(
    resolveFavoriteTargetField({ activeField: null, hasOrigin: false, hasDestination: false }),
    'origin'
  );
  assert.equal(
    resolveFavoriteTargetField({ activeField: null, hasOrigin: true, hasDestination: false }),
    'destination'
  );
});

test('extractCityMentionFromQuery handles aliases and full addresses', () => {
  const catanhede = extractCityMentionFromQuery('Rua Central, Catanhede');
  assert.ok(catanhede?.address.includes('Cantanhede'));
});
