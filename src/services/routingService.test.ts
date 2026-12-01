import test from 'node:test';
import assert from 'node:assert/strict';
import { MARANHAO_DESTINATIONS } from '../constants';
import {
  findMatchingMaranhaoDestination,
  formatDurationBR,
  formatFullAddressBR,
  parseOsrmRouteResponse,
} from './routingService';

test('parseOsrmRouteResponse converts GeoJSON [lng, lat] to Leaflet [lat, lng] and km/min', () => {
  const sample = {
    code: 'Ok',
    routes: [
      {
        distance: 48750,
        duration: 3120,
        geometry: {
          type: 'LineString',
          coordinates: [
            [-44.2225, -3.7267],
            [-44.29, -3.55],
            [-44.3589, -3.3931],
          ],
        },
      },
    ],
  };

  const parsed = parseOsrmRouteResponse(sample);
  assert.ok(parsed);
  assert.equal(parsed.source, 'road');
  assert.equal(parsed.distanceKm, 48.8);
  assert.equal(parsed.durationMinutes, 52);
  assert.deepEqual(parsed.coordinates[0], [-3.7267, -44.2225]);
  assert.deepEqual(parsed.coordinates[2], [-3.3931, -44.3589]);
});

test('parseOsrmRouteResponse returns null for invalid, empty, or degenerate straight-line payloads', () => {
  assert.equal(parseOsrmRouteResponse(null), null);
  assert.equal(parseOsrmRouteResponse({ code: 'NoRoute', routes: [] }), null);
  assert.equal(
    parseOsrmRouteResponse({ code: 'Ok', routes: [{ geometry: { coordinates: [[-44, -3]] } }] }),
    null
  );
  assert.equal(
    parseOsrmRouteResponse({
      code: 'Ok',
      routes: [
        {
          distance: 2200,
          duration: 180,
          geometry: {
            type: 'LineString',
            coordinates: [
              [-44.2225, -3.7267],
              [-44.205, -3.735],
            ],
          },
        },
      ],
    }),
    null
  );
});

test('formatDurationBR formats minutes and hours in Brazilian Portuguese', () => {
  assert.equal(formatDurationBR(null), '—');
  assert.equal(formatDurationBR(42), '42 min');
  assert.equal(formatDurationBR(60), '1h');
  assert.equal(formatDurationBR(135), '2h 15min');
});

test('findMatchingMaranhaoDestination matches accented and unaccented MA cities', () => {
  const slz = findMatchingMaranhaoDestination('Sao Luis', MARANHAO_DESTINATIONS);
  assert.ok(slz);
  assert.equal(slz.address, 'São Luís - MA (Capital)');

  const slzAccented = findMatchingMaranhaoDestination('São Luís', MARANHAO_DESTINATIONS);
  assert.ok(slzAccented);
  assert.equal(slzAccented.address, 'São Luís - MA (Capital)');

  const codo = findMatchingMaranhaoDestination('codo ma', MARANHAO_DESTINATIONS);
  assert.ok(codo);
  assert.equal(codo.address, 'Codó - MA');

  const saoMatheus = findMatchingMaranhaoDestination('São Matheus', MARANHAO_DESTINATIONS);
  assert.ok(saoMatheus);
  assert.equal(saoMatheus.address, 'São Mateus do Maranhão - MA');

  const catanhede = findMatchingMaranhaoDestination('Catanhede', MARANHAO_DESTINATIONS);
  assert.ok(catanhede);
  assert.equal(catanhede.address, 'Cantanhede - MA');
});

test('formatFullAddressBR formats street, number, neighborhood, and city cleanly', () => {
  assert.equal(
    formatFullAddressBR({
      street: 'Av. Colares Moreira',
      number: '400',
      neighborhood: 'Renascença',
      city: 'São Luís - MA',
    }),
    'Av. Colares Moreira, 400 - Renascença, São Luís - MA'
  );
  assert.equal(
    formatFullAddressBR({ city: 'Cantanhede - MA' }),
    'Cantanhede - MA'
  );
});
