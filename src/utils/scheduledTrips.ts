import type {
  RideVehicleInfo,
  ScheduledBookingStatus,
  ScheduledTrip,
  ScheduledTripBooking,
  ScheduledTripChat,
  ScheduledTripMessage,
  ScheduledTripStatus,
  VehicleCategory,
} from '../types';

export const MAX_DRIVER_ACTIVE_SCHEDULED_TRIPS = 4;
export const MAX_SCHEDULE_HORIZON_DAYS = 7;
export const MAX_SCHEDULE_HORIZON_MS = MAX_SCHEDULE_HORIZON_DAYS * 24 * 60 * 60 * 1000;
export const SCHEDULED_HISTORY_RETENTION_MS = 24 * 60 * 60 * 1000;

export const AMERICA_FORTALEZA_TIMEZONE = 'America/Fortaleza';
// Brazil ended DST in 2019; America/Fortaleza is permanently UTC-03:00.
export const AMERICA_FORTALEZA_OFFSET_HOURS = -3;
export const AMERICA_FORTALEZA_OFFSET_MS = AMERICA_FORTALEZA_OFFSET_HOURS * 60 * 60 * 1000;

export const MANDATORY_BOOKING_CUTOFF_NOTICE =
  'IMPORTANTE: As reservas desta viagem podem ser realizadas somente até o horário de partida. Após esse horário, as reservas serão encerradas automaticamente.';

export const DRIVER_COMPLETE_TRIP_CONFIRM_TEXT =
  'Deseja realmente finalizar esta viagem? Confirme somente se o percurso já foi concluído.';

export const SCHEDULED_TRIP_STATUS_LABELS: Record<ScheduledTripStatus, string> = {
  available: 'Publicada · Disponível',
  partially_reserved: 'Publicada · Parcialmente reservada',
  full: 'Publicada · Lotada',
  reservations_closed: 'Reservas encerradas',
  in_progress: 'Em andamento',
  completed: 'Finalizada',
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

export function toFortalezaDateParts(nowMs = Date.now()): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dateStr: string;
  timeStr: string;
} {
  const shifted = new Date(nowMs + AMERICA_FORTALEZA_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const second = shifted.getUTCSeconds();
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const hh = String(hour).padStart(2, '0');
  const mi = String(minute).padStart(2, '0');
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dateStr: `${year}-${mm}-${dd}`,
    timeStr: `${hh}:${mi}`,
  };
}

export function toLocalDateInputValue(nowMs = Date.now()): string {
  return toFortalezaDateParts(nowMs).dateStr;
}

export function formatFortalezaDateTimeBR(ms = Date.now()): string {
  const parts = toFortalezaDateParts(ms);
  return `${formatScheduledDateBR(parts.dateStr)} às ${parts.timeStr}`;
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

  // Validate calendar boundaries strictly in UTC before offsetting UTC-03:00 -> UTC
  const calendarCheck = new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day ||
    calendarCheck.getUTCHours() !== hour ||
    calendarCheck.getUTCMinutes() !== minute
  ) {
    return null;
  }

  return Date.UTC(year, month - 1, day, hour - AMERICA_FORTALEZA_OFFSET_HOURS, minute, 0, 0);
}

export function isScheduledTripActiveStatus(status: ScheduledTripStatus): boolean {
  return (
    status === 'available' ||
    status === 'partially_reserved' ||
    status === 'full' ||
    status === 'reservations_closed' ||
    status === 'in_progress'
  );
}

export function isScheduledTripDepartureReached(
  trip: Pick<ScheduledTrip, 'departureTimestamp' | 'status'>,
  nowMs = Date.now()
): boolean {
  if (trip.status === 'completed' || trip.status === 'cancelled' || trip.status === 'expired') {
    return false;
  }
  return Number.isFinite(trip.departureTimestamp) && nowMs >= trip.departureTimestamp;
}

export function isScheduledTripReservationsClosed(
  trip: Pick<ScheduledTrip, 'departureTimestamp' | 'status' | 'reservationsClosed'>,
  nowMs = Date.now()
): boolean {
  if (
    trip.reservationsClosed === true ||
    trip.status === 'reservations_closed' ||
    trip.status === 'in_progress' ||
    trip.status === 'completed' ||
    trip.status === 'cancelled' ||
    trip.status === 'expired'
  ) {
    return true;
  }
  return Number.isFinite(trip.departureTimestamp) && nowMs >= trip.departureTimestamp;
}

export function isScheduledTripExpiredByTime(
  trip: Pick<ScheduledTrip, 'departureTimestamp' | 'status'>,
  _nowMs = Date.now()
): boolean {
  return trip.status === 'expired';
}

export function deriveScheduledTripStatusFromSeats(params: {
  availableSeats: number;
  totalSeats: number;
  seatStatuses?: Record<string, import('../types').SeatStatus>;
}): ScheduledTripStatus {
  if (params.availableSeats <= 0) {
    return 'full';
  }
  if (params.seatStatuses && Object.keys(params.seatStatuses).length > 0) {
    let hasPassengerOccupancy = false;
    for (let s = 1; s <= params.totalSeats; s += 1) {
      const st = params.seatStatuses[String(s)];
      if (st === 'reserved' || st === 'validated') {
        hasPassengerOccupancy = true;
        break;
      }
    }
    return hasPassengerOccupancy ? 'partially_reserved' : 'available';
  }
  if (params.availableSeats < params.totalSeats) {
    return 'partially_reserved';
  }
  return 'available';
}

export function resolveEffectiveScheduledTripStatus(
  trip: Pick<
    ScheduledTrip,
    | 'status'
    | 'availableSeats'
    | 'totalSeats'
    | 'departureTimestamp'
    | 'seatStatuses'
    | 'reservationsClosed'
  >,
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

  if (isScheduledTripDepartureReached(trip, nowMs)) {
    return 'in_progress';
  }

  if (trip.status === 'reservations_closed' || trip.reservationsClosed === true) {
    return 'reservations_closed';
  }

  return deriveScheduledTripStatusFromSeats({
    availableSeats: trip.availableSeats,
    totalSeats: trip.totalSeats,
    seatStatuses: trip.seatStatuses,
  });
}

export interface ScheduledTripDisplayBadge {
  primaryLabel:
    | 'PUBLICADA'
    | 'RESERVAS ENCERRADAS'
    | 'EM ANDAMENTO'
    | 'FINALIZADA'
    | 'CANCELADA'
    | 'EXPIRADA';
  detailLabel: string;
  isReservationsClosed: boolean;
  isInProgress: boolean;
  isTerminal: boolean;
}

export function getScheduledTripDisplayBadge(
  trip: Pick<
    ScheduledTrip,
    | 'status'
    | 'availableSeats'
    | 'totalSeats'
    | 'departureTimestamp'
    | 'seatStatuses'
    | 'reservationsClosed'
  >,
  nowMs = Date.now()
): ScheduledTripDisplayBadge {
  const effective = resolveEffectiveScheduledTripStatus(trip, nowMs);
  const closed = isScheduledTripReservationsClosed(trip, nowMs);

  if (effective === 'completed') {
    return {
      primaryLabel: 'FINALIZADA',
      detailLabel: 'Viagem concluída',
      isReservationsClosed: true,
      isInProgress: false,
      isTerminal: true,
    };
  }
  if (effective === 'cancelled') {
    return {
      primaryLabel: 'CANCELADA',
      detailLabel: 'Viagem cancelada',
      isReservationsClosed: true,
      isInProgress: false,
      isTerminal: true,
    };
  }
  if (effective === 'expired') {
    return {
      primaryLabel: 'EXPIRADA',
      detailLabel: 'Horário encerrado',
      isReservationsClosed: true,
      isInProgress: false,
      isTerminal: true,
    };
  }
  if (effective === 'in_progress') {
    return {
      primaryLabel: 'EM ANDAMENTO',
      detailLabel: 'RESERVAS ENCERRADAS',
      isReservationsClosed: true,
      isInProgress: true,
      isTerminal: false,
    };
  }
  if (effective === 'reservations_closed' || closed) {
    return {
      primaryLabel: 'RESERVAS ENCERRADAS',
      detailLabel: 'Sem novas reservas',
      isReservationsClosed: true,
      isInProgress: false,
      isTerminal: false,
    };
  }

  const seatDetail =
    effective === 'full'
      ? 'Lotada'
      : effective === 'partially_reserved'
        ? 'Parcialmente reservada'
        : 'Disponível para reservas';

  return {
    primaryLabel: 'PUBLICADA',
    detailLabel: seatDetail,
    isReservationsClosed: false,
    isInProgress: false,
    isTerminal: false,
  };
}

export function canDriverFinalizeScheduledTrip(
  trip: Pick<
    ScheduledTrip,
    | 'driverId'
    | 'status'
    | 'departureDate'
    | 'departureTimestamp'
    | 'availableSeats'
    | 'totalSeats'
    | 'seatStatuses'
    | 'reservationsClosed'
  >,
  driverId: string,
  nowMs = Date.now()
): boolean {
  if (!driverId || trip.driverId !== driverId) return false;
  const effective = resolveEffectiveScheduledTripStatus(trip, nowMs);
  if (effective === 'completed' || effective === 'cancelled' || effective === 'expired') {
    return false;
  }
  if (effective === 'in_progress') {
    return true;
  }
  const todayFortaleza = toLocalDateInputValue(nowMs);
  return trip.departureDate <= todayFortaleza || isScheduledTripDepartureReached(trip, nowMs);
}

export function getScheduledTripRelativeDayLabel(
  departureDate: string,
  nowMs = Date.now()
): string {
  const todayStr = toLocalDateInputValue(nowMs);
  if (departureDate === todayStr) return 'HOJE';
  const tomorrowStr = toLocalDateInputValue(nowMs + 24 * 60 * 60 * 1000);
  if (departureDate === tomorrowStr) return 'AMANHÃ';
  return formatScheduledDateBR(departureDate);
}

export function sortScheduledTripsChronologically<
  T extends { id: string; departureTimestamp: number; createdAt?: string },
>(trips: T[], _nowMs = Date.now()): T[] {
  return [...trips].sort((a, b) => {
    const depDiff = (a.departureTimestamp || 0) - (b.departureTimestamp || 0);
    if (depDiff !== 0) return depDiff;
    const createdA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const createdB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (createdA !== createdB) return createdA - createdB;
    return String(a.id).localeCompare(String(b.id));
  });
}

export interface DriverScheduledTripSections<T extends ScheduledTrip = ScheduledTrip> {
  hoje: T[];
  proximas: T[];
  emAndamento: T[];
  finalizadas: T[];
  canceladas: T[];
  expiradas: T[];
}

export function groupDriverScheduledTripsIntoSections<T extends ScheduledTrip>(
  trips: T[],
  nowMs = Date.now()
): DriverScheduledTripSections<T> {
  const todayStr = toLocalDateInputValue(nowMs);
  const hoje: T[] = [];
  const proximas: T[] = [];
  const emAndamento: T[] = [];
  const finalizadas: T[] = [];
  const canceladas: T[] = [];
  const expiradas: T[] = [];

  for (const trip of trips) {
    const effective = resolveEffectiveScheduledTripStatus(trip, nowMs);
    if (effective === 'in_progress') {
      emAndamento.push(trip);
    } else if (effective === 'completed') {
      finalizadas.push(trip);
    } else if (effective === 'cancelled') {
      canceladas.push(trip);
    } else if (effective === 'expired') {
      expiradas.push(trip);
    } else if (trip.departureDate <= todayStr) {
      hoje.push(trip);
    } else {
      proximas.push(trip);
    }
  }

  return {
    hoje: sortScheduledTripsChronologically(hoje, nowMs),
    proximas: sortScheduledTripsChronologically(proximas, nowMs),
    emAndamento: sortScheduledTripsChronologically(emAndamento, nowMs),
    finalizadas: [...finalizadas].sort((a, b) => {
      const finA = a.completedAt ? new Date(a.completedAt).getTime() : a.departureTimestamp;
      const finB = b.completedAt ? new Date(b.completedAt).getTime() : b.departureTimestamp;
      return finB - finA;
    }),
    canceladas: [...canceladas].sort((a, b) => {
      const canA = a.cancelledAt ? new Date(a.cancelledAt).getTime() : a.departureTimestamp;
      const canB = b.cancelledAt ? new Date(b.cancelledAt).getTime() : b.departureTimestamp;
      return canB - canA;
    }),
    expiradas: [...expiradas].sort((a, b) => b.departureTimestamp - a.departureTimestamp),
  };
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

export interface ScheduledTripFormValues {
  vehicleType: '' | 'car' | 'van';
  originCity: string;
  destinationCity: string;
  departureDate: string;
  departureTime: string;
  totalSeats: string;
  pricePerSeat: string;
  departureLocation: string;
  description: string;
  additionalInfo: string;
}

export function createEmptyScheduledTripFormValues(): ScheduledTripFormValues {
  return {
    vehicleType: '',
    originCity: '',
    destinationCity: '',
    departureDate: '',
    departureTime: '',
    totalSeats: '',
    pricePerSeat: '',
    departureLocation: '',
    description: '',
    additionalInfo: '',
  };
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
  availableSeats?: number;
  pricePerSeat: number;
  departureLocation: string;
  vehicleType?: VehicleCategory | '';
  requireVehicleSelection?: boolean;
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

  if (input.requireVehicleSelection && !input.vehicleType) {
    return {
      valid: false,
      error: 'Selecione o tipo de veículo (Carro de passeio ou Van) para configurar os assentos.',
    };
  }

  const maxSeats =
    input.vehicleType === 'moto' ? 1 : input.vehicleType === 'van' ? 15 : 4;
  if (!Number.isInteger(input.totalSeats) || input.totalSeats < 1 || input.totalSeats > maxSeats) {
    return {
      valid: false,
      error:
        input.vehicleType === 'moto'
          ? 'Para viagens de moto, o máximo permitido é 1 vaga.'
          : input.vehicleType === 'van'
            ? 'Para viagens de van, a capacidade configurável é de até 15 assentos.'
            : 'Para viagens de carro, a capacidade configurável é de até 4 assentos.',
    };
  }

  if (typeof input.availableSeats === 'number') {
    if (!Number.isInteger(input.availableSeats) || input.availableSeats < 1) {
      return {
        valid: false,
        error: 'Deixe pelo menos 1 assento disponível para reservas no aplicativo.',
      };
    }
    if (input.availableSeats > input.totalSeats) {
      return {
        valid: false,
        error: 'A quantidade de vagas disponíveis não pode exceder a capacidade do veículo.',
      };
    }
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
  trip: Pick<ScheduledTrip, 'availableSeats' | 'totalSeats' | 'seatStatuses'>,
  delta: number,
  nextSeatStatusesOverride?: Record<string, import('../types').SeatStatus>
): { valid: boolean; nextAvailableSeats: number; nextStatus: ScheduledTripStatus } {
  const effectiveStatuses = nextSeatStatusesOverride ?? trip.seatStatuses;
  if (!Number.isInteger(delta) || delta === 0) {
    return {
      valid: false,
      nextAvailableSeats: trip.availableSeats,
      nextStatus: deriveScheduledTripStatusFromSeats({
        availableSeats: trip.availableSeats,
        totalSeats: trip.totalSeats,
        seatStatuses: effectiveStatuses,
      }),
    };
  }
  const nextAvailableSeats = trip.availableSeats + delta;
  if (nextAvailableSeats < 0 || nextAvailableSeats > trip.totalSeats) {
    return {
      valid: false,
      nextAvailableSeats: trip.availableSeats,
      nextStatus: deriveScheduledTripStatusFromSeats({
        availableSeats: trip.availableSeats,
        totalSeats: trip.totalSeats,
        seatStatuses: effectiveStatuses,
      }),
    };
  }

  const nextStatus = deriveScheduledTripStatusFromSeats({
    availableSeats: nextAvailableSeats,
    totalSeats: trip.totalSeats,
    seatStatuses: effectiveStatuses,
  });

  return {
    valid: true,
    nextAvailableSeats,
    nextStatus,
  };
}

export function validateBookingEligibility(params: {
  trip: Pick<
    ScheduledTrip,
    | 'id'
    | 'driverId'
    | 'status'
    | 'availableSeats'
    | 'totalSeats'
    | 'departureTimestamp'
    | 'reservationsClosed'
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
      reason: 'Esta viagem atingiu o horário de partida e teve suas reservas encerradas.',
    };
  }
  if (effectiveStatus === 'cancelled') {
    return { allowed: false, reason: 'Esta viagem foi cancelada pelo motorista.' };
  }
  if (effectiveStatus === 'completed') {
    return { allowed: false, reason: 'Esta viagem já foi finalizada.' };
  }
  if (
    effectiveStatus === 'in_progress' ||
    effectiveStatus === 'reservations_closed' ||
    isScheduledTripReservationsClosed(params.trip, nowMs)
  ) {
    return {
      allowed: false,
      reason:
        'As reservas desta viagem foram encerradas automaticamente no horário de partida.',
    };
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
  booking: Pick<ScheduledTripBooking, 'status' | 'passengerId'> & {
    tripDepartureTimestamp?: number;
  },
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
  } else if (
    typeof booking.tripDepartureTimestamp === 'number' &&
    Number.isFinite(booking.tripDepartureTimestamp) &&
    nowMs >= booking.tripDepartureTimestamp
  ) {
    return {
      allowed: false,
      reason: 'Não é mais possível cancelar esta reserva após o horário de saída da viagem.',
    };
  }
  return { allowed: true };
}

export interface ScheduledDiagnosticMeta {
  action: ScheduledActionKind;
  stage: string;
  code?: string;
  path?: string;
  originalMessage?: string;
}

export class ScheduledDiagnosticError extends Error {
  readonly code?: string;
  readonly stage: string;
  readonly path?: string;
  readonly action: ScheduledActionKind;
  readonly originalMessage?: string;
  readonly alreadyFormatted = true;

  constructor(message: string, meta: ScheduledDiagnosticMeta) {
    super(message);
    this.name = 'ScheduledDiagnosticError';
    this.code = meta.code;
    this.stage = meta.stage;
    this.path = meta.path;
    this.action = meta.action;
    this.originalMessage = meta.originalMessage;
  }
}

export function isScheduledDiagnosticError(error: unknown): error is ScheduledDiagnosticError {
  return (
    error instanceof ScheduledDiagnosticError ||
    (typeof error === 'object' &&
      error !== null &&
      'alreadyFormatted' in error &&
      (error as { alreadyFormatted?: unknown }).alreadyFormatted === true &&
      error instanceof Error)
  );
}

function extractScheduledRawMessage(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  if (error instanceof Error) {
    const msg = error.message || '';
    if (msg.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(msg) as { error?: unknown };
        if (typeof parsed.error === 'string') {
          return parsed.error;
        }
      } catch {
        // Ignore invalid JSON wrapper
      }
    }
    return msg;
  }
  if (typeof error === 'object' && error !== null) {
    const obj = error as { message?: unknown; error?: unknown };
    return String(obj.message || obj.error || '');
  }
  return String(error);
}

export function extractFirebaseErrorCode(error: unknown): string | undefined {
  if (!error) return undefined;
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const rawCode = (error as { code?: unknown }).code;
    if (typeof rawCode === 'string' && rawCode.trim()) {
      return rawCode.trim();
    }
  }
  const msg = extractScheduledRawMessage(error);
  const codeMatch = /\((?:firestore\/|auth\/)?([a-z0-9-]+)\)/i.exec(msg);
  if (codeMatch?.[1]) {
    return codeMatch[1].toLowerCase();
  }
  const lower = msg.toLowerCase();
  if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied') || lower.includes('permission_denied')) {
    return 'permission-denied';
  }
  if (lower.includes('unauthenticated')) return 'unauthenticated';
  if (lower.includes('failed-precondition')) return 'failed-precondition';
  if (lower.includes('aborted')) return 'aborted';
  if (lower.includes('not-found')) return 'not-found';
  if (lower.includes('unavailable') || lower.includes('offline')) return 'unavailable';
  if (lower.includes('deadline-exceeded') || lower.includes('timeout')) return 'deadline-exceeded';
  return undefined;
}

export function buildScheduledDiagnosticTag(meta: {
  code?: string;
  stage?: string;
  path?: string;
}): string {
  const parts: string[] = [];
  if (meta.code) parts.push(`código: ${meta.code}`);
  if (meta.stage) parts.push(`etapa: ${meta.stage}`);
  if (meta.path) parts.push(`doc: ${meta.path}`);
  return parts.length > 0 ? `[${parts.join(' | ')}]` : '';
}

function resolveBaseScheduledActionErrorBR(
  error: unknown,
  action: ScheduledActionKind,
  code?: string
): string {
  const raw = `${code || ''} ${extractScheduledRawMessage(error)}`.toLowerCase();

  if (
    raw.includes('offline') ||
    raw.includes('unavailable') ||
    raw.includes('network') ||
    raw.includes('failed to fetch') ||
    raw.includes('timeout') ||
    raw.includes('deadline-exceeded')
  ) {
    return 'Sem conexão estável com a internet no momento. Verifique seu sinal e tente novamente.';
  }

  if (raw.includes('unauthenticated')) {
    return 'Sua sessão expirou no servidor. Faça login novamente e tente de novo.';
  }

  if (
    raw.includes('permission-denied') ||
    raw.includes('permission_denied') ||
    raw.includes('insufficient permissions')
  ) {
    if (action === 'cancel_booking') {
      return 'Não foi possível cancelar esta reserva no servidor. Verifique se a viagem já saiu, foi cancelada ou atualize sua sessão e tente novamente.';
    }
    if (action === 'cancel_trip') {
      return 'Não foi possível cancelar esta viagem no servidor. Verifique se você está autenticado como motorista responsável ou atualize a página.';
    }
    if (action === 'reserve') {
      return 'Não foi possível concluir a reserva desta vaga. A viagem pode ter lotado, expirado ou sua conta está temporariamente restrita.';
    }
    if (action === 'chat') {
      return 'Esta conversa foi encerrada ou você não tem permissão para enviar mensagens nela.';
    }
    return 'Não foi possível atualizar o status desta viagem no servidor. Atualize a tela e tente novamente.';
  }

  if (raw.includes('aborted') || raw.includes('failed-precondition')) {
    if (action === 'cancel_booking') {
      return 'O status da viagem mudou durante o cancelamento. Atualize e tente novamente.';
    }
    return 'Esta viagem foi atualizada recentemente. Recarregue os detalhes e tente novamente.';
  }

  const rawMsg = extractScheduledRawMessage(error).trim();
  if (rawMsg && !rawMsg.startsWith('{') && !rawMsg.toLowerCase().includes('firebaseerror:')) {
    return rawMsg;
  }

  if (action === 'cancel_booking') {
    return 'Não foi possível cancelar sua reserva agora. Tente novamente em instantes.';
  }
  if (action === 'cancel_trip') {
    return 'Não foi possível cancelar a viagem agora. Tente novamente em instantes.';
  }
  if (action === 'reserve') {
    return 'Não foi possível confirmar sua reserva agora. Tente novamente.';
  }
  if (action === 'chat') {
    return 'Não foi possível enviar a mensagem no chat.';
  }
  return 'Não foi possível atualizar a viagem agendada.';
}

export function createScheduledDiagnosticError(params: {
  error: unknown;
  action: ScheduledActionKind;
  stage: string;
  path?: string;
  userMessageOverride?: string;
}): ScheduledDiagnosticError {
  if (isScheduledDiagnosticError(params.error)) {
    return params.error;
  }
  const code = extractFirebaseErrorCode(params.error);
  const originalMessage = extractScheduledRawMessage(params.error) || undefined;
  const baseMessage =
    params.userMessageOverride ||
    resolveBaseScheduledActionErrorBR(params.error, params.action, code);
  const tag = buildScheduledDiagnosticTag({
    code,
    stage: params.stage,
    path: params.path,
  });
  const finalMessage =
    tag && !baseMessage.includes('[código:') && !baseMessage.includes('[etapa:')
      ? `${baseMessage} ${tag}`
      : baseMessage;

  return new ScheduledDiagnosticError(finalMessage, {
    action: params.action,
    stage: params.stage,
    code,
    path: params.path,
    originalMessage,
  });
}

export type ScheduledActionKind =
  | 'reserve'
  | 'cancel_booking'
  | 'cancel_trip'
  | 'start_trip'
  | 'complete_trip'
  | 'validate_ticket'
  | 'chat';

/**
 * Formats Firestore / permission / network errors from Viagens Agendadas
 * into clear Brazilian Portuguese messages while preserving non-PII diagnostic metadata
 * (code, stage, path) and preventing double-masking of already-classified errors.
 */
export function formatScheduledActionErrorBR(
  error: unknown,
  action: ScheduledActionKind = 'cancel_booking'
): string {
  if (isScheduledDiagnosticError(error)) {
    return error.message;
  }

  const rawMsg = extractScheduledRawMessage(error).trim();
  if (rawMsg && (rawMsg.includes('[código:') || rawMsg.includes('[etapa:'))) {
    return rawMsg;
  }

  const code = extractFirebaseErrorCode(error);
  const baseMessage = resolveBaseScheduledActionErrorBR(error, action, code);

  if (code && !baseMessage.includes(code)) {
    const tag = buildScheduledDiagnosticTag({ code });
    return tag ? `${baseMessage} ${tag}` : baseMessage;
  }

  return baseMessage;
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
  seatNumbers?: number[];
  availableSeatNumbers?: number[];
  blockedSeatNumbers?: number[];
  seatStatuses?: ScheduledTrip['seatStatuses'];
  reservationsClosed?: boolean;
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
    ...(trip.seatNumbers ? { seatNumbers: trip.seatNumbers } : {}),
    ...(trip.availableSeatNumbers ? { availableSeatNumbers: trip.availableSeatNumbers } : {}),
    ...(trip.blockedSeatNumbers ? { blockedSeatNumbers: trip.blockedSeatNumbers } : {}),
    ...(trip.seatStatuses ? { seatStatuses: trip.seatStatuses } : {}),
    ...(trip.reservationsClosed ? { reservationsClosed: true } : {}),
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

  const visible = trips
    .filter((trip) => !isScheduledTripReservationsClosed(trip, nowMs))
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
    });

  return sortScheduledTripsChronologically(visible, nowMs);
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

function parseIsoMs(iso?: string | null): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Computes the exact 24h retention expiration timestamp (ms) when a scheduled trip
 * transitions to `expired`. Always anchors to `departureTimestamp + 24h` so opening
 * the app days later NEVER postpones deletion by another 24 hours.
 */
export function computeTripExpirationHistoryMs(
  departureTimestamp?: number | null,
  nowMs = Date.now()
): number {
  if (typeof departureTimestamp === 'number' && Number.isFinite(departureTimestamp) && departureTimestamp > 0) {
    return departureTimestamp + SCHEDULED_HISTORY_RETENTION_MS;
  }
  return nowMs + SCHEDULED_HISTORY_RETENTION_MS;
}

/**
 * Returns true if an `expired` trip is missing `historyExpiresAt`/`ttlDeleteAt` or carries a
 * stale future timestamp shifted beyond `departureTimestamp + 24h` (caused by earlier Date.now()+24h writes).
 */
export function isScheduledTripHistoryStaleRepairNeeded(
  trip: Pick<
    ScheduledTrip,
    'status' | 'departureTimestamp' | 'historyExpiresAt' | 'ttlDeleteAt'
  >
): boolean {
  if (trip.status !== 'expired') return false;
  if (!Number.isFinite(trip.departureTimestamp) || trip.departureTimestamp <= 0) return false;
  const expectedMs = computeTripExpirationHistoryMs(trip.departureTimestamp);
  const storedHistoryMs = parseIsoMs(trip.historyExpiresAt);
  const storedTtlMs = parseIsoMs(trip.ttlDeleteAt);
  if (storedHistoryMs === null || storedHistoryMs > expectedMs + 60_000) {
    return true;
  }
  if (storedTtlMs === null || storedTtlMs > expectedMs + 60_000) {
    return true;
  }
  return false;
}

/**
 * Resolves the exact timestamp (ms) at which a terminal/expired scheduled trip
 * reaches its 24-hour cleanup threshold.
 * Returns null for active/future trips so they are NEVER deleted prematurely.
 */
export function resolveScheduledTripCleanupAtMs(
  trip: Pick<
    ScheduledTrip,
    | 'status'
    | 'availableSeats'
    | 'totalSeats'
    | 'departureTimestamp'
    | 'cancelledAt'
    | 'completedAt'
    | 'updatedAt'
    | 'historyExpiresAt'
    | 'ttlDeleteAt'
  >,
  nowMs = Date.now()
): number | null {
  if (trip.status === 'in_progress') {
    return null;
  }

  const historyExpMs = parseIsoMs(trip.historyExpiresAt);
  const ttlMs = parseIsoMs(trip.ttlDeleteAt);
  const minStoredExpiryMs =
    historyExpMs !== null && ttlMs !== null
      ? Math.min(historyExpMs, ttlMs)
      : historyExpMs ?? ttlMs;

  if (trip.status === 'cancelled') {
    const cancelledMs = parseIsoMs(trip.cancelledAt) ?? parseIsoMs(trip.updatedAt);
    const derived = cancelledMs !== null ? cancelledMs + SCHEDULED_HISTORY_RETENTION_MS : null;
    if (minStoredExpiryMs !== null && derived !== null) {
      return Math.min(minStoredExpiryMs, derived);
    }
    return minStoredExpiryMs ?? derived;
  }

  if (trip.status === 'completed') {
    const completedMs = parseIsoMs(trip.completedAt) ?? parseIsoMs(trip.updatedAt);
    const derived = completedMs !== null ? completedMs + SCHEDULED_HISTORY_RETENTION_MS : null;
    if (minStoredExpiryMs !== null && derived !== null) {
      return Math.min(minStoredExpiryMs, derived);
    }
    return minStoredExpiryMs ?? derived;
  }

  // Only explicit terminal 'expired' trips clean up automatically; active or overdue trips stay
  // in 'in_progress' indefinitely until the driver or admin manually finalizes them.
  if (trip.status !== 'expired') {
    return null;
  }

  const departureExpiryMs =
    Number.isFinite(trip.departureTimestamp) && trip.departureTimestamp > 0
      ? trip.departureTimestamp + SCHEDULED_HISTORY_RETENTION_MS
      : null;

  if (minStoredExpiryMs !== null && departureExpiryMs !== null) {
    return Math.min(minStoredExpiryMs, departureExpiryMs);
  }
  return departureExpiryMs ?? minStoredExpiryMs;
}

/**
 * Determines whether a scheduled trip is safely eligible for permanent 24h cleanup.
 * - Never deletes future/available/in_progress trips.
 * - Never deletes trips expired or cancelled for less than 24h.
 * - Never deletes a cancelled trip while any booking is still marked 'confirmed'.
 */
export function isScheduledTripEligibleFor24hDeletion(
  trip: Pick<
    ScheduledTrip,
    | 'id'
    | 'status'
    | 'availableSeats'
    | 'totalSeats'
    | 'departureTimestamp'
    | 'cancelledAt'
    | 'completedAt'
    | 'updatedAt'
    | 'historyExpiresAt'
    | 'ttlDeleteAt'
  >,
  bookingsForTrip: Pick<ScheduledTripBooking, 'status'>[] = [],
  nowMs = Date.now()
): boolean {
  if (trip.status === 'in_progress') return false;

  const cleanupAtMs = resolveScheduledTripCleanupAtMs(trip, nowMs);
  if (cleanupAtMs === null || nowMs < cleanupAtMs) {
    return false;
  }

  const hasConfirmedBooking = bookingsForTrip.some((b) => b.status === 'confirmed');
  if (trip.status === 'cancelled' && hasConfirmedBooking) {
    // Protect against deleting while a booking cancellation is incomplete/pending
    return false;
  }

  return true;
}

export interface ScheduledCleanupPartitionResult {
  tripsToDelete: ScheduledTrip[];
  bookingsToDelete: ScheduledTripBooking[];
  chatsToDelete: ScheduledTripChat[];
  messagesToDelete: ScheduledTripMessage[];
  keptTrips: ScheduledTrip[];
  keptBookings: ScheduledTripBooking[];
  keptChats: ScheduledTripChat[];
  keptMessages: ScheduledTripMessage[];
  expiredTripIds: Set<string>;
}

/**
 * Partitions scheduled trips and all linked child records (bookings, chats, messages)
 * for automatic 24h post-expiration / post-cancellation cleanup without orphans.
 * Never affects on-demand `rides` or active/future scheduled trips.
 */
export function partitionScheduledDataFor24hCleanup(params: {
  trips: ScheduledTrip[];
  bookings: ScheduledTripBooking[];
  chats: ScheduledTripChat[];
  messages: ScheduledTripMessage[];
  nowMs?: number;
}): ScheduledCleanupPartitionResult {
  const nowMs = params.nowMs ?? Date.now();
  const bookingsByTrip = new Map<string, ScheduledTripBooking[]>();
  for (const b of params.bookings) {
    const list = bookingsByTrip.get(b.tripId);
    if (list) list.push(b);
    else bookingsByTrip.set(b.tripId, [b]);
  }

  const tripsToDelete: ScheduledTrip[] = [];
  const keptTrips: ScheduledTrip[] = [];
  const expiredTripIds = new Set<string>();
  const activeTripIds = new Set<string>();

  for (const trip of params.trips) {
    const tripBookings = bookingsByTrip.get(trip.id) || [];
    if (isScheduledTripEligibleFor24hDeletion(trip, tripBookings, nowMs)) {
      tripsToDelete.push(trip);
      expiredTripIds.add(trip.id);
    } else {
      keptTrips.push(trip);
      activeTripIds.add(trip.id);
    }
  }

  const bookingsToDelete: ScheduledTripBooking[] = [];
  const keptBookings: ScheduledTripBooking[] = [];
  for (const b of params.bookings) {
    if (expiredTripIds.has(b.tripId)) {
      bookingsToDelete.push(b);
    } else {
      keptBookings.push(b);
    }
  }

  const chatsToDelete: ScheduledTripChat[] = [];
  const keptChats: ScheduledTripChat[] = [];
  const deletedChatIds = new Set<string>();

  for (const c of params.chats) {
    const chatExpMs = parseIsoMs(c.expiresAt);
    const parentTripMissingAndExpiredChat =
      !activeTripIds.has(c.tripId) && chatExpMs !== null && nowMs >= chatExpMs;
    if (expiredTripIds.has(c.tripId) || parentTripMissingAndExpiredChat) {
      chatsToDelete.push(c);
      deletedChatIds.add(c.id);
    } else {
      keptChats.push(c);
    }
  }

  const messagesToDelete: ScheduledTripMessage[] = [];
  const keptMessages: ScheduledTripMessage[] = [];
  for (const m of params.messages) {
    if (expiredTripIds.has(m.tripId) || deletedChatIds.has(m.chatId)) {
      messagesToDelete.push(m);
    } else {
      keptMessages.push(m);
    }
  }

  return {
    tripsToDelete,
    bookingsToDelete,
    chatsToDelete,
    messagesToDelete,
    keptTrips,
    keptBookings,
    keptChats,
    keptMessages,
    expiredTripIds,
  };
}
