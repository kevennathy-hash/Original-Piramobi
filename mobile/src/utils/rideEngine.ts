import type { GeoPointData, RideStatus, TariffSettings, VehicleType } from '../types';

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
  return Math.max(0.5, Number((R * c * 1.25).toFixed(1)));
}

export function calculateEstimatedFare(
  distanceKm: number,
  settings: Pick<TariffSettings, 'baseFare' | 'pricePerKm' | 'minimumFare'>,
  vehicleType: VehicleType = 'car'
): number {
  const safeDist = Math.max(0, distanceKm);
  const multiplier = vehicleType === 'moto' ? 0.75 : 1;
  const minFare = vehicleType === 'moto' ? Math.max(7, Number((settings.minimumFare * 0.7).toFixed(2))) : settings.minimumFare;
  const raw = (settings.baseFare + safeDist * settings.pricePerKm) * multiplier;
  return Number(Math.max(minFare, raw).toFixed(2));
}

export function formatBRL(value: number): string {
  return `R$ ${value.toFixed(2).replace('.', ',')}`;
}

export function formatDateTimeBR(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

const VALID_TRANSITIONS: Record<RideStatus, RideStatus[]> = {
  requested: ['searching_driver', 'accepted', 'cancelled', 'expired'],
  searching_driver: ['accepted', 'cancelled', 'expired'],
  accepted: ['driver_arriving', 'cancelled'],
  driver_arriving: ['driver_arrived', 'cancelled'],
  driver_arrived: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
  expired: [],
};

export function canTransitionRideStatus(from: RideStatus, to: RideStatus): boolean {
  return VALID_TRANSITIONS[from]?.includes(to) ?? false;
}

export function getNextDriverStatus(
  current: RideStatus
): { nextStatus: RideStatus; actionLabel: string } | null {
  switch (current) {
    case 'accepted':
      return { nextStatus: 'driver_arriving', actionLabel: 'Estou a caminho do passageiro' };
    case 'driver_arriving':
      return { nextStatus: 'driver_arrived', actionLabel: 'Cheguei ao local de embarque' };
    case 'driver_arrived':
      return { nextStatus: 'in_progress', actionLabel: 'Iniciar viagem' };
    case 'in_progress':
      return { nextStatus: 'completed', actionLabel: 'Finalizar corrida' };
    default:
      return null;
  }
}

export function isActiveRideStatus(status: RideStatus): boolean {
  return (
    status === 'requested' ||
    status === 'searching_driver' ||
    status === 'accepted' ||
    status === 'driver_arriving' ||
    status === 'driver_arrived' ||
    status === 'in_progress'
  );
}

export function buildGoogleMapsDirectionsUrl(
  origin: Pick<GeoPointData, 'lat' | 'lng'>,
  destination: Pick<GeoPointData, 'lat' | 'lng'>
): string {
  return `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}&travelmode=driving`;
}

export function buildWazeNavigationUrl(destination: Pick<GeoPointData, 'lat' | 'lng'>): string {
  return `https://waze.com/ul?ll=${destination.lat},${destination.lng}&navigate=yes`;
}

export function normalizePlate(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 8);
}

export function isValidBrazilianPlate(plate: string): boolean {
  const clean = normalizePlate(plate);
  return /^[A-Z]{3}-?[0-9]{4}$/.test(clean) || /^[A-Z]{3}[0-9][A-Z][0-9]{2}$/.test(clean);
}

export function generateSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}
