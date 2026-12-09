import type {
  BoardingModality,
  ScheduledSeatHistoryEntry,
  ScheduledTicketStatus,
  ScheduledTrip,
  ScheduledTripTicket,
  SeatStatus,
  VehicleCategory,
} from '../types';

export type SeatVisualState = SeatStatus | 'selected';

export interface SeatPositionSpec {
  number: number;
  /** X coordinate in viewBox units */
  x: number;
  /** Y coordinate in viewBox units */
  y: number;
  /** Row label for assistive/compact display */
  rowLabel: string;
}

export interface VehicleSeatMapSpec {
  vehicleType: VehicleCategory;
  title: string;
  subtitle: string;
  badgeLabel: string;
  maxPassengerSeats: number;
  viewBoxWidth: number;
  viewBoxHeight: number;
  driverSeat: { x: number; y: number };
  steeringWheel: { cx: number; cy: number };
  passengerSeats: SeatPositionSpec[];
}

export const BOARDING_MODALITY_LABELS: Record<BoardingModality, string> = {
  door_to_door: 'Busca no endereço (porta a porta)',
  meeting_point: 'Ponto de embarque combinado',
};

export const TICKET_STATUS_LABELS: Record<ScheduledTicketStatus, string> = {
  reserved: 'Reservado / Aguardando embarque',
  validated: 'Validado',
  cancelled: 'Cancelado',
  completed: 'Concluído',
};

/**
 * Exact Car (4 seats + MOTORISTA) and Van (15 seats + MOTORISTA) top-down horizontal
 * right-facing specifications matching the attached PiraMobi visual blueprint.
 */
export const CAR_SEAT_MAP_SPEC: VehicleSeatMapSpec = {
  vehicleType: 'car',
  title: 'Mapa de assentos do carro',
  subtitle: 'Vista superior · frente à direita · 4 lugares para passageiros',
  badgeLabel: '4 LUGARES PARA CLIENTES',
  maxPassengerSeats: 4,
  viewBoxWidth: 780,
  viewBoxHeight: 360,
  driverSeat: { x: 486, y: 74 },
  steeringWheel: { cx: 562, cy: 100 },
  passengerSeats: [
    // Front passenger (right column bottom)
    { number: 1, x: 486, y: 232, rowLabel: 'Dianteiro' },
    // Rear bench (left column: 2 top, 3 center, 4 bottom)
    { number: 2, x: 242, y: 66, rowLabel: 'Traseiro esq.' },
    { number: 3, x: 242, y: 154, rowLabel: 'Traseiro centro' },
    { number: 4, x: 242, y: 242, rowLabel: 'Traseiro dir.' },
  ],
};

export const VAN_SEAT_MAP_SPEC: VehicleSeatMapSpec = {
  vehicleType: 'van',
  title: 'Mapa de assentos da van',
  subtitle: 'Vista superior · frente à direita · 15 lugares para passageiros',
  badgeLabel: '15 LUGARES PARA CLIENTES',
  maxPassengerSeats: 15,
  viewBoxWidth: 960,
  viewBoxHeight: 400,
  driverSeat: { x: 642, y: 54 },
  steeringWheel: { cx: 786, cy: 100 },
  passengerSeats: [
    // Front cabin (beside driver: 1 middle, 2 bottom)
    { number: 1, x: 642, y: 168, rowLabel: 'Cabine' },
    { number: 2, x: 642, y: 280, rowLabel: 'Cabine' },
    // Column 2 behind cabin: 3 (top), 4 (middle-top), 5 (row 3 aligned with 14; row 4 empty)
    { number: 3, x: 492, y: 54, rowLabel: 'Fileira 2' },
    { number: 4, x: 492, y: 132, rowLabel: 'Fileira 2' },
    { number: 5, x: 492, y: 210, rowLabel: 'Fileira 2' },
    // Column 3: 6 (top), 7 (middle-top), aisle gap (row 3 empty), 8 (bottom)
    { number: 6, x: 356, y: 54, rowLabel: 'Fileira 3' },
    { number: 7, x: 356, y: 132, rowLabel: 'Fileira 3' },
    { number: 8, x: 356, y: 286, rowLabel: 'Fileira 3' },
    // Column 4: 9 (top), 10 (middle-top), aisle gap (row 3 empty), 11 (bottom)
    { number: 9, x: 220, y: 54, rowLabel: 'Fileira 4' },
    { number: 10, x: 220, y: 132, rowLabel: 'Fileira 4' },
    { number: 11, x: 220, y: 286, rowLabel: 'Fileira 4' },
    // Rear bench: 12, 13, 14 (aligned with 5), 15
    { number: 12, x: 84, y: 54, rowLabel: 'Última fileira' },
    { number: 13, x: 84, y: 132, rowLabel: 'Última fileira' },
    { number: 14, x: 84, y: 210, rowLabel: 'Última fileira' },
    { number: 15, x: 84, y: 286, rowLabel: 'Última fileira' },
  ],
};

export const MOTO_SEAT_MAP_SPEC: VehicleSeatMapSpec = {
  vehicleType: 'moto',
  title: 'Mapa de assento da moto',
  subtitle: 'Vista superior · frente à direita · 1 lugar para passageiro',
  badgeLabel: '1 LUGAR PARA CLIENTE',
  maxPassengerSeats: 1,
  viewBoxWidth: 520,
  viewBoxHeight: 220,
  driverSeat: { x: 270, y: 84 },
  steeringWheel: { cx: 344, cy: 110 },
  passengerSeats: [{ number: 1, x: 162, y: 84, rowLabel: 'Garupa' }],
};

export function getVehicleSeatCapacity(vehicleType?: VehicleCategory): number {
  if (vehicleType === 'moto') return 1;
  if (vehicleType === 'van') return 15;
  return 4;
}

export function normalizeScheduledVehicleType(
  vehicleType?: VehicleCategory | string | null,
  totalSeats?: number
): VehicleCategory {
  if (vehicleType === 'van') return 'van';
  if (typeof totalSeats === 'number' && totalSeats > 4) return 'van';
  if (vehicleType === 'moto') return 'moto';
  return 'car';
}

export function getVehicleSeatMapSpec(
  vehicleType?: VehicleCategory | string | null,
  totalSeats?: number
): VehicleSeatMapSpec {
  const normalized = normalizeScheduledVehicleType(vehicleType, totalSeats);
  if (normalized === 'van') return VAN_SEAT_MAP_SPEC;
  if (normalized === 'moto') return MOTO_SEAT_MAP_SPEC;
  return CAR_SEAT_MAP_SPEC;
}

export function buildDefaultSeatStatuses(
  totalSeats: number,
  alreadyBookedFallbackCount = 0
): Record<string, SeatStatus> {
  const safeTotal = Math.max(1, Math.min(15, Math.round(totalSeats)));
  const safeBooked = Math.max(0, Math.min(safeTotal, Math.round(alreadyBookedFallbackCount)));
  const result: Record<string, SeatStatus> = {};
  for (let s = 1; s <= safeTotal; s += 1) {
    result[String(s)] = s <= safeBooked ? 'reserved' : 'available';
  }
  return result;
}

export interface SeatStatusSummary {
  totalSeats: number;
  seatNumbers: number[];
  availableCount: number;
  reservedCount: number;
  validatedCount: number;
  blockedCount: number;
  availableSeatNumbers: number[];
  reservedSeatNumbers: number[];
  validatedSeatNumbers: number[];
  blockedSeatNumbers: number[];
}

export function createConfiguredSeatStatuses(
  totalSeats: number,
  blockedSeatNumbers: number[] = []
): Record<string, SeatStatus> {
  const safeTotal = Math.max(1, Math.min(15, Math.round(totalSeats)));
  const blockedSet = new Set(
    blockedSeatNumbers.filter((n) => Number.isInteger(n) && n >= 1 && n <= safeTotal)
  );
  const result: Record<string, SeatStatus> = {};
  for (let s = 1; s <= safeTotal; s += 1) {
    result[String(s)] = blockedSet.has(s) ? 'blocked' : 'available';
  }
  return result;
}

export function summarizeSeatStatuses(
  seatStatuses: Record<string, SeatStatus>,
  totalSeats: number
): SeatStatusSummary {
  const safeTotal = Math.max(1, Math.min(15, Math.round(totalSeats || 4)));
  const seatNumbers: number[] = [];
  const availableSeatNumbers: number[] = [];
  const reservedSeatNumbers: number[] = [];
  const validatedSeatNumbers: number[] = [];
  const blockedSeatNumbers: number[] = [];

  for (let s = 1; s <= safeTotal; s += 1) {
    seatNumbers.push(s);
    const st = seatStatuses[String(s)] || 'available';
    if (st === 'reserved') reservedSeatNumbers.push(s);
    else if (st === 'validated') validatedSeatNumbers.push(s);
    else if (st === 'blocked') blockedSeatNumbers.push(s);
    else availableSeatNumbers.push(s);
  }

  return {
    totalSeats: safeTotal,
    seatNumbers,
    availableCount: availableSeatNumbers.length,
    reservedCount: reservedSeatNumbers.length,
    validatedCount: validatedSeatNumbers.length,
    blockedCount: blockedSeatNumbers.length,
    availableSeatNumbers,
    reservedSeatNumbers,
    validatedSeatNumbers,
    blockedSeatNumbers,
  };
}

/**
 * Resolves the authoritative seat map for a trip, gracefully hydrating legacy trips
 * that predate `seatStatuses` while strictly preserving 'reserved', 'validated', and 'blocked'.
 */
export function resolveTripSeatStatuses(
  trip: Pick<
    ScheduledTrip,
    'totalSeats' | 'availableSeats' | 'seatStatuses' | 'blockedSeatNumbers'
  >
): Record<string, SeatStatus> {
  const safeTotal = Math.max(1, Math.min(15, Math.round(trip.totalSeats || 4)));
  const existing = trip.seatStatuses;
  if (existing && typeof existing === 'object' && Object.keys(existing).length > 0) {
    const out: Record<string, SeatStatus> = {};
    for (let s = 1; s <= safeTotal; s += 1) {
      const val = existing[String(s)];
      out[String(s)] =
        val === 'reserved' || val === 'validated' || val === 'blocked'
          ? val
          : 'available';
    }
    return out;
  }

  const base = createConfiguredSeatStatuses(safeTotal, trip.blockedSeatNumbers || []);
  const bookedCount = Math.max(0, safeTotal - Math.max(0, trip.availableSeats ?? safeTotal));
  if (bookedCount === 0) return base;

  const out: Record<string, SeatStatus> = { ...base };
  let remainingToBook = bookedCount;
  for (let s = 1; s <= safeTotal && remainingToBook > 0; s += 1) {
    if (out[String(s)] === 'available') {
      out[String(s)] = 'reserved';
      remainingToBook -= 1;
    }
  }
  return out;
}

export function toggleDriverSeatBlockStatus(params: {
  currentStatuses: Record<string, SeatStatus>;
  seatNumber: number;
  totalSeats: number;
}): {
  valid: boolean;
  error?: string;
  seatNumber: number;
  nextStatus?: 'available' | 'blocked';
  action?: 'blocked' | 'unblocked';
  nextSeatStatuses: Record<string, SeatStatus>;
  summary: SeatStatusSummary;
} {
  const safeTotal = Math.max(1, Math.min(15, Math.round(params.totalSeats || 4)));
  const { seatNumber } = params;
  const normalizedCurrent = resolveTripSeatStatuses({
    totalSeats: safeTotal,
    availableSeats: safeTotal,
    seatStatuses: params.currentStatuses,
  });

  if (!Number.isInteger(seatNumber) || seatNumber < 1 || seatNumber > safeTotal) {
    return {
      valid: false,
      error: `O assento ${seatNumber} não existe neste veículo.`,
      seatNumber,
      nextSeatStatuses: normalizedCurrent,
      summary: summarizeSeatStatuses(normalizedCurrent, safeTotal),
    };
  }

  const currentStatus = normalizedCurrent[String(seatNumber)] || 'available';
  if (currentStatus === 'reserved' || currentStatus === 'validated') {
    return {
      valid: false,
      error:
        currentStatus === 'validated'
          ? `O assento ${seatNumber} já foi validado pelo passageiro e não pode ser bloqueado ou alterado diretamente.`
          : `O assento ${seatNumber} está reservado por um passageiro e não pode ser bloqueado ou liberado diretamente.`,
      seatNumber,
      nextSeatStatuses: normalizedCurrent,
      summary: summarizeSeatStatuses(normalizedCurrent, safeTotal),
    };
  }

  const nextStatus: 'available' | 'blocked' =
    currentStatus === 'blocked' ? 'available' : 'blocked';
  const nextSeatStatuses: Record<string, SeatStatus> = {
    ...normalizedCurrent,
    [String(seatNumber)]: nextStatus,
  };

  return {
    valid: true,
    seatNumber,
    nextStatus,
    action: nextStatus === 'blocked' ? 'blocked' : 'unblocked',
    nextSeatStatuses,
    summary: summarizeSeatStatuses(nextSeatStatuses, safeTotal),
  };
}

export function appendSeatHistory(
  existing: ScheduledSeatHistoryEntry[] | undefined,
  entries: ScheduledSeatHistoryEntry[],
  maxEntries = 60
): ScheduledSeatHistoryEntry[] {
  const merged = [...(Array.isArray(existing) ? existing : []), ...entries];
  if (merged.length <= maxEntries) return merged;
  return merged.slice(merged.length - maxEntries);
}

export function toggleSelectedSeat(
  currentSelected: number[],
  seatNumber: number,
  seatStatuses: Record<string, SeatStatus>,
  totalSeats: number
): number[] {
  if (!Number.isInteger(seatNumber) || seatNumber < 1 || seatNumber > totalSeats) {
    return currentSelected;
  }
  const status = seatStatuses[String(seatNumber)] || 'available';
  if (status !== 'available') {
    return currentSelected;
  }
  const exists = currentSelected.includes(seatNumber);
  const next = exists
    ? currentSelected.filter((n) => n !== seatNumber)
    : [...currentSelected, seatNumber];
  return Array.from(new Set(next)).sort((a, b) => a - b);
}

export function applySeatsBookingToSeatStatuses(params: {
  currentStatuses: Record<string, SeatStatus>;
  seatNumbers: number[];
  totalSeats: number;
}): {
  valid: boolean;
  error?: string;
  normalizedSeats: number[];
  nextSeatStatuses: Record<string, SeatStatus>;
} {
  const unique = Array.from(new Set(params.seatNumbers)).sort((a, b) => a - b);
  if (unique.length === 0) {
    return {
      valid: false,
      error: 'Selecione pelo menos 1 assento disponível no mapa do veículo.',
      normalizedSeats: [],
      nextSeatStatuses: { ...params.currentStatuses },
    };
  }

  for (const seat of unique) {
    if (!Number.isInteger(seat) || seat < 1 || seat > params.totalSeats) {
      return {
        valid: false,
        error: `O assento ${seat} não existe neste veículo.`,
        normalizedSeats: [],
        nextSeatStatuses: { ...params.currentStatuses },
      };
    }
    const status = params.currentStatuses[String(seat)] || 'available';
    if (status !== 'available') {
      return {
        valid: false,
        error: `O assento ${seat} acabou de ser ocupado. Escolha outro assento disponível.`,
        normalizedSeats: [],
        nextSeatStatuses: { ...params.currentStatuses },
      };
    }
  }

  const nextSeatStatuses: Record<string, SeatStatus> = { ...params.currentStatuses };
  for (const seat of unique) {
    nextSeatStatuses[String(seat)] = 'reserved';
  }

  return {
    valid: true,
    normalizedSeats: unique,
    nextSeatStatuses,
  };
}

export function releaseSeatsFromSeatStatuses(params: {
  currentStatuses: Record<string, SeatStatus>;
  seatNumbers: number[];
  totalSeats: number;
}): Record<string, SeatStatus> {
  const next: Record<string, SeatStatus> = { ...params.currentStatuses };
  for (const seat of params.seatNumbers) {
    if (Number.isInteger(seat) && seat >= 1 && seat <= params.totalSeats) {
      const current = next[String(seat)];
      if (current !== 'blocked' && current !== 'validated') {
        next[String(seat)] = 'available';
      }
    }
  }
  return next;
}

export function markSeatValidatedInStatuses(params: {
  currentStatuses: Record<string, SeatStatus>;
  seatNumber: number;
  totalSeats: number;
}): Record<string, SeatStatus> {
  const next: Record<string, SeatStatus> = { ...params.currentStatuses };
  if (Number.isInteger(params.seatNumber) && params.seatNumber >= 1 && params.seatNumber <= params.totalSeats) {
    next[String(params.seatNumber)] = 'validated';
  }
  return next;
}

export function getScheduledTicketId(bookingId: string, seatNumber: number): string {
  const suffix = Math.random().toString(36).slice(2, 6);
  return `tkt_${bookingId}_s${seatNumber}_${suffix}`;
}

export function generateScheduledTicketNumber(now = new Date()): string {
  const year = now.getFullYear();
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `PMB-${year}-${code}`;
}

export function generateScheduledQrToken(): string {
  const partA = Math.random().toString(36).slice(2, 10);
  const partB = Date.now().toString(36);
  const partC = Math.random().toString(36).slice(2, 8);
  return `qr_${partB}_${partA}${partC}`;
}

export function formatBookingRefCode(bookingId: string): string {
  const clean = (bookingId || '').trim();
  if (!clean) return 'RES-000000';
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i += 1) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const code = (hash >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(0, 6);
  return `RES-${code}`;
}

export interface ScheduledTicketQrPayload {
  v: 1;
  app: 'piramobi';
  tid: string;
  tn: string;
  tr: string;
  bk: string;
  px: string;
  s: number;
  tok: string;
}

export function buildScheduledTicketQrPayload(
  ticket: Pick<
    ScheduledTripTicket,
    'id' | 'ticketNumber' | 'tripId' | 'bookingId' | 'passengerId' | 'seatNumber' | 'qrToken'
  >
): string {
  const payload: ScheduledTicketQrPayload = {
    v: 1,
    app: 'piramobi',
    tid: ticket.id,
    tn: ticket.ticketNumber,
    tr: ticket.tripId,
    bk: ticket.bookingId,
    px: ticket.passengerId,
    s: ticket.seatNumber,
    tok: ticket.qrToken,
  };
  return JSON.stringify(payload);
}

export type ParsedQrScanResult =
  | { kind: 'qr_payload'; payload: ScheduledTicketQrPayload }
  | { kind: 'ticket_number'; ticketNumber: string }
  | { kind: 'ticket_id'; ticketId: string }
  | { kind: 'invalid'; error: string };

export function parseScheduledTicketQrInput(rawInput: string): ParsedQrScanResult {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return { kind: 'invalid', error: 'Nenhum código de passagem foi informado.' };
  }

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Partial<ScheduledTicketQrPayload>;
      if (
        parsed.app === 'piramobi' &&
        typeof parsed.tid === 'string' &&
        typeof parsed.tn === 'string' &&
        typeof parsed.tr === 'string' &&
        typeof parsed.px === 'string' &&
        typeof parsed.tok === 'string' &&
        typeof parsed.s === 'number'
      ) {
        return {
          kind: 'qr_payload',
          payload: {
            v: 1,
            app: 'piramobi',
            tid: parsed.tid.trim(),
            tn: parsed.tn.trim().toUpperCase(),
            tr: parsed.tr.trim(),
            bk: typeof parsed.bk === 'string' ? parsed.bk.trim() : '',
            px: parsed.px.trim(),
            s: Math.round(parsed.s),
            tok: parsed.tok.trim(),
          },
        };
      }
      return { kind: 'invalid', error: 'QR Code não pertence ao sistema de passagens do PiraMobi.' };
    } catch {
      return { kind: 'invalid', error: 'QR Code inválido ou ilegível.' };
    }
  }

  const upper = trimmed.toUpperCase();
  if (/^PMB-\d{4}-[A-Z0-9]{4,10}$/.test(upper)) {
    return { kind: 'ticket_number', ticketNumber: upper };
  }

  if (/^tkt_[a-zA-Z0-9_-]{6,140}$/.test(trimmed)) {
    return { kind: 'ticket_id', ticketId: trimmed };
  }

  return {
    kind: 'invalid',
    error: 'Código inválido. Aponte a câmera para o QR Code ou digite o número PMB-AAAA-XXXXXX.',
  };
}

export function validateScannedTicketForTrip(params: {
  rawInput: string;
  tripId: string;
  driverId: string;
  tickets: ScheduledTripTicket[];
}): { valid: boolean; ticket?: ScheduledTripTicket; error?: string } {
  const parsed = parseScheduledTicketQrInput(params.rawInput);
  if (parsed.kind === 'invalid') {
    return { valid: false, error: parsed.error };
  }

  let matched: ScheduledTripTicket | undefined;

  if (parsed.kind === 'qr_payload') {
    if (parsed.payload.tr !== params.tripId) {
      return {
        valid: false,
        error: 'Esta passagem pertence a outra viagem agendada e não é válida para esta saída.',
      };
    }
    matched = params.tickets.find((t) => t.id === parsed.payload.tid);
    if (!matched) {
      matched = params.tickets.find(
        (t) => t.ticketNumber.toUpperCase() === parsed.payload.tn && t.tripId === params.tripId
      );
    }
    if (!matched) {
      return { valid: false, error: 'Passagem não encontrada nesta viagem.' };
    }
    if (matched.qrToken !== parsed.payload.tok) {
      return { valid: false, error: 'Token de segurança do QR Code inválido para esta passagem.' };
    }
    if (
      matched.passengerId !== parsed.payload.px ||
      matched.seatNumber !== parsed.payload.s
    ) {
      return { valid: false, error: 'Os dados do passageiro ou assento no QR Code não conferem.' };
    }
  } else if (parsed.kind === 'ticket_number') {
    matched = params.tickets.find(
      (t) => t.tripId === params.tripId && t.ticketNumber.toUpperCase() === parsed.ticketNumber
    );
    if (!matched) {
      return {
        valid: false,
        error: `Nenhuma passagem ${parsed.ticketNumber} encontrada nesta viagem.`,
      };
    }
  } else {
    matched = params.tickets.find(
      (t) => t.tripId === params.tripId && t.id === parsed.ticketId
    );
    if (!matched) {
      return { valid: false, error: 'Passagem não encontrada nesta viagem.' };
    }
  }

  if (matched.driverId !== params.driverId) {
    return { valid: false, error: 'Apenas o motorista responsável por esta viagem pode validar passagens.' };
  }

  if (matched.status === 'validated') {
    return {
      valid: false,
      ticket: matched,
      error: `A passagem ${matched.ticketNumber} (Assento ${matched.seatNumber}) já foi validada e não pode ser reutilizada.`,
    };
  }

  if (matched.status === 'cancelled') {
    return {
      valid: false,
      ticket: matched,
      error: `A passagem ${matched.ticketNumber} foi cancelada e não permite embarque.`,
    };
  }

  if (matched.status === 'completed') {
    return {
      valid: false,
      ticket: matched,
      error: `A passagem ${matched.ticketNumber} pertence a uma viagem já concluída.`,
    };
  }

  return { valid: true, ticket: matched };
}
