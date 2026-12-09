import type {
  ScheduledBookingStatus,
  ScheduledTrip,
  ScheduledTripBooking,
  ScheduledTripTicket,
} from '../types';
import {
  formatFortalezaDateTimeBR,
  formatScheduledDateBR,
  getScheduledTripDisplayBadge,
  normalizeCitySearchText,
  SCHEDULED_BOOKING_STATUS_LABELS,
} from './scheduledTrips';

export type BoardingPresenceState = 'boarded' | 'partial' | 'awaiting';

export interface ScheduledBoardingPassengerEntry {
  sequenceNumber: number;
  bookingId: string;
  passengerId: string;
  passengerName: string;
  passengerPhone: string;
  seatNumbers: number[];
  seatNumbersLabel: string;
  ticketCount: number;
  ticketNumbers: string[];
  pickupAddress: string;
  neighborhood: string | null;
  pickupReference: string | null;
  pickupNotes: string | null;
  dropoffLocation: string | null;
  bookingStatus: ScheduledBookingStatus;
  bookingStatusLabel: string;
  boardingState: BoardingPresenceState;
  boardingStatusLabel: string;
  validatedSeatCount: number;
  createdAt: string;
}

export interface ScheduledBoardingStopGroup {
  stopIndex: number;
  stopCode: string;
  stopTitle: string;
  pickupAddress: string;
  neighborhood: string | null;
  passengerCount: number;
  seatCount: number;
  passengers: ScheduledBoardingPassengerEntry[];
  googleMapsUrl: string;
  wazeUrl: string;
}

export interface ScheduledBoardingReportSummary {
  totalConfirmedPassengers: number;
  totalReservedSeats: number;
  boardedPassengersCount: number;
  partiallyBoardedPassengersCount: number;
  awaitingBoardingPassengersCount: number;
  boardedSeatsCount: number;
  awaitingBoardingSeatsCount: number;
  distinctPickupStopsCount: number;
  cancelledBookingsCount: number;
  blockedSeatsCount: number;
  availableRemainingSeats: number;
}

export interface ScheduledBoardingReport {
  reportTitle: 'LISTA DE PASSAGEIROS E EMBARQUES';
  tripId: string;
  originCity: string;
  destinationCity: string;
  departureDate: string;
  departureDateBR: string;
  departureTime: string;
  departureLocation: string;
  driverId: string;
  driverName: string;
  vehicleType: ScheduledTrip['vehicleType'];
  vehicleTypeLabel: string;
  vehicleModel: string;
  vehiclePlate: string;
  tripStatusLabel: string;
  generatedAtIso: string;
  generatedAtBR: string;
  timezoneLabel: string;
  stops: ScheduledBoardingStopGroup[];
  passengers: ScheduledBoardingPassengerEntry[];
  summary: ScheduledBoardingReportSummary;
}

function cleanText(value?: string | null): string {
  return (value || '').trim();
}

function isLikelyStateOrCityToken(token: string): boolean {
  const trimmed = token.trim();
  if (!trimmed) return true;
  if (/^[A-Z]{2}$/.test(trimmed)) return true; // UF like MA, PI
  if (/^(cep\s*)?\d{5}-?\d{3}$/i.test(trimmed)) return true; // CEP
  if (/^[\d\w]{1,5}$/i.test(trimmed) && /\d/.test(trimmed)) return true; // Street number like 18A, 120
  if (/^(s\/n|sn|casa|apto|ap|bloco|lote|quadra|qd|lt)\b/i.test(trimmed)) return true;
  return false;
}

/**
 * Extracts neighborhood ONLY when explicitly present in the passenger's real pickup address.
 * Never invents or overwrites address data.
 */
export function extractPickupNeighborhood(
  pickupAddress?: string | null,
  originCity?: string | null
): string | null {
  const raw = cleanText(pickupAddress);
  if (!raw) return null;

  const normCity = normalizeCitySearchText(originCity || '').replace(/\bma\b/g, '').trim();

  // Explicit prefix like "Bairro Centro" or "Br. Cohab"
  const explicitPrefixMatch = /(?:^|[\s,\-])(?:bairro\b|br\.)\s*[:\-]?\s*([^,\n\-]+(?:\s+[^,\n\-]+){0,3})/i.exec(
    raw
  );
  if (explicitPrefixMatch?.[1]) {
    const candidate = explicitPrefixMatch[1].trim().replace(/[.]+$/, '');
    if (
      candidate.length >= 3 &&
      !isLikelyStateOrCityToken(candidate) &&
      normalizeCitySearchText(candidate) !== normCity
    ) {
      return candidate;
    }
  }

  // Pattern with dash separator after street/number: "Rua X, 120 - Centro" or "Av Y - São Francisco, Pirapemas - MA"
  const dashSegments = raw
    .split(/\s+-\s+|\s+–\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (dashSegments.length >= 2) {
    for (let i = 1; i < dashSegments.length; i += 1) {
      const firstSub = dashSegments[i].split(',')[0]?.trim() || '';
      const normSub = normalizeCitySearchText(firstSub);
      if (
        firstSub.length >= 3 &&
        !isLikelyStateOrCityToken(firstSub) &&
        normSub !== normCity &&
        !/\b(brasil|maranhao)\b/i.test(normSub)
      ) {
        return firstSub;
      }
    }
  }

  // Comma-separated pattern: "Rua Principal, 120, Centro, Pirapemas"
  const commaSegments = raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (commaSegments.length >= 3) {
    for (let i = 1; i < commaSegments.length; i += 1) {
      const seg = commaSegments[i].split(/\s+-\s+/)[0]?.trim() || '';
      const normSeg = normalizeCitySearchText(seg);
      if (
        seg.length >= 3 &&
        !isLikelyStateOrCityToken(seg) &&
        normSeg !== normCity &&
        !/\b(brasil|maranhao)\b/i.test(normSeg)
      ) {
        return seg;
      }
    }
  }

  return null;
}

export function normalizePickupGroupingKey(pickupAddress?: string | null): string {
  const cleaned = cleanText(pickupAddress);
  if (!cleaned) return 'endereco_nao_informado';
  return normalizeCitySearchText(cleaned) || 'endereco_nao_informado';
}

export function buildPickupMapUrls(
  pickupAddress: string,
  originCity?: string | null
): { googleMapsUrl: string; wazeUrl: string } {
  const cleanAddr = cleanText(pickupAddress);
  const cleanOrigin = cleanText(originCity);
  const normAddr = normalizeCitySearchText(cleanAddr);
  const normOriginBase = normalizeCitySearchText(cleanOrigin).replace(/\bma\b/g, '').trim();
  const query =
    cleanOrigin && normOriginBase && !normAddr.includes(normOriginBase)
      ? `${cleanAddr}, ${cleanOrigin}`
      : cleanAddr || cleanOrigin;
  const encoded = encodeURIComponent(query);
  return {
    googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${encoded}`,
    wazeUrl: `https://waze.com/ul?q=${encoded}&navigate=yes`,
  };
}

function resolveSeatNumbersForBooking(booking: ScheduledTripBooking): number[] {
  if (Array.isArray(booking.seatNumbers) && booking.seatNumbers.length > 0) {
    return [...booking.seatNumbers]
      .filter((s) => Number.isInteger(s) && s >= 1)
      .sort((a, b) => a - b);
  }
  return [];
}

function countBlockedSeats(trip: ScheduledTrip): number {
  const blockedSet = new Set<number>();
  if (Array.isArray(trip.blockedSeatNumbers)) {
    for (const s of trip.blockedSeatNumbers) {
      if (Number.isInteger(s) && s >= 1) blockedSet.add(s);
    }
  }
  if (trip.seatStatuses) {
    for (const [key, status] of Object.entries(trip.seatStatuses)) {
      const seat = Number(key);
      if (status === 'blocked' && Number.isInteger(seat) && seat >= 1) {
        blockedSet.add(seat);
      }
    }
  }
  return blockedSet.size;
}

export function buildScheduledBoardingReport(params: {
  trip: ScheduledTrip;
  bookings: ScheduledTripBooking[];
  tickets?: ScheduledTripTicket[];
  nowMs?: number;
}): ScheduledBoardingReport {
  const { trip } = params;
  const nowMs = params.nowMs ?? Date.now();
  const tickets = params.tickets ?? [];

  const tripBookings = params.bookings.filter((b) => b.tripId === trip.id);
  const cancelledBookingsCount = tripBookings.filter((b) => b.status === 'cancelled').length;
  const confirmedBookings = tripBookings.filter(
    (b) => b.status === 'confirmed' || b.status === 'completed'
  );

  // Index non-cancelled tickets per bookingId
  const ticketsByBooking = new Map<string, ScheduledTripTicket[]>();
  for (const ticket of tickets) {
    if (ticket.tripId !== trip.id || ticket.status === 'cancelled') continue;
    const list = ticketsByBooking.get(ticket.bookingId);
    if (list) list.push(ticket);
    else ticketsByBooking.set(ticket.bookingId, [ticket]);
  }

  // Deterministic ordering by lowest seat number, then booking timestamp, then passenger name
  const sortedBookings = [...confirmedBookings].sort((a, b) => {
    const seatsA = resolveSeatNumbersForBooking(a);
    const seatsB = resolveSeatNumbersForBooking(b);
    const minA = seatsA[0] ?? 999;
    const minB = seatsB[0] ?? 999;
    if (minA !== minB) return minA - minB;
    const createdDiff =
      new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
    if (createdDiff !== 0) return createdDiff;
    return a.passengerName.localeCompare(b.passengerName, 'pt-BR');
  });

  // Build grouped pickup stops while grouping same-neighborhood adjacent stops clearly
  interface DraftPassengerWithGroup {
    booking: ScheduledTripBooking;
    seatNumbers: number[];
    bookingTickets: ScheduledTripTicket[];
    pickupAddress: string;
    neighborhood: string | null;
    addressKey: string;
    neighborhoodKey: string | null;
    validatedCount: number;
    expectedSeatCount: number;
    boardingState: BoardingPresenceState;
  }

  const drafts: DraftPassengerWithGroup[] = sortedBookings.map((booking) => {
    const seatNumbers = resolveSeatNumbersForBooking(booking);
    const bookingTickets = (ticketsByBooking.get(booking.id) || []).sort(
      (a, b) => a.seatNumber - b.seatNumber
    );
    const expectedSeatCount = Math.max(
      1,
      booking.seatsReserved || seatNumbers.length || bookingTickets.length || 1
    );

    let validatedCount = 0;
    if (bookingTickets.length > 0) {
      validatedCount = bookingTickets.filter((t) => t.status === 'validated').length;
    } else if (seatNumbers.length > 0 && trip.seatStatuses) {
      validatedCount = seatNumbers.filter(
        (s) => trip.seatStatuses?.[String(s)] === 'validated'
      ).length;
    }

    const boardingState: BoardingPresenceState =
      validatedCount >= expectedSeatCount
        ? 'boarded'
        : validatedCount > 0
          ? 'partial'
          : 'awaiting';

    const pickupAddress = cleanText(booking.pickupAddress) || 'Endereço não informado';
    const neighborhood = extractPickupNeighborhood(pickupAddress, trip.originCity);

    return {
      booking,
      seatNumbers,
      bookingTickets,
      pickupAddress,
      neighborhood,
      addressKey: normalizePickupGroupingKey(pickupAddress),
      neighborhoodKey: neighborhood ? normalizeCitySearchText(neighborhood) : null,
      validatedCount,
      expectedSeatCount,
      boardingState,
    };
  });

  // Group identical normalized addresses while keeping stops in the same neighborhood clustered together
  const stopGroupMap = new Map<
    string,
    {
      addressKey: string;
      pickupAddress: string;
      neighborhood: string | null;
      neighborhoodKey: string | null;
      drafts: DraftPassengerWithGroup[];
    }
  >();

  for (const draft of drafts) {
    const existing = stopGroupMap.get(draft.addressKey);
    if (existing) {
      existing.drafts.push(draft);
      if (!existing.neighborhood && draft.neighborhood) {
        existing.neighborhood = draft.neighborhood;
        existing.neighborhoodKey = draft.neighborhoodKey;
      }
    } else {
      stopGroupMap.set(draft.addressKey, {
        addressKey: draft.addressKey,
        pickupAddress: draft.pickupAddress,
        neighborhood: draft.neighborhood,
        neighborhoodKey: draft.neighborhoodKey,
        drafts: [draft],
      });
    }
  }

  // Order stops by neighborhood cluster (preserving first-seen order per neighborhood), then seat order
  const neighborhoodOrder = new Map<string, number>();
  let nextNeighborhoodIdx = 0;
  const rawGroups = Array.from(stopGroupMap.values());
  for (const grp of rawGroups) {
    const key = grp.neighborhoodKey || `__addr_${grp.addressKey}`;
    if (!neighborhoodOrder.has(key)) {
      neighborhoodOrder.set(key, nextNeighborhoodIdx++);
    }
  }

  rawGroups.sort((a, b) => {
    const nKeyA = a.neighborhoodKey || `__addr_${a.addressKey}`;
    const nKeyB = b.neighborhoodKey || `__addr_${b.addressKey}`;
    const orderDiff = (neighborhoodOrder.get(nKeyA) ?? 0) - (neighborhoodOrder.get(nKeyB) ?? 0);
    if (orderDiff !== 0) return orderDiff;
    const minSeatA = a.drafts[0]?.seatNumbers[0] ?? 999;
    const minSeatB = b.drafts[0]?.seatNumbers[0] ?? 999;
    return minSeatA - minSeatB;
  });

  let sequenceCounter = 1;
  const passengers: ScheduledBoardingPassengerEntry[] = [];
  const stops: ScheduledBoardingStopGroup[] = rawGroups.map((group, idx) => {
    const stopIndex = idx + 1;
    const stopCode = `PONTO DE EMBARQUE ${String(stopIndex).padStart(2, '0')}`;
    const groupPassengers: ScheduledBoardingPassengerEntry[] = group.drafts.map((draft) => {
      const seatNumbers =
        draft.seatNumbers.length > 0
          ? draft.seatNumbers
          : draft.bookingTickets.map((t) => t.seatNumber);
      const seatNumbersLabel =
        seatNumbers.length > 0
          ? seatNumbers.map((s) => `#${s}`).join(', ')
          : `${draft.expectedSeatCount} vaga(s)`;

      const boardingStatusLabel =
        draft.boardingState === 'boarded'
          ? 'Embarcado (QR validado)'
          : draft.boardingState === 'partial'
            ? `Parcialmente embarcado (${draft.validatedCount}/${draft.expectedSeatCount})`
            : 'Aguardando embarque';

      const entry: ScheduledBoardingPassengerEntry = {
        sequenceNumber: sequenceCounter++,
        bookingId: draft.booking.id,
        passengerId: draft.booking.passengerId,
        passengerName: cleanText(draft.booking.passengerName) || 'Passageiro',
        passengerPhone: cleanText(draft.booking.passengerPhone) || 'Não informado',
        seatNumbers,
        seatNumbersLabel,
        ticketCount: draft.expectedSeatCount,
        ticketNumbers: draft.bookingTickets.map((t) => t.ticketNumber),
        pickupAddress: draft.pickupAddress,
        neighborhood: draft.neighborhood,
        pickupReference: cleanText(draft.booking.pickupReference) || null,
        pickupNotes: cleanText(draft.booking.pickupNotes) || null,
        dropoffLocation: cleanText(draft.booking.dropoffLocation) || null,
        bookingStatus: draft.booking.status,
        bookingStatusLabel: SCHEDULED_BOOKING_STATUS_LABELS[draft.booking.status],
        boardingState: draft.boardingState,
        boardingStatusLabel,
        validatedSeatCount: draft.validatedCount,
        createdAt: draft.booking.createdAt,
      };
      passengers.push(entry);
      return entry;
    });

    const totalStopSeats = groupPassengers.reduce((sum, p) => sum + p.ticketCount, 0);
    const urls = buildPickupMapUrls(group.pickupAddress, trip.originCity);

    return {
      stopIndex,
      stopCode,
      stopTitle: `${stopCode} — ${group.pickupAddress}`,
      pickupAddress: group.pickupAddress,
      neighborhood: group.neighborhood,
      passengerCount: groupPassengers.length,
      seatCount: totalStopSeats,
      passengers: groupPassengers,
      googleMapsUrl: urls.googleMapsUrl,
      wazeUrl: urls.wazeUrl,
    };
  });

  const badge = getScheduledTripDisplayBadge(trip, nowMs);
  const vehicleTypeLabel =
    trip.vehicleType === 'van'
      ? 'Van'
      : trip.vehicleType === 'moto'
        ? 'Moto'
        : 'Carro de passeio';
  const vehicleParts = [
    trip.vehicleInfo?.brand,
    trip.vehicleInfo?.model,
    trip.vehicleInfo?.color,
  ]
    .map((v) => cleanText(v))
    .filter(Boolean);

  const totalReservedSeats = passengers.reduce((sum, p) => sum + p.ticketCount, 0);
  const boardedSeatsCount = passengers.reduce((sum, p) => sum + p.validatedSeatCount, 0);

  return {
    reportTitle: 'LISTA DE PASSAGEIROS E EMBARQUES',
    tripId: trip.id,
    originCity: trip.originCity,
    destinationCity: trip.destinationCity,
    departureDate: trip.departureDate,
    departureDateBR: formatScheduledDateBR(trip.departureDate),
    departureTime: trip.departureTime,
    departureLocation: trip.departureLocation,
    driverId: trip.driverId,
    driverName: trip.driverName,
    vehicleType: trip.vehicleType,
    vehicleTypeLabel,
    vehicleModel: vehicleParts.join(' ') || vehicleTypeLabel,
    vehiclePlate: cleanText(trip.vehicleInfo?.plate).toUpperCase() || 'Não informada',
    tripStatusLabel: badge.primaryLabel,
    generatedAtIso: new Date(nowMs).toISOString(),
    generatedAtBR: formatFortalezaDateTimeBR(nowMs),
    timezoneLabel: 'America/Fortaleza (UTC-3)',
    stops,
    passengers,
    summary: {
      totalConfirmedPassengers: passengers.length,
      totalReservedSeats,
      boardedPassengersCount: passengers.filter((p) => p.boardingState === 'boarded').length,
      partiallyBoardedPassengersCount: passengers.filter((p) => p.boardingState === 'partial')
        .length,
      awaitingBoardingPassengersCount: passengers.filter((p) => p.boardingState === 'awaiting')
        .length,
      boardedSeatsCount,
      awaitingBoardingSeatsCount: Math.max(0, totalReservedSeats - boardedSeatsCount),
      distinctPickupStopsCount: stops.length,
      cancelledBookingsCount,
      blockedSeatsCount: countBlockedSeats(trip),
      availableRemainingSeats: Math.max(0, trip.availableSeats),
    },
  };
}

export function formatScheduledBoardingReportWhatsAppText(
  report: ScheduledBoardingReport
): string {
  const lines: string[] = [
    `*${report.reportTitle}* — PiraMobi`,
    `Viagem: ${report.tripId}`,
    `Rota: ${report.originCity} -> ${report.destinationCity}`,
    `Saída: ${report.departureDateBR} às ${report.departureTime} (${report.timezoneLabel})`,
    `Motorista: ${report.driverName}`,
    `Veículo: ${report.vehicleTypeLabel} (${report.vehicleModel}) · Placa ${report.vehiclePlate}`,
    `Status: ${report.tripStatusLabel}`,
    `Gerado em: ${report.generatedAtBR}`,
    '',
  ];

  if (report.stops.length === 0) {
    lines.push('Nenhum passageiro confirmado nesta viagem até o momento.');
  } else {
    for (const stop of report.stops) {
      lines.push(`📍 *${stop.stopTitle}*`);
      if (stop.neighborhood) {
        lines.push(`   Bairro: ${stop.neighborhood}`);
      }
      lines.push(`   Mapa: ${stop.googleMapsUrl}`);
      for (const pax of stop.passengers) {
        lines.push(
          `   ${pax.sequenceNumber}. *${pax.passengerName}* | Assento(s): ${pax.seatNumbersLabel} (${pax.ticketCount} pass.)`
        );
        lines.push(`      Tel: ${pax.passengerPhone} | Embarque: ${pax.boardingStatusLabel}`);
        if (pax.pickupReference) {
          lines.push(`      Ref.: ${pax.pickupReference}`);
        }
        if (pax.dropoffLocation) {
          lines.push(`      Desembarque: ${pax.dropoffLocation}`);
        }
      }
      lines.push('');
    }
  }

  lines.push('*RESUMO DO EMBARQUE*');
  lines.push(`• Passageiros confirmados: ${report.summary.totalConfirmedPassengers}`);
  lines.push(`• Assentos reservados: ${report.summary.totalReservedSeats}`);
  lines.push(
    `• Embarcados (QR validado): ${report.summary.boardedPassengersCount} (${report.summary.boardedSeatsCount} assento(s))`
  );
  lines.push(`• Aguardando embarque: ${report.summary.awaitingBoardingPassengersCount}`);
  lines.push(`• Pontos de embarque: ${report.summary.distinctPickupStopsCount}`);
  lines.push(`• Reservas canceladas (excluídas): ${report.summary.cancelledBookingsCount}`);
  lines.push(`• Assentos bloqueados pelo motorista: ${report.summary.blockedSeatsCount}`);

  return lines.join('\n');
}
