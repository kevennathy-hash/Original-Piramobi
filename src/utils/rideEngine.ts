import {
  DEFAULT_CITY_CENTER,
  DEFAULT_TARIFF_SETTINGS,
  REGIONAL_INTERCITY_TARIFFS,
  type RegionalIntercityTariff,
} from '../constants';
import type { GeoPointData, Ride, RideStatus, TariffSettings, VehicleCategory } from '../types';
import { isPickupApproachPhase, type LatLngPoint } from './mapFraming';

export interface FareRouteContext {
  origin?: Partial<GeoPointData> & Pick<GeoPointData, 'lat' | 'lng'>;
  destination?: Partial<GeoPointData> & Pick<GeoPointData, 'lat' | 'lng'>;
}

function normalizeCityToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function straightLineKm(
  a: Pick<GeoPointData, 'lat' | 'lng'>,
  b: Pick<GeoPointData, 'lat' | 'lng'>
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinA =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(a.lat)) *
      Math.cos(toRad(b.lat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(sinA), Math.sqrt(1 - sinA));
}

/**
 * Computes straight-line distance in kilometers between two coordinates using Haversine formula.
 * Applies an urban road factor (1.25x) strictly marked as an estimate when no paid routing API is used.
 */
export function calculateHaversineKm(
  origin: Pick<GeoPointData, 'lat' | 'lng'>,
  destination: Pick<GeoPointData, 'lat' | 'lng'>
): number {
  const straightKm = straightLineKm(origin, destination);
  // Mild urban road approximation factor, rounded to 1 decimal place
  return Math.max(0.5, Number((straightKm * 1.25).toFixed(1)));
}

/**
 * Estimates driving duration in minutes from distance when road routing duration is not yet available.
 * Uses an average ~55 km/h speed typical of Maranhão urban/intercity highways.
 */
export function estimateDurationMinutesFromKm(distanceKm: number): number {
  const safeDist = Math.max(0, distanceKm);
  if (safeDist <= 0) return 0;
  return Math.max(3, Math.round((safeDist / 55) * 60));
}

/**
 * Matches a Pirapemas - MA regional intercity corridor benchmark by coordinate proximity or city name.
 */
export function matchRegionalIntercityTariff(
  origin?: Partial<GeoPointData> & Pick<GeoPointData, 'lat' | 'lng'>,
  destination?: Partial<GeoPointData> & Pick<GeoPointData, 'lat' | 'lng'>
): RegionalIntercityTariff | null {
  if (!origin || !destination) return null;

  const originNorm = normalizeCityToken(origin.address || '');
  const isPirapemasOrigin =
    straightLineKm(origin, DEFAULT_CITY_CENTER) <= 18 || originNorm.includes('pirapemas');
  if (!isPirapemasOrigin) return null;

  const destNorm = normalizeCityToken(destination.address || '');

  // 1. Prefer explicit normalized city/alias match in destination address (avoids collision between close neighbors like Matões and Miranda)
  if (destNorm.length >= 4) {
    for (const city of REGIONAL_INTERCITY_TARIFFS) {
      if (city.aliases.some((alias) => destNorm.includes(alias))) {
        return city;
      }
    }
  }

  // 2. Fallback to the nearest regional city center within 12 km (e.g. map-pin / unnamed address)
  let closestCity: RegionalIntercityTariff | null = null;
  let closestKm = Infinity;
  for (const city of REGIONAL_INTERCITY_TARIFFS) {
    const dist = straightLineKm(destination, city);
    if (dist <= 12 && dist < closestKm) {
      closestKm = dist;
      closestCity = city;
    }
  }

  return closestCity;
}

/**
 * Computes the per-passenger split for shared Car rides (2+ passengers). Returns null for 1 person or Moto.
 */
export function calculatePerPassengerShare(
  totalFare: number,
  passengerCount: number,
  vehicleCategory: VehicleCategory = 'car'
): number | null {
  if (vehicleCategory === 'moto') return null;
  const clampedPassengers = Math.max(1, Math.min(6, Math.round(passengerCount || 1)));
  if (clampedPassengers <= 1) return null;
  return Number((totalFare / clampedPassengers).toFixed(2));
}

/**
 * Upgrades an untouched legacy factory tariff document (from earlier PiraMobi versions)
 * to the updated Pirapemas/Maranhão Car & Moto defaults while preserving any Admin customization.
 */
export function migrateLegacyDefaultTariffSettings(settings: TariffSettings): TariffSettings {
  const isExactLegacyDefaults =
    Number(settings.baseFare) === 6 &&
    Number(settings.pricePerKm) === 2.45 &&
    Number(settings.pricePerMinute ?? 0.42) === 0.42 &&
    Number(settings.extraPassengerFeePercent ?? 15) === 15 &&
    Number(settings.minimumFare) === 12 &&
    Number(settings.motoBaseFare ?? 4) === 4 &&
    Number(settings.motoPricePerKm ?? 1.45) === 1.45 &&
    Number(settings.motoPricePerMinute ?? 0.25) === 0.25 &&
    Number(settings.motoMinimumFare ?? 7) === 7;

  if (!isExactLegacyDefaults) return settings;

  return {
    ...settings,
    baseFare: DEFAULT_TARIFF_SETTINGS.baseFare,
    pricePerKm: DEFAULT_TARIFF_SETTINGS.pricePerKm,
    pricePerMinute: DEFAULT_TARIFF_SETTINGS.pricePerMinute,
    extraPassengerFeePercent: DEFAULT_TARIFF_SETTINGS.extraPassengerFeePercent,
    minimumFare: DEFAULT_TARIFF_SETTINGS.minimumFare,
    motoBaseFare: DEFAULT_TARIFF_SETTINGS.motoBaseFare,
    motoPricePerKm: DEFAULT_TARIFF_SETTINGS.motoPricePerKm,
    motoPricePerMinute: DEFAULT_TARIFF_SETTINGS.motoPricePerMinute,
    motoMinimumFare: DEFAULT_TARIFF_SETTINGS.motoMinimumFare,
  };
}

/**
 * Estimates ride fare in BRL using configurable tariff settings (Car or Moto),
 * applying Pirapemas regional corridor benchmarks when applicable and
 * adjusting proportionally for 2–4+ passengers (Car only).
 */
export function calculateEstimatedFare(
  distanceKm: number,
  settings: Pick<TariffSettings, 'baseFare' | 'pricePerKm' | 'minimumFare'> & {
    pricePerMinute?: number;
    extraPassengerFeePercent?: number;
    motoBaseFare?: number;
    motoPricePerKm?: number;
    motoPricePerMinute?: number;
    motoMinimumFare?: number;
  },
  durationMinutes = 0,
  passengerCount = 1,
  vehicleCategory: VehicleCategory = 'car',
  routeContext?: FareRouteContext
): number {
  const safeDist = Math.max(0, distanceKm);
  const safeMin = Math.max(0, durationMinutes);
  const isMoto = vehicleCategory === 'moto';
  const clampedPassengers = Math.max(1, Math.min(6, Math.round(passengerCount || 1)));
  const extraFeePct = Math.max(0, settings.extraPassengerFeePercent ?? 0);

  const regionalMatch = matchRegionalIntercityTariff(
    routeContext?.origin,
    routeContext?.destination
  );

  if (regionalMatch) {
    if (isMoto) {
      const motoKm = settings.motoPricePerKm ?? DEFAULT_TARIFF_SETTINGS.motoPricePerKm;
      const motoScale =
        DEFAULT_TARIFF_SETTINGS.motoPricePerKm > 0
          ? motoKm / DEFAULT_TARIFF_SETTINGS.motoPricePerKm
          : 1;
      return Number((regionalMatch.motoFare * motoScale).toFixed(2));
    }

    const carScale =
      DEFAULT_TARIFF_SETTINGS.pricePerKm > 0
        ? settings.pricePerKm / DEFAULT_TARIFF_SETTINGS.pricePerKm
        : 1;
    const baseCar1p = regionalMatch.car1Passenger * carScale;

    if (clampedPassengers === 1) {
      return Number(baseCar1p.toFixed(2));
    }

    const isDefaultScaleAndExtra =
      Math.abs(carScale - 1) < 0.001 &&
      Math.abs(extraFeePct - DEFAULT_TARIFF_SETTINGS.extraPassengerFeePercent) < 0.001;

    if (regionalMatch.car4Passengers && isDefaultScaleAndExtra) {
      const step = (regionalMatch.car4Passengers - regionalMatch.car1Passenger) / 3;
      return Number((regionalMatch.car1Passenger + (clampedPassengers - 1) * step).toFixed(2));
    }

    const multiplier = 1 + ((clampedPassengers - 1) * extraFeePct) / 100;
    return Number((baseCar1p * multiplier).toFixed(2));
  }

  const baseFare = isMoto ? (settings.motoBaseFare ?? DEFAULT_TARIFF_SETTINGS.motoBaseFare) : settings.baseFare;
  const pricePerKm = isMoto ? (settings.motoPricePerKm ?? DEFAULT_TARIFF_SETTINGS.motoPricePerKm) : settings.pricePerKm;
  const perMin = isMoto
    ? (settings.motoPricePerMinute ?? DEFAULT_TARIFF_SETTINGS.motoPricePerMinute)
    : (settings.pricePerMinute ?? 0);
  const minimumFare = isMoto
    ? (settings.motoMinimumFare ?? DEFAULT_TARIFF_SETTINGS.motoMinimumFare)
    : settings.minimumFare;

  const raw = baseFare + safeDist * pricePerKm + safeMin * perMin;
  const baseSinglePerson = Math.max(minimumFare, raw);

  if (isMoto) {
    return Number(baseSinglePerson.toFixed(2));
  }

  const extraPassengers = clampedPassengers - 1;
  const multiplier = 1 + (extraPassengers * extraFeePct) / 100;

  return Number((baseSinglePerson * multiplier).toFixed(2));
}

export function doesRideMatchDriverVehicle(
  rideVehicleType?: VehicleCategory,
  driverVehicleType?: VehicleCategory
): boolean {
  return (rideVehicleType || 'car') === (driverVehicleType || 'car');
}

export function sanitizePixKey(input: string): string {
  return input.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 140);
}

export function isValidPixKey(input: string): boolean {
  const cleaned = sanitizePixKey(input);
  if (cleaned.length === 0) return true; // Optional: driver may clear their Pix key
  return cleaned.length >= 5 && cleaned.length <= 140;
}

export function detectPixKeyLabel(pixKey: string): string {
  const cleaned = sanitizePixKey(pixKey);
  if (!cleaned) return 'Não cadastrada';
  if (cleaned.includes('@')) return 'E-mail';
  const digitsOnly = cleaned.replace(/\D/g, '');
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleaned)) {
    return 'Chave aleatória';
  }
  if (digitsOnly.length === 14) return 'CNPJ';
  if (digitsOnly.length === 11 && !cleaned.startsWith('(') && !cleaned.startsWith('+')) {
    return 'CPF ou Celular';
  }
  if (digitsOnly.length >= 10 && digitsOnly.length <= 13) return 'Telefone';
  return 'Chave Pix';
}

/**
 * Formats a numeric value in Brazilian Real (R$).
 */
export function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number.isFinite(value) ? value : 0);
}

/**
 * Formats an ISO timestamp string to Brazilian date/time format (dd/MM/yyyy HH:mm).
 */
export function formatDateTimeBR(isoDate?: string): string {
  if (!isoDate) return '—';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/**
 * Allowed ride state transitions enforced by both the client state machine and Firestore rules.
 */
const VALID_TRANSITIONS: Record<RideStatus, RideStatus[]> = {
  requested: ['searching_driver', 'accepted', 'cancelled', 'expired'],
  searching_driver: ['accepted', 'cancelled', 'expired'],
  accepted: ['driver_en_route', 'driver_arriving', 'driver_nearby', 'driver_arrived', 'in_progress', 'cancelled'],
  driver_en_route: ['driver_nearby', 'driver_arrived', 'in_progress', 'cancelled'],
  driver_arriving: ['driver_nearby', 'driver_arrived', 'in_progress', 'cancelled'],
  driver_nearby: ['driver_arrived', 'in_progress', 'cancelled'],
  driver_arrived: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
  expired: [],
};

export function canTransitionRideStatus(from: RideStatus, to: RideStatus): boolean {
  return VALID_TRANSITIONS[from]?.includes(to) ?? false;
}

export function isActiveRideStatus(status: RideStatus): boolean {
  return (
    status === 'requested' ||
    status === 'searching_driver' ||
    status === 'accepted' ||
    status === 'driver_en_route' ||
    status === 'driver_arriving' ||
    status === 'driver_nearby' ||
    status === 'driver_arrived' ||
    status === 'in_progress'
  );
}

export function isTerminalRideStatus(status: RideStatus): boolean {
  return status === 'completed' || status === 'cancelled' || status === 'expired';
}

export function getNextDriverStatus(current: RideStatus): {
  nextStatus: RideStatus;
  actionLabel: string;
} | null {
  switch (current) {
    case 'accepted':
      return { nextStatus: 'driver_en_route', actionLabel: 'Informar que estou a caminho' };
    case 'driver_en_route':
    case 'driver_arriving':
      return { nextStatus: 'driver_arrived', actionLabel: 'Informar chegada ao passageiro' };
    case 'driver_nearby':
      return { nextStatus: 'driver_arrived', actionLabel: 'Informar chegada ao passageiro' };
    case 'driver_arrived':
      return { nextStatus: 'in_progress', actionLabel: 'Iniciar corrida' };
    case 'in_progress':
      return { nextStatus: 'completed', actionLabel: 'Finalizar corrida' };
    default:
      return null;
  }
}

/**
 * Builds free external navigation URLs for Google Maps and Waze without any paid APIs.
 * Supports an optional intermediate waypoint (e.g., 1st stop: customer pickup, 2nd stop: final destination).
 */
export function buildGoogleMapsDirectionsUrl(
  origin: Pick<GeoPointData, 'lat' | 'lng'> | null | undefined,
  destination: Pick<GeoPointData, 'lat' | 'lng'>,
  waypoint?: Pick<GeoPointData, 'lat' | 'lng'> | null
): string {
  const originParam = origin ? `&origin=${origin.lat},${origin.lng}` : '';
  const waypointParam = waypoint ? `&waypoints=${waypoint.lat},${waypoint.lng}` : '';
  return `https://www.google.com/maps/dir/?api=1${originParam}&destination=${destination.lat},${destination.lng}${waypointParam}&travelmode=driving`;
}

export function buildWazeNavigationUrl(
  destination: Pick<GeoPointData, 'lat' | 'lng'>
): string {
  return `https://waze.com/ul?ll=${destination.lat},${destination.lng}&navigate=yes`;
}

export interface DriverNavigationTarget {
  phase: 'pickup_first' | 'destination_second';
  phaseLabel: string;
  stopAddress: string;
  primaryStop: GeoPointData;
  secondaryStop: GeoPointData | null;
  googleMapsUrl: string;
  wazeUrl: string;
}

/**
 * Resolves the driver's ordered navigation stops:
 * 1st stop = passenger pickup address (origin) until boarding;
 * 2nd stop = passenger destination once the trip is in_progress.
 */
export function resolveDriverNavigationTarget(
  ride: Pick<Ride, 'status' | 'origin' | 'destination'>,
  driverPoint?: LatLngPoint | null,
  gpsActive = false
): DriverNavigationTarget {
  const isPickup = isPickupApproachPhase(ride.status);
  const originArg = gpsActive && driverPoint ? driverPoint : null;

  if (isPickup) {
    return {
      phase: 'pickup_first',
      phaseLabel: '1ª parada · Buscar passageiro',
      stopAddress: ride.origin.address,
      primaryStop: ride.origin,
      secondaryStop: ride.destination,
      googleMapsUrl: buildGoogleMapsDirectionsUrl(originArg, ride.destination, ride.origin),
      wazeUrl: buildWazeNavigationUrl(ride.origin),
    };
  }

  return {
    phase: 'destination_second',
    phaseLabel: '2ª parada · Destino do passageiro',
    stopAddress: ride.destination.address,
    primaryStop: ride.destination,
    secondaryStop: null,
    googleMapsUrl: buildGoogleMapsDirectionsUrl(originArg, ride.destination),
    wazeUrl: buildWazeNavigationUrl(ride.destination),
  };
}

/**
 * Validates Brazilian license plates (Mercosul ABC1D23 or legacy ABC-1234 / ABC1234).
 */
export function normalizePlate(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 8);
}

export function isValidBrazilianPlate(plate: string): boolean {
  const clean = plate.toUpperCase().replace(/-/g, '').trim();
  return /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(clean);
}

/**
 * Validates Brazilian phone number (minimum 10 digits with DDD).
 */
export function isValidPhoneBR(phone: string): boolean {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 13;
}

export function generateSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}
