import type {
  RideVehicleInfo,
  ScheduledBookingStatus,
  ScheduledTrip,
  ScheduledTripBooking,
  ScheduledTripChat,
  ScheduledTripStatus,
  VehicleCategory,
} from '../types';

export const MAX_DRIVER_ACTIVE_SCHEDULED_TRIPS = 4;
export const MAX_SCHEDULE_HORIZON_DAYS = 7;
export const MAX_SCHEDULE_HORIZON_MS = MAX_SCHEDULE_HORIZON_DAYS * 24 * 60 * 60 * 1000;
export const SCHEDULED_HISTORY_RETENTION_MS = 24 * 60 * 60 * 1000;

export const SCHEDULED_TRIP_STATUS_LABELS: Record<ScheduledTripStatus, string> = {
  available: 'Disponível',
  partially_reserved: 'Parcialmente reservada',
  full: 'Lotada',
  in_progress: 'Em andamento',
  completed: 'Encerrada',
  cancelled: 'Cancelada',
  expired: 'Expirada',
};

export const SCHEDULED_BOOKING_STATUS_LABELS: Record<ScheduledBookingStatus, string> = {
  confirmed: 'Confirmada',
  cancelled: 'Cancelada',
  completed: 'Concluída',
};

export const SCHEDULED_TRIP_CANCEL_REASONS = [
  'Imprevisto com o veículo',
  'Condições da rodovia ou clima desfavorável',
  'Mudança de agenda do motorista',
  'Número insuficiente de passageiros',
];

export const SCHEDULED_BOOKING_CANCEL_REASONS = [
  'Mudei de plano / não vou mais viajar',
  'Imprevisto pessoal no horário da saída',
  'Encontrei outra alternativa de transporte',
  'Reservei por engano',
];

export function normalizeCitySearchText(value?: string | null): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function getScheduledBookingId(tripId: string, passengerId: string): string {
  return `bkg_${tripId}_${passengerId}`;
}

export function getScheduledChatId(tripId: string, passengerId: string): string {
  return `schchat_${tripId}_${passengerId}`;
}

export function formatScheduledDateBR(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return dateStr;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function toLocalDateInputValue(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseDepartureDateTimeMs(dateStr: string, timeStr: string): number | null {
  const dMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const tMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeStr.trim());
  if (!dMatch || !tMatch) return null;

  const year = Number(dMatch[1]);
  const month = Number(dMatch[2]);
  const day = Number(dMatch[3]);
  const hour = Number(tMatch[1]);
  const minute = Number(tMatch[2]);

  const parsed = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day ||
    parsed.getHours() !== hour ||
    parsed.getMinutes() !== minute
  ) {
    return null;
  }

  return parsed.getTime();
}

export function isScheduledTripActiveStatus(status: ScheduledTripStatus): boolean {
  return (
    status === 'available' ||
    status === 'partially_reserved' ||
    status === 'full' ||
    status === 'in_progress'
  );
}

export function isScheduledTripExpiredByTime(
  trip: Pick<ScheduledTrip, 'departureTimestamp' | 'status'>,
  nowMs = Date.now()
): boolean {
  if (trip.status === 'expired') return true;
  if (
    trip.status === 'in_progress' ||
    trip.status === 'completed' ||
    trip.status === 'cancelled'
  ) {
    return false;
  }
  return Number.isFinite(trip.departureTimestamp) && nowMs >= trip.departureTimestamp;
}

export function resolveEffectiveScheduledTripStatus(
  trip: Pick<ScheduledTrip, 'status' | 'availableSeats' | 'totalSeats' | 'departureTimestamp'>,
  nowMs = Date.now()
): ScheduledTripStatus {
  if (
    trip.status === 'completed' ||
    trip.status === 'cancelled' ||
    trip.status === 'expired' ||
    trip.status === 'in_progress'
  ) {
    return trip.status;
  }

  if (isScheduledTripExpiredByTime(trip, nowMs)) {
    return 'expired';
  }

  if (trip.availableSeats <= 0) {
    return 'full';
  }

  if (trip.availableSeats < trip.totalSeats) {
    return 'partially_reserved';
  }

  return 'available';
}

export function countDriverActiveScheduledTrips(
  trips: Pick<
    ScheduledTrip,
    'driverId' | 'status' | 'availableSeats' | 'totalSeats' | 'departureTimestamp'
  >[],
  driverId: string,
  nowMs = Date.now()
): number {
  let count = 0;
  for (const trip of trips) {
    if (trip.driverId !== driverId) continue;
    const effective = resolveEffectiveScheduledTripStatus(trip, nowMs);
    if (isScheduledTripActiveStatus(effective)) {
      count += 1;
    }
  }
  return count;
}

export interface CreateScheduledTripValidationInput {
  driverId: string;
  existingDriverTrips: Pick<
    ScheduledTrip,
    'id' | 'driverId' | 'status' | 'availableSeats' | 'totalSeats' | 'departureTimestamp'
  >[];
  originCity: string;
  destinationCity: string;
  departureDate: string;
  departureTime: string;
  totalSeats: number;
  pricePerSeat: number;
  departureLocation: string;
  vehicleType?: VehicleCategory;
  editingTripId?: string;
  alreadyBookedSeats?: number;
  nowMs?: number;
}

export interface ScheduledValidationResult {
  valid: boolean;
  error?: string;
  departureTimestamp?: number;
}

export function validateScheduledTripInput(
  input: CreateScheduledTripValidationInput
): ScheduledValidationResult {
  const nowMs = input.nowMs ?? Date.now();
  const origin = input.originCity.trim();
  const destination = input.destinationCity.trim();
  const departureLocation = input.departureLocation.trim();

  if (!input.editingTripId) {
    const activeCount = countDriverActiveScheduledTrips(
      input.existingDriverTrips,
      input.driverId,
      nowMs
    );
    if (activeCount >= MAX_DRIVER_ACTIVE_SCHEDULED_TRIPS) {
      return {
        valid: false,
        error: `Você atingiu o limite máximo de ${MAX_DRIVER_ACTIVE_SCHEDULED_TRIPS} viagens agendadas simultâneas. Encerre, cancele ou aguarde a conclusão de uma viagem existente para cadastrar outra.`,
      };
    }
  }

  if (origin.length < 2) {
    return { valid: false, error: 'Informe a cidade de origem da viagem.' };
  }
  if (destination.length < 2) {
    return { valid: false, error: 'Informe a cidade de destino da viagem.' };
  }
  if (normalizeCitySearchText(origin) === normalizeCitySearchText(destination)) {
    return {
      valid: false,
      error: 'A cidade de destino deve ser diferente da cidade de origem.',
    };
  }

  const departureTs = parseDepartureDateTimeMs(input.departureDate, input.departureTime);
  if (departureTs === null) {
    return {
      valid: false,
      error: 'Informe uma data e um horário válidos para a saída.',
    };
  }

  if (departureTs <= nowMs) {
    return {
      valid: false,
      error: 'Não é permitido agendar viagens com data ou horário anterior ao momento atual.',
    };
  }

  if (departureTs > nowMs + MAX_SCHEDULE_HORIZON_MS) {
    return {
      valid: false,
      error: `A data de saída pode ser agendada para no máximo ${MAX_SCHEDULE_HORIZON_DAYS} dias a partir de agora.`,
    };
  }

  const maxSeats = input.vehicleType === 'moto' ? 1 : 8;
  if (!Number.isInteger(input.totalSeats) || input.totalSeats < 1 || input.totalSeats > maxSeats) {
    return {
      valid: false,
      error:
        input.vehicleType === 'moto'
          ? 'Para viagens de moto, o máximo permitido é 1 vaga.'
          : 'Informe entre 1 e 8 vagas disponíveis.',
    };
  }

  if (
    typeof input.alreadyBookedSeats === 'number' &&
    input.totalSeats < input.alreadyBookedSeats
  ) {
    return {
      valid: false,
      error: `Já existem ${input.alreadyBookedSeats} vaga(s) reservada(s) nesta viagem.`,
    };
  }

  if (!Number.isFinite(input.pricePerSeat) || input.pricePerSeat <= 0 || input.pricePerSeat > 5000) {
    return {
      valid: false,
      error: 'Informe um valor de passagem válido maior que R$ 0,00.',
    };
  }

  if (departureLocation.length < 3) {
    return {
      valid: false,
      error: 'Informe o local de partida ou ponto de encontro.',
    };
  }

  return {
    valid: true,
    departureTimestamp: departureTs,
  };
}

export function computeTripStateAfterSeatDelta(
  trip: Pick<ScheduledTrip, 'availableSeats' | 'totalSeats'>,
  delta: -1 | 1
): { valid: boolean; nextAvailableSeats: number; nextStatus: ScheduledTripStatus } {
  const nextAvailableSeats = trip.availableSeats + delta;
  if (nextAvailableSeats < 0 || nextAvailableSeats > trip.totalSeats) {
    return {
      valid: false,
      nextAvailableSeats: trip.availableSeats,
      nextStatus: trip.availableSeats <= 0 ? 'full' : 'partially_reserved',
    };
  }

  const nextStatus: ScheduledTripStatus =
    nextAvailableSeats === 0
      ? 'full'
      : nextAvailableSeats < trip.totalSeats
        ? 'partially_reserved'
        : 'available';

  return {
    valid: true,
    nextAvailableSeats,
    nextStatus,
  };
}

export function validateBookingEligibility(params: {
  trip: Pick<
    ScheduledTrip,
    'id' | 'driverId' | 'status' | 'availableSeats' | 'totalSeats' | 'departureTimestamp'
  >;
  callerUid: string;
  existingBooking?: Pick<ScheduledTripBooking, 'status'> | null;
  pickupAddress: string;
  nowMs?: number;
}): { allowed: boolean; reason?: string } {
  const nowMs = params.nowMs ?? Date.now();
  if (!params.callerUid) {
    return { allowed: false, reason: 'Faça login para reservar uma vaga.' };
  }
  if (params.trip.driverId === params.callerUid) {
    return {
      allowed: false,
      reason: 'Você não pode reservar uma vaga na sua própria viagem publicada.',
    };
  }
  if (params.existingBooking && params.existingBooking.status === 'confirmed') {
    return {
      allowed: false,
      reason: 'Você já possui uma reserva confirmada nesta viagem.',
    };
  }

  const effectiveStatus = resolveEffectiveScheduledTripStatus(params.trip, nowMs);
  if (effectiveStatus === 'expired') {
    return {
      allowed: false,
      reason: 'Esta viagem já atingiu o horário de saída e foi encerrada automaticamente.',
    };
  }
  if (effectiveStatus === 'cancelled') {
    return { allowed: false, reason: 'Esta viagem foi cancelada pelo motorista.' };
  }
  if (effectiveStatus === 'completed') {
    return { allowed: false, reason: 'Esta viagem já foi encerrada.' };
  }
  if (effectiveStatus === 'in_progress') {
    return { allowed: false, reason: 'Esta viagem já foi iniciada.' };
  }
  if (effectiveStatus === 'full' || params.trip.availableSeats <= 0) {
    return { allowed: false, reason: 'Não há mais vagas disponíveis nesta viagem.' };
  }

  if (params.pickupAddress.trim().length < 5) {
    return {
      allowed: false,
      reason: 'Informe seu endereço completo de embarque para que o motorista possa buscá-lo.',
    };
  }

  return { allowed: true };
}

export function canPassengerCancelBooking(
  booking: Pick<ScheduledTripBooking, 'status' | 'passengerId'>,
  trip: Pick<
    ScheduledTrip,
    'status' | 'availableSeats' | 'totalSeats' | 'departureTimestamp'
  > | null | undefined,
  callerUid: string,
  nowMs = Date.now()
): { allowed: boolean; reason?: string } {
  if (!callerUid || booking.passengerId !== callerUid) {
    return { allowed: false, reason: 'Apenas o passageiro titular pode cancelar esta reserva.' };
  }
  if (booking.status === 'cancelled') {
    return { allowed: false, reason: 'Esta reserva já foi cancelada.' };
  }
  if (booking.status === 'completed') {
    return { allowed: false, reason: 'Esta reserva já foi concluída.' };
  }
  if (trip) {
    const effectiveStatus = resolveEffectiveScheduledTripStatus(trip, nowMs);
    if (
      effectiveStatus === 'in_progress' ||
      effectiveStatus === 'completed' ||
      effectiveStatus === 'cancelled' ||
      effectiveStatus === 'expired'
    ) {
      return {
        allowed: false,
        reason: 'Não é mais possível cancelar esta reserva após a saída ou encerramento da viagem.',
      };
    }
  }
  return { allowed: true };
}

export interface ScheduledTripSearchFilter {
  originQuery?: string;
  destinationQuery?: string;
  dateFilter?: string;
}

export interface PublicScheduledTripSummary {
  id: string;
  driverId: string;
  driverName: string;
  driverPhotoURL?: string;
  driverRating?: number;
  vehicleType: VehicleCategory;
  vehicleInfo?: RideVehicleInfo;
  originCity: string;
  destinationCity: string;
  departureDate: string;
  departureTime: string;
  departureTimestamp: number;
  departureLocation: string;
  pricePerSeat: number;
  totalSeats: number;
  availableSeats: number;
  description?: string;
  additionalInfo?: string;
  status: ScheduledTripStatus;
}

/**
 * Strips any internal/audit timestamps and exposes strictly public trip/driver data.
 * Passenger lists and pickup addresses NEVER exist on ScheduledTrip documents.
 */
export function toPublicScheduledTripSummary(
  trip: ScheduledTrip,
  nowMs = Date.now()
): PublicScheduledTripSummary {
  return {
    id: trip.id,
    driverId: trip.driverId,
    driverName: trip.driverName,
    driverPhotoURL: trip.driverPhotoURL,
    driverRating: trip.driverRating,
    vehicleType: trip.vehicleType,
    vehicleInfo: trip.vehicleInfo,
    originCity: trip.originCity,
    destinationCity: trip.destinationCity,
    departureDate: trip.departureDate,
    departureTime: trip.departureTime,
    departureTimestamp: trip.departureTimestamp,
    departureLocation: trip.departureLocation,
    pricePerSeat: trip.pricePerSeat,
    totalSeats: trip.totalSeats,
    availableSeats: trip.availableSeats,
    description: trip.description,
    additionalInfo: trip.additionalInfo,
    status: resolveEffectiveScheduledTripStatus(trip, nowMs),
  };
}

export function filterPublicScheduledTrips(
  trips: ScheduledTrip[],
  filter: ScheduledTripSearchFilter,
  nowMs = Date.now()
): PublicScheduledTripSummary[] {
  const normOrigin = normalizeCitySearchText(filter.originQuery);
  const normDest = normalizeCitySearchText(filter.destinationQuery);
  const dateFilter = (filter.dateFilter || '').trim();

  return trips
    .map((trip) => toPublicScheduledTripSummary(trip, nowMs))
    .filter((summary) => {
      if (summary.status !== 'available' && summary.status !== 'partially_reserved') {
        return false;
      }
      if (summary.availableSeats <= 0) {
        return false;
      }
      if (normOrigin && !normalizeCitySearchText(summary.originCity).includes(normOrigin)) {
        return false;
      }
      if (normDest && !normalizeCitySearchText(summary.destinationCity).includes(normDest)) {
        return false;
      }
      if (dateFilter && summary.departureDate !== dateFilter) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.departureTimestamp - b.departureTimestamp);
}

export function isScheduledChatOpenForSending(
  chat: Pick<ScheduledTripChat, 'status'> | null | undefined,
  trip?: Pick<
    ScheduledTrip,
    'status' | 'availableSeats' | 'totalSeats' | 'departureTimestamp'
  > | null,
  booking?: Pick<ScheduledTripBooking, 'status'> | null,
  nowMs = Date.now()
): boolean {
  if (!chat || chat.status !== 'active') return false;
  if (booking && booking.status !== 'confirmed') return false;
  if (trip) {
    const effective = resolveEffectiveScheduledTripStatus(trip, nowMs);
    if (effective === 'completed' || effective === 'cancelled' || effective === 'expired') {
      return false;
    }
  }
  return true;
}

export function filterVisibleBookingsForPassenger(
  bookings: ScheduledTripBooking[],
  passengerUid: string
): ScheduledTripBooking[] {
  return bookings.filter((b) => b.passengerId === passengerUid);
}

export function filterVisibleBookingsForDriver(
  bookings: ScheduledTripBooking[],
  driverUid: string,
  tripId?: string
): ScheduledTripBooking[] {
  return bookings.filter(
    (b) => b.driverId === driverUid && (!tripId || b.tripId === tripId)
  );
}
