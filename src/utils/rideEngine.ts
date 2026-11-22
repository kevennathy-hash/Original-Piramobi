import type { GeoPointData, RideStatus, TariffSettings, VehicleCategory } from '../types';

/**
 * Computes straight-line distance in kilometers between two coordinates using Haversine formula.
 * Applies an urban road factor (1.25x) strictly marked as an estimate when no paid routing API is used.
 */
export function calculateHaversineKm(
  origin: Pick<GeoPointData, 'lat' | 'lng'>,
  destination: Pick<GeoPointData, 'lat' | 'lng'>
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(destination.lat - origin.lat);
  const dLng = toRad(destination.lng - origin.lng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(origin.lat)) *
      Math.cos(toRad(destination.lat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const straightKm = R * c;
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
 * Estimates ride fare in BRL using configurable tariff settings (Car or Moto)
 * and applies an extra percentage surcharge per additional passenger beyond the 1st person (Car only).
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
  vehicleCategory: VehicleCategory = 'car'
): number {
  const safeDist = Math.max(0, distanceKm);
  const safeMin = Math.max(0, durationMinutes);

  const isMoto = vehicleCategory === 'moto';
  const baseFare = isMoto ? (settings.motoBaseFare ?? 4.0) : settings.baseFare;
  const pricePerKm = isMoto ? (settings.motoPricePerKm ?? 1.45) : settings.pricePerKm;
  const perMin = isMoto
    ? (settings.motoPricePerMinute ?? 0.25)
    : (settings.pricePerMinute ?? 0);
  const minimumFare = isMoto ? (settings.motoMinimumFare ?? 7.0) : settings.minimumFare;

  const raw = baseFare + safeDist * pricePerKm + safeMin * perMin;
  const baseSinglePerson = Math.max(minimumFare, raw);

  if (isMoto) {
    return Number(baseSinglePerson.toFixed(2));
  }

  const clampedPassengers = Math.max(1, Math.min(6, Math.round(passengerCount || 1)));
  const extraPassengers = clampedPassengers - 1;
  const extraFeePct = Math.max(0, settings.extraPassengerFeePercent ?? 0);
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
 */
export function buildGoogleMapsDirectionsUrl(
  origin: Pick<GeoPointData, 'lat' | 'lng'>,
  destination: Pick<GeoPointData, 'lat' | 'lng'>
): string {
  return `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}&travelmode=driving`;
}

export function buildWazeNavigationUrl(
  destination: Pick<GeoPointData, 'lat' | 'lng'>
): string {
  return `https://waze.com/ul?ll=${destination.lat},${destination.lng}&navigate=yes`;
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
