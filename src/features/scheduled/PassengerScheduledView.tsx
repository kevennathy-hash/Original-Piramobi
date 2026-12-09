import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  FileText,
  ImageDown,
  MapPin,
  MessageCircle,
  QrCode,
  Search,
  Share2,
  ShieldCheck,
  Star,
  Ticket,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { MARANHAO_DESTINATIONS, VEHICLE_CATEGORY_LABELS } from '../../constants';
import { VehicleSeatMap } from '../../components/VehicleSeatMap';
import type {
  BoardingModality,
  ScheduledTrip,
  ScheduledTripBooking,
  ScheduledTripChat,
  ScheduledTripMessage,
  ScheduledTripTicket,
  UserProfile,
} from '../../types';
import {
  downloadDigitalTicketPng,
  downloadDigitalTicketsPdf,
  shareDigitalTicket,
} from '../../utils/digitalTicketRenderer';
import { formatBRL } from '../../utils/rideEngine';
import {
  BOARDING_MODALITY_LABELS,
  resolveTripSeatStatuses,
  TICKET_STATUS_LABELS,
  toggleSelectedSeat,
} from '../../utils/scheduledSeats';
import {
  canPassengerCancelBooking,
  filterPublicScheduledTrips,
  filterVisibleBookingsForPassenger,
  formatScheduledActionErrorBR,
  formatScheduledDateBR,
  getScheduledTripDisplayBadge,
  getScheduledTripRelativeDayLabel,
  isScheduledTripReservationsClosed,
  MANDATORY_BOOKING_CUTOFF_NOTICE,
  MAX_SCHEDULE_HORIZON_MS,
  type PublicScheduledTripSummary,
  resolveEffectiveScheduledTripStatus,
  SCHEDULED_BOOKING_CANCEL_REASONS,
  SCHEDULED_BOOKING_STATUS_LABELS,
  SCHEDULED_TRIP_STATUS_LABELS,
  toLocalDateInputValue,
} from '../../utils/scheduledTrips';
import { sanitizeSafeImageUrl } from '../../utils/securityPrivacy';
import { DigitalTicketModal } from './DigitalTicketModal';
import { ScheduledTripChatPanel } from './ScheduledTripChatPanel';

interface PassengerScheduledViewProps {
  user: UserProfile;
  trips: ScheduledTrip[];
  bookings: ScheduledTripBooking[];
  tickets?: ScheduledTripTicket[];
  chats: ScheduledTripChat[];
  messages: ScheduledTripMessage[];
  onReserveSeat: (params: {
    trip: ScheduledTrip;
    pickupAddress: string;
    pickupReference?: string;
    pickupNotes?: string;
    passengerPhone?: string;
    boardingModality: BoardingModality;
    dropoffLocation?: string;
    seatNumbers: number[];
  }) => Promise<{ bookingId: string; chatId: string; tickets: ScheduledTripTicket[] }>;
  onCancelBooking: (params: {
    booking: ScheduledTripBooking;
    reason: string;
  }) => Promise<void>;
  onSendChatMessage: (chat: ScheduledTripChat, text: string) => Promise<void>;
  onMarkChatRead?: (chatId: string) => Promise<void>;
  onChatTargetChange?: (chatId: string | null) => void;
  focusSignal?: {
    tripId?: string;
    bookingId?: string;
    chatId?: string;
    seq: number;
  } | null;
  onConsumeFocusSignal?: () => void;
}

const CITY_SUGGESTIONS = Array.from(
  new Set([
    'Pirapemas - MA',
    ...MARANHAO_DESTINATIONS.map((d) => d.address),
  ])
);

export function PassengerScheduledView({
  user,
  trips,
  bookings,
  tickets = [],
  chats,
  messages,
  onReserveSeat,
  onCancelBooking,
  onSendChatMessage,
  onMarkChatRead,
  onChatTargetChange,
  focusSignal,
  onConsumeFocusSignal,
}: PassengerScheduledViewProps) {
  const [subTab, setSubTab] = useState<'search' | 'bookings'>('search');
  const [originFilter, setOriginFilter] = useState('');
  const [destFilter, setDestFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  // Trip Details + Booking Wizard State
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [bookingStep, setBookingStep] = useState<'details' | 'form' | 'confirm'>('details');
  const [selectedSeats, setSelectedSeats] = useState<number[]>([]);
  const [boardingModality, setBoardingModality] = useState<BoardingModality>('door_to_door');
  const [pickupAddress, setPickupAddress] = useState('');
  const [dropoffLocation, setDropoffLocation] = useState('');
  const [pickupReference, setPickupReference] = useState('');
  const [pickupNotes, setPickupNotes] = useState('');
  const [bookingPhone, setBookingPhone] = useState(user.phone || '');
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingSuccessBanner, setBookingSuccessBanner] = useState<string | null>(null);

  // Digital Ticket Modal State
  const [ticketModalTickets, setTicketModalTickets] = useState<ScheduledTripTicket[] | null>(null);
  const [ticketModalInitialId, setTicketModalInitialId] = useState<string | null>(null);
  const [ticketExportBusyId, setTicketExportBusyId] = useState<string | null>(null);

  // Booking Detail / Cancel / Chat state
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [cancellingBooking, setCancellingBooking] = useState<ScheduledTripBooking | null>(null);
  const [cancelReason, setCancelReason] = useState(SCHEDULED_BOOKING_CANCEL_REASONS[0]);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setBookingPhone(user.phone || '');
  }, [user.phone]);

  useEffect(() => {
    onChatTargetChange?.(activeChatId);
  }, [activeChatId, onChatTargetChange]);

  const myBookings = useMemo(
    () => filterVisibleBookingsForPassenger(bookings, user.uid),
    [bookings, user.uid]
  );

  const confirmedBookingsCount = useMemo(
    () => myBookings.filter((b) => b.status === 'confirmed').length,
    [myBookings]
  );

  const unreadChatsTotal = useMemo(
    () =>
      chats
        .filter((c) => c.passengerId === user.uid)
        .reduce((acc, c) => acc + (c.unreadByPassenger || 0), 0),
    [chats, user.uid]
  );

  // Deep-link from notification / push click
  useEffect(() => {
    if (!focusSignal) return;
    setDeepLinkNotice(null);
    if (focusSignal.chatId) {
      const targetChat = chats.find(
        (c) => c.id === focusSignal.chatId && c.passengerId === user.uid
      );
      setSubTab('bookings');
      if (targetChat) {
        setSelectedBookingId(targetChat.bookingId);
        setActiveChatId(targetChat.id);
      } else {
        setActiveChatId(null);
        setDeepLinkNotice(
          'Esta conversa ou viagem agendada já foi encerrada ou removida após 24 horas.'
        );
      }
      onConsumeFocusSignal?.();
      return;
    }
    if (focusSignal.bookingId) {
      const targetBkg = myBookings.find((b) => b.id === focusSignal.bookingId);
      setSubTab('bookings');
      if (targetBkg) {
        setSelectedBookingId(targetBkg.id);
      } else {
        setSelectedBookingId(null);
        setDeepLinkNotice(
          'Esta reserva ou viagem agendada já foi encerrada ou removida após 24 horas.'
        );
      }
      onConsumeFocusSignal?.();
      return;
    }
    if (focusSignal.tripId) {
      const myBkg = myBookings.find((b) => b.tripId === focusSignal.tripId);
      if (myBkg) {
        setSubTab('bookings');
        setSelectedBookingId(myBkg.id);
      } else {
        const targetTrip = trips.find((t) => t.id === focusSignal.tripId);
        setSubTab('search');
        if (targetTrip) {
          setSelectedTripId(targetTrip.id);
          setBookingStep('details');
        } else {
          setSelectedTripId(null);
          setDeepLinkNotice(
            'Esta viagem agendada não está mais disponível ou foi removida após 24 horas.'
          );
        }
      }
    }
    onConsumeFocusSignal?.();
  }, [focusSignal?.seq]);

  const publicTrips = useMemo(
    () =>
      filterPublicScheduledTrips(
        trips,
        {
          originQuery: originFilter,
          destinationQuery: destFilter,
          dateFilter,
        },
        nowMs
      ),
    [trips, originFilter, destFilter, dateFilter, nowMs]
  );

  const tripById = useMemo(() => {
    const map = new Map<string, ScheduledTrip>();
    trips.forEach((t) => map.set(t.id, t));
    return map;
  }, [trips]);

  const selectedPublicTrip: PublicScheduledTripSummary | null = useMemo(() => {
    if (!selectedTripId) return null;
    const found = publicTrips.find((t) => t.id === selectedTripId);
    if (found) return found;
    const raw = tripById.get(selectedTripId);
    if (!raw) return null;
    return {
      id: raw.id,
      driverId: raw.driverId,
      driverName: raw.driverName,
      driverPhotoURL: raw.driverPhotoURL,
      driverRating: raw.driverRating,
      vehicleType: raw.vehicleType,
      vehicleInfo: raw.vehicleInfo,
      originCity: raw.originCity,
      destinationCity: raw.destinationCity,
      departureDate: raw.departureDate,
      departureTime: raw.departureTime,
      departureTimestamp: raw.departureTimestamp,
      departureLocation: raw.departureLocation,
      pricePerSeat: raw.pricePerSeat,
      totalSeats: raw.totalSeats,
      availableSeats: raw.availableSeats,
      ...(raw.seatNumbers ? { seatNumbers: raw.seatNumbers } : {}),
      ...(raw.availableSeatNumbers ? { availableSeatNumbers: raw.availableSeatNumbers } : {}),
      ...(raw.blockedSeatNumbers ? { blockedSeatNumbers: raw.blockedSeatNumbers } : {}),
      ...(raw.seatStatuses ? { seatStatuses: raw.seatStatuses } : {}),
      ...(raw.reservationsClosed ? { reservationsClosed: true } : {}),
      description: raw.description,
      additionalInfo: raw.additionalInfo,
      status: resolveEffectiveScheduledTripStatus(raw, nowMs),
    };
  }, [selectedTripId, publicTrips, tripById, nowMs]);

  const selectedTripReservationsClosed = useMemo(
    () =>
      Boolean(
        selectedPublicTrip && isScheduledTripReservationsClosed(selectedPublicTrip, nowMs)
      ),
    [selectedPublicTrip, nowMs]
  );

  // Keep selected seats synchronized if another passenger books one live
  useEffect(() => {
    if (!selectedPublicTrip || selectedSeats.length === 0) return;
    const statuses = resolveTripSeatStatuses(selectedPublicTrip);
    const filtered = selectedSeats.filter(
      (s) => s >= 1 && s <= selectedPublicTrip.totalSeats && statuses[String(s)] === 'available'
    );
    if (filtered.length !== selectedSeats.length) {
      setSelectedSeats(filtered);
      setBookingError(
        'Um ou mais assentos selecionados ficaram indisponíveis. Escolha outro assento livre no mapa.'
      );
    }
  }, [selectedPublicTrip, selectedSeats]);

  const existingBookingForSelectedTrip = useMemo(() => {
    if (!selectedTripId) return null;
    return (
      myBookings.find((b) => b.tripId === selectedTripId && b.status === 'confirmed') || null
    );
  }, [myBookings, selectedTripId]);

  const selectedBooking = useMemo(
    () => myBookings.find((b) => b.id === selectedBookingId) || null,
    [myBookings, selectedBookingId]
  );

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId && c.passengerId === user.uid) || null,
    [chats, activeChatId, user.uid]
  );

  const todayStr = toLocalDateInputValue(nowMs);
  const maxDateStr = toLocalDateInputValue(nowMs + MAX_SCHEDULE_HORIZON_MS);

  const openTripModal = (tripId: string) => {
    setSelectedTripId(tripId);
    setBookingStep('details');
    setSelectedSeats([]);
    setBoardingModality('door_to_door');
    setDropoffLocation('');
    setBookingError(null);
  };

  const closeTripModal = () => {
    setSelectedTripId(null);
    setBookingStep('details');
    setSelectedSeats([]);
    setBoardingModality('door_to_door');
    setDropoffLocation('');
    setBookingError(null);
  };

  const handleGoToConfirmStep = (e: React.FormEvent) => {
    e.preventDefault();
    setBookingError(null);
    if (selectedPublicTrip && isScheduledTripReservationsClosed(selectedPublicTrip, Date.now())) {
      setBookingError(
        'As reservas desta viagem foram encerradas automaticamente no horário de partida.'
      );
      setBookingStep('details');
      return;
    }
    if (selectedSeats.length === 0) {
      setBookingError('Escolha ao menos 1 assento disponível no mapa do veículo.');
      setBookingStep('details');
      return;
    }
    if (pickupAddress.trim().length < 5) {
      setBookingError(
        'Informe seu endereço completo ou ponto de embarque (mínimo 5 caracteres) para o motorista.'
      );
      return;
    }
    setBookingStep('confirm');
  };

  const handleFinalizeBooking = async () => {
    if (!selectedTripId || bookingBusy) return;
    if (selectedSeats.length === 0) {
      setBookingError('Selecione ao menos 1 assento livre no mapa antes de confirmar.');
      setBookingStep('details');
      return;
    }
    const rawTrip = tripById.get(selectedTripId);
    if (!rawTrip) {
      setBookingError('Esta viagem não está mais disponível.');
      return;
    }
    if (isScheduledTripReservationsClosed(rawTrip, Date.now())) {
      setBookingError(
        'As reservas desta viagem foram encerradas automaticamente no horário de partida.'
      );
      setBookingStep('details');
      return;
    }
    setBookingError(null);
    setBookingBusy(true);
    try {
      const res = await onReserveSeat({
        trip: rawTrip,
        pickupAddress: pickupAddress.trim(),
        pickupReference: pickupReference.trim() || undefined,
        pickupNotes: pickupNotes.trim() || undefined,
        passengerPhone: bookingPhone.trim() || undefined,
        boardingModality,
        dropoffLocation: dropoffLocation.trim() || undefined,
        seatNumbers: [...selectedSeats].sort((a, b) => a - b),
      });
      setPickupAddress('');
      setPickupReference('');
      setPickupNotes('');
      setDropoffLocation('');
      setSelectedSeats([]);
      closeTripModal();
      setSubTab('bookings');
      setSelectedBookingId(res.bookingId);
      setBookingSuccessBanner(
        `Reserva confirmada para ${rawTrip.originCity} → ${rawTrip.destinationCity}. Sua passagem digital foi gerada!`
      );
      if (res.tickets && res.tickets.length > 0) {
        setTicketModalTickets(res.tickets);
        setTicketModalInitialId(res.tickets[0].id);
      }
    } catch (err) {
      const msg = formatScheduledActionErrorBR(err, 'reserve');
      console.error('[PassengerScheduledView] reserve failed:', { tripId: rawTrip.id, message: msg, err });
      setBookingError(msg);
    } finally {
      setBookingBusy(false);
    }
  };

  const handleConfirmCancelBooking = async () => {
    if (!cancellingBooking || cancelBusy) return;
    setCancelError(null);
    setCancelBusy(true);
    try {
      await onCancelBooking({ booking: cancellingBooking, reason: cancelReason });
      setCancellingBooking(null);
      setBookingSuccessBanner(
        'Reserva cancelada com sucesso. Sua vaga foi liberada e o chat privado foi encerrado.'
      );
    } catch (err) {
      const msg = formatScheduledActionErrorBR(err, 'cancel_booking');
      console.error('[PassengerScheduledView] cancel_booking failed:', {
        bookingId: cancellingBooking.id,
        tripId: cancellingBooking.tripId,
        message: msg,
        err,
      });
      setCancelError(msg);
    } finally {
      setCancelBusy(false);
    }
  };

  return (
    <div className="space-y-5" data-testid="passenger-scheduled-view">
      {/* Header & Sub-navigation */}
      <section className="pm-card border rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-lg sm:text-xl font-bold">
            Viagens Agendadas Intermunicipais
          </h1>
          <p className="text-xs sm:text-sm pm-text-muted mt-0.5">
            Encontre viagens futuras publicadas por motoristas e reserve sua vaga com endereço de embarque.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Seções de agendamentos do passageiro"
          className="flex items-center gap-1.5 p-1 pm-muted-well border rounded-xl shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'search'}
            data-testid="passenger-scheduled-tab-search"
            onClick={() => setSubTab('search')}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'search'
                ? 'bg-[#2563EB] text-white shadow-xs'
                : 'pm-text-muted hover:text-[var(--pm-text)]'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>Buscar viagens</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'bookings'}
            data-testid="passenger-scheduled-tab-bookings"
            onClick={() => setSubTab('bookings')}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'bookings'
                ? 'bg-[#2563EB] text-white shadow-xs'
                : 'pm-text-muted hover:text-[var(--pm-text)]'
            }`}
          >
            <Ticket className="w-3.5 h-3.5" />
            <span>Minhas reservas ({confirmedBookingsCount})</span>
            {unreadChatsTotal > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {unreadChatsTotal}
              </span>
            )}
          </button>
        </div>
      </section>

      {deepLinkNotice && (
        <div
          role="status"
          data-testid="passenger-sch-deeplink-notice"
          className="p-4 rounded-2xl bg-amber-500/12 border border-amber-500/35 text-xs sm:text-sm text-amber-800 dark:text-amber-200 flex items-center justify-between gap-3"
        >
          <span className="font-medium">{deepLinkNotice}</span>
          <button
            type="button"
            onClick={() => setDeepLinkNotice(null)}
            aria-label="Fechar aviso"
            className="p-1 rounded-lg hover:bg-amber-500/15"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {bookingSuccessBanner && (
        <div
          role="status"
          data-testid="passenger-booking-success-banner"
          className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs sm:text-sm text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-3"
        >
          <span className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {bookingSuccessBanner}
          </span>
          <button
            type="button"
            onClick={() => setBookingSuccessBanner(null)}
            aria-label="Fechar aviso"
            className="p-1 rounded-lg hover:bg-emerald-500/15"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* SUBTAB: BUSCAR VIAGENS */}
      {subTab === 'search' && (
        <div className="space-y-5">
          {/* Search Filters */}
          <section className="pm-card border rounded-2xl p-4 sm:p-5 space-y-3">
            <datalist id="piramobi-scheduled-cities">
              {CITY_SUGGESTIONS.map((city) => (
                <option key={city} value={city} />
              ))}
            </datalist>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label
                  htmlFor="sch-search-origin"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Cidade de origem
                </label>
                <input
                  id="sch-search-origin"
                  data-testid="passenger-sch-filter-origin"
                  list="piramobi-scheduled-cities"
                  type="text"
                  value={originFilter}
                  onChange={(e) => setOriginFilter(e.target.value)}
                  placeholder="Ex: Pirapemas - MA"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="sch-search-dest"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Cidade de destino
                </label>
                <input
                  id="sch-search-dest"
                  data-testid="passenger-sch-filter-dest"
                  list="piramobi-scheduled-cities"
                  type="text"
                  value={destFilter}
                  onChange={(e) => setDestFilter(e.target.value)}
                  placeholder="Ex: São Luís - MA"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="sch-search-date"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Data desejada
                </label>
                <input
                  id="sch-search-date"
                  data-testid="passenger-sch-filter-date"
                  type="date"
                  min={todayStr}
                  max={maxDateStr}
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  data-testid="passenger-sch-clear-filters"
                  onClick={() => {
                    setOriginFilter('');
                    setDestFilter('');
                    setDateFilter('');
                  }}
                  className="w-full min-h-[44px] px-4 rounded-xl border pm-subcard text-xs font-semibold hover:opacity-90"
                >
                  Limpar filtros
                </button>
              </div>
            </div>
          </section>

          {/* Mandatory Reservation Cutoff Notice */}
          <div
            role="note"
            data-testid="passenger-sch-cutoff-notice"
            className="p-3.5 sm:p-4 rounded-2xl bg-amber-500/12 border border-amber-500/35 text-xs sm:text-sm text-amber-900 dark:text-amber-200 flex items-start gap-2.5"
          >
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
            <p className="font-semibold leading-relaxed">{MANDATORY_BOOKING_CUTOFF_NOTICE}</p>
          </div>

          {/* Public Available Trips List (Zero Other-Passenger PII) */}
          {publicTrips.length === 0 ? (
            <section className="pm-card border rounded-2xl p-8 text-center space-y-2">
              <Calendar className="w-8 h-8 text-[#2563EB] mx-auto opacity-80" />
              <h2 className="font-display text-base font-bold">
                Nenhuma viagem disponível com esses filtros
              </h2>
              <p className="text-xs sm:text-sm pm-text-muted max-w-md mx-auto">
                Tente limpar os filtros de cidade ou data para visualizar todas as viagens agendadas com vagas disponíveis para os próximos 7 dias.
              </p>
            </section>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {publicTrips.map((trip) => {
                const alreadyReserved = myBookings.some(
                  (b) => b.tripId === trip.id && b.status === 'confirmed'
                );
                const driverAvatar = sanitizeSafeImageUrl(trip.driverPhotoURL);
                const badge = getScheduledTripDisplayBadge(trip, nowMs);
                const dayLabel = getScheduledTripRelativeDayLabel(trip.departureDate, nowMs);
                return (
                  <article
                    key={trip.id}
                    data-testid={`passenger-sch-trip-card-${trip.id}`}
                    className="pm-card border rounded-2xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      {/* Route + Price */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs pm-text-muted">
                            <span
                              className={`px-2 py-0.5 rounded-md font-bold text-[11px] ${
                                badge.isReservationsClosed
                                  ? 'bg-red-500/15 text-red-600 dark:text-red-300'
                                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {badge.primaryLabel}
                            </span>
                            {(dayLabel === 'HOJE' || dayLabel === 'AMANHÃ') && (
                              <span className="px-2 py-0.5 rounded-md bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-300 font-bold text-[11px]">
                                {dayLabel}
                              </span>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {formatScheduledDateBR(trip.departureDate)} às {trip.departureTime}
                            </span>
                          </div>
                          <h2 className="font-display text-base font-bold mt-1 flex flex-wrap items-center gap-1.5">
                            <span>{trip.originCity}</span>
                            <ArrowRight className="w-4 h-4 text-[#2563EB] shrink-0" />
                            <span>{trip.destinationCity}</span>
                          </h2>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono text-lg font-bold tabular-nums text-[var(--pm-text)]">
                            {formatBRL(trip.pricePerSeat)}
                          </p>
                          <p className="text-[11px] pm-text-muted">por vaga</p>
                        </div>
                      </div>

                      {/* Seats & Departure Point */}
                      <div className="p-3 rounded-xl pm-subcard border space-y-1.5 text-xs">
                        <p className="flex items-center gap-1.5 font-semibold">
                          <Users className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                          <span className="tabular-nums">
                            {trip.availableSeats}{' '}
                            {trip.availableSeats === 1
                              ? 'vaga disponível'
                              : 'vagas disponíveis'}{' '}
                            para reserva (capacidade {trip.totalSeats})
                          </span>
                        </p>
                        <p className="flex items-start gap-1.5 pm-text-muted">
                          <MapPin className="w-3.5 h-3.5 text-[#2563EB] shrink-0 mt-0.5" />
                          <span>Encontro: {trip.departureLocation}</span>
                        </p>
                      </div>

                      {/* Driver & Vehicle Summary */}
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {driverAvatar ? (
                            <img
                              src={driverAvatar}
                              alt={trip.driverName}
                              referrerPolicy="no-referrer"
                              className="w-9 h-9 rounded-full object-cover border border-[var(--pm-border)] shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-400 font-bold flex items-center justify-center shrink-0">
                              {trip.driverName.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold truncate flex items-center gap-1.5">
                              <span>{trip.driverName}</span>
                              {typeof trip.driverRating === 'number' && (
                                <span className="inline-flex items-center gap-0.5 font-mono text-[11px] text-amber-500">
                                  <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                                  {trip.driverRating.toFixed(1)}
                                </span>
                              )}
                            </p>
                            <p className="pm-text-muted truncate flex items-center gap-1">
                              <Car className="w-3 h-3 shrink-0" />
                              <span>
                                {VEHICLE_CATEGORY_LABELS[trip.vehicleType]}
                                {trip.vehicleInfo
                                  ? ` · ${trip.vehicleInfo.brand} ${trip.vehicleInfo.model} · ${trip.vehicleInfo.color} · ${trip.vehicleInfo.plate}`
                                  : ''}
                              </span>
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t pm-divider">
                      <button
                        type="button"
                        data-testid={`passenger-sch-open-details-${trip.id}`}
                        onClick={() => openTripModal(trip.id)}
                        className="w-full min-h-[44px] px-4 rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] active:scale-[0.99] transition-all"
                      >
                        {alreadyReserved ? 'Ver detalhes (Já reservado)' : 'Ver detalhes / Reservar'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB: MINHAS RESERVAS */}
      {subTab === 'bookings' && (
        <section className="space-y-4">
          {myBookings.length === 0 ? (
            <div className="pm-card border rounded-2xl p-8 text-center space-y-3">
              <Ticket className="w-8 h-8 text-[#2563EB] mx-auto opacity-80" />
              <h2 className="font-display text-base font-bold">
                Você ainda não possui reservas agendadas
              </h2>
              <p className="text-xs sm:text-sm pm-text-muted max-w-md mx-auto">
                Pesquise viagens futuras na aba Buscar viagens para garantir sua vaga com antecedência.
              </p>
              <button
                type="button"
                onClick={() => setSubTab('search')}
                className="min-h-[42px] px-4 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8]"
              >
                Buscar viagens disponíveis
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {myBookings.map((booking) => {
                const trip = tripById.get(booking.tripId) || null;
                const tripStatus = trip ? resolveEffectiveScheduledTripStatus(trip, nowMs) : null;
                const tripBadge = trip ? getScheduledTripDisplayBadge(trip, nowMs) : null;
                const chat =
                  chats.find(
                    (c) =>
                      c.bookingId === booking.id ||
                      (c.tripId === booking.tripId && c.passengerId === user.uid)
                  ) || null;
                const unreadForMe = chat?.unreadByPassenger || 0;
                const cancelCheck = canPassengerCancelBooking(booking, trip, user.uid, nowMs);
                const bookingTickets = tickets
                  .filter((t) => t.bookingId === booking.id && t.passengerId === user.uid)
                  .sort((a, b) => a.seatNumber - b.seatNumber);
                const seatNumbers =
                  booking.seatNumbers && booking.seatNumbers.length > 0
                    ? booking.seatNumbers
                    : bookingTickets.map((t) => t.seatNumber);
                const seatQty = Math.max(1, seatNumbers.length || booking.seatsReserved || 1);
                const totalValue = booking.totalPrice ?? booking.pricePerSeat * seatQty;

                return (
                  <article
                    key={booking.id}
                    data-testid={`passenger-booking-card-${booking.id}`}
                    className={`pm-card border rounded-2xl p-5 space-y-4 ${
                      selectedBooking?.id === booking.id ? 'ring-2 ring-[#2563EB]/40' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className={`font-bold ${
                              booking.status === 'confirmed'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : booking.status === 'cancelled'
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-[#2563EB] dark:text-blue-400'
                            }`}
                          >
                            Reserva {SCHEDULED_BOOKING_STATUS_LABELS[booking.status]}
                          </span>
                          {tripStatus && tripBadge && (
                            <>
                              <span aria-hidden="true" className="pm-text-muted">·</span>
                              <span className="pm-text-muted">
                                Viagem: {tripBadge.primaryLabel}
                                {tripBadge.primaryLabel === 'EM ANDAMENTO'
                                  ? ' (Reservas encerradas)'
                                  : ` (${SCHEDULED_TRIP_STATUS_LABELS[tripStatus]})`}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true" className="pm-text-muted">·</span>
                          <span className="pm-text-muted tabular-nums">
                            {formatScheduledDateBR(booking.tripDepartureDate)} às{' '}
                            {booking.tripDepartureTime}
                          </span>
                        </div>
                        <h3 className="font-display text-base font-bold flex flex-wrap items-center gap-1.5">
                          <span>{booking.tripOriginCity}</span>
                          <ArrowRight className="w-4 h-4 text-[#2563EB] shrink-0" />
                          <span>{booking.tripDestinationCity}</span>
                        </h3>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="font-mono text-base font-bold tabular-nums">
                          {formatBRL(totalValue)}
                        </p>
                        <p className="text-[11px] pm-text-muted tabular-nums">
                          {seatQty} {seatQty === 1 ? 'vaga reservada' : 'vagas reservadas'}
                          {seatNumbers.length > 0
                            ? ` · Assento${seatNumbers.length > 1 ? 's' : ''} ${seatNumbers.join(', ')}`
                            : ''}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 rounded-xl pm-subcard border space-y-1">
                        <p className="font-semibold text-[var(--pm-text)]">
                          Seu embarque informado
                        </p>
                        {booking.boardingModality && (
                          <p className="text-[#2563EB] dark:text-blue-400 font-semibold">
                            {BOARDING_MODALITY_LABELS[booking.boardingModality]}
                          </p>
                        )}
                        <p>{booking.pickupAddress}</p>
                        {booking.dropoffLocation && (
                          <p className="pm-text-muted">
                            Desembarque: <strong className="text-[var(--pm-text)]">{booking.dropoffLocation}</strong>
                          </p>
                        )}
                        {booking.pickupReference && (
                          <p className="pm-text-muted">Ref.: {booking.pickupReference}</p>
                        )}
                        {booking.pickupNotes && (
                          <p className="pm-text-muted">Obs.: {booking.pickupNotes}</p>
                        )}
                      </div>

                      <div className="p-3 rounded-xl pm-subcard border space-y-1">
                        <p className="font-semibold text-[var(--pm-text)]">
                          Motorista e encontro
                        </p>
                        <p>
                          {booking.driverName}
                          {booking.vehicleInfo
                            ? ` · ${booking.vehicleInfo.brand} ${booking.vehicleInfo.model} (${booking.vehicleInfo.plate})`
                            : ''}
                        </p>
                        <p className="pm-text-muted">
                          Ponto da viagem: {booking.tripDepartureLocation}
                        </p>
                      </div>
                    </div>

                    {/* Digital Tickets Summary & Export Controls */}
                    {bookingTickets.length > 0 && (
                      <div
                        data-testid={`booking-tickets-panel-${booking.id}`}
                        className="p-3.5 rounded-xl bg-[#EFF6FF] dark:bg-[#0F1E3A] border border-[#BFDBFE] dark:border-blue-500/30 space-y-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-[#1D4ED8] dark:text-blue-300 flex items-center gap-1.5">
                            <QrCode className="w-4 h-4 shrink-0" />
                            <span>
                              {bookingTickets.length === 1
                                ? 'Passagem Digital Emitida'
                                : `${bookingTickets.length} Passagens Digitais Emitidas`}
                            </span>
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {bookingTickets.map((tk) => (
                            <button
                              key={tk.id}
                              type="button"
                              onClick={() => {
                                setTicketModalTickets(bookingTickets);
                                setTicketModalInitialId(tk.id);
                              }}
                              className="px-3 py-2 rounded-xl bg-white dark:bg-[#0B1426] border border-[#BFDBFE] dark:border-blue-500/30 text-left hover:border-[#2563EB] transition-colors"
                            >
                              <p className="font-mono font-bold text-[11px] text-[#1D4ED8] dark:text-blue-300">
                                Assento {String(tk.seatNumber).padStart(2, '0')} · {tk.ticketNumber}
                              </p>
                              <p className="text-[11px] pm-text-muted">
                                {TICKET_STATUS_LABELS[tk.status] || tk.status}
                              </p>
                            </button>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            data-testid={`booking-view-ticket-btn-${booking.id}`}
                            onClick={() => {
                              setTicketModalTickets(bookingTickets);
                              setTicketModalInitialId(bookingTickets[0].id);
                            }}
                            className="min-h-[40px] px-3.5 rounded-xl bg-[#2563EB] text-white text-xs font-bold hover:bg-[#1D4ED8] inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Ticket className="w-3.5 h-3.5" />
                            <span>VISUALIZAR PASSAGEM</span>
                          </button>

                          <button
                            type="button"
                            disabled={ticketExportBusyId === booking.id}
                            data-testid={`booking-pdf-btn-${booking.id}`}
                            onClick={async () => {
                              setTicketExportBusyId(booking.id);
                              try {
                                await downloadDigitalTicketsPdf(bookingTickets);
                                setBookingSuccessBanner(
                                  `PDF com ${bookingTickets.length} passagem(ns) baixado com sucesso.`
                                );
                              } finally {
                                setTicketExportBusyId(null);
                              }
                            }}
                            className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#0B1426] border border-[var(--pm-border)] text-xs font-semibold hover:opacity-90 disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <FileText className="w-3.5 h-3.5 text-[#2563EB]" />
                            <span>BAIXAR PDF</span>
                          </button>

                          <button
                            type="button"
                            disabled={ticketExportBusyId === booking.id}
                            data-testid={`booking-png-btn-${booking.id}`}
                            onClick={async () => {
                              setTicketExportBusyId(booking.id);
                              try {
                                await downloadDigitalTicketPng(bookingTickets[0]);
                                setBookingSuccessBanner(
                                  `Imagem PNG da passagem ${bookingTickets[0].ticketNumber} salva!`
                                );
                              } finally {
                                setTicketExportBusyId(null);
                              }
                            }}
                            className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#0B1426] border border-[var(--pm-border)] text-xs font-semibold hover:opacity-90 disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <ImageDown className="w-3.5 h-3.5 text-[#2563EB]" />
                            <span>SALVAR IMAGEM</span>
                          </button>

                          <button
                            type="button"
                            disabled={ticketExportBusyId === booking.id}
                            data-testid={`booking-share-btn-${booking.id}`}
                            onClick={async () => {
                              setTicketExportBusyId(booking.id);
                              try {
                                const res = await shareDigitalTicket(bookingTickets[0]);
                                setBookingSuccessBanner(res.message);
                              } finally {
                                setTicketExportBusyId(null);
                              }
                            }}
                            className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#0B1426] border border-[var(--pm-border)] text-xs font-semibold hover:opacity-90 disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Share2 className="w-3.5 h-3.5 text-emerald-500" />
                            <span>COMPARTILHAR PASSAGEM</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {booking.cancelReason && booking.status === 'cancelled' && (
                      <p className="text-xs text-red-600 dark:text-red-400">
                        Motivo do cancelamento: {booking.cancelReason}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      {chat && (
                        <button
                          type="button"
                          data-testid={`passenger-booking-chat-btn-${booking.id}`}
                          onClick={() => setActiveChatId(chat.id)}
                          className="min-h-[42px] px-4 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] inline-flex items-center gap-2 whitespace-nowrap"
                        >
                          <MessageCircle className="w-4 h-4" />
                          <span>Chat privado com motorista</span>
                          {unreadForMe > 0 && (
                            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-white text-[#2563EB] text-[11px] font-bold flex items-center justify-center tabular-nums">
                              {unreadForMe}
                            </span>
                          )}
                        </button>
                      )}

                      {cancelCheck.allowed && (
                        <button
                          type="button"
                          data-testid={`passenger-booking-cancel-btn-${booking.id}`}
                          onClick={() => {
                            setCancelError(null);
                            setCancelReason(SCHEDULED_BOOKING_CANCEL_REASONS[0]);
                            setCancellingBooking(booking);
                          }}
                          className="min-h-[42px] px-4 rounded-xl border border-red-500/35 bg-red-500/10 text-red-600 dark:text-red-300 text-xs font-semibold hover:bg-red-500/15 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>Cancelar reserva</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* MODAL: TRIP DETAILS & RESERVATION FLOW */}
      {selectedPublicTrip && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Detalhes da viagem agendada"
          data-testid="passenger-sch-trip-modal"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="pm-card border-t sm:border rounded-t-3xl sm:rounded-3xl w-full sm:max-w-lg max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b pm-divider flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#2563EB] dark:text-blue-400">
                  {bookingStep === 'details'
                    ? 'Detalhes da viagem'
                    : bookingStep === 'form'
                      ? 'Dados para embarque'
                      : 'Confirme sua reserva'}
                </p>
                <h2 className="font-display text-base font-bold truncate">
                  {selectedPublicTrip.originCity} → {selectedPublicTrip.destinationCity}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Fechar detalhes da viagem"
                onClick={closeTripModal}
                className="min-h-[40px] min-w-[40px] rounded-xl pm-subcard border flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {bookingError && (
                <div
                  role="alert"
                  data-testid="passenger-sch-booking-error"
                  className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300"
                >
                  {bookingError}
                </div>
              )}

              {bookingStep === 'details' && (
                <>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-xl pm-subcard border">
                      <p className="pm-text-muted">Saída prevista</p>
                      <p className="font-semibold tabular-nums mt-0.5">
                        {formatScheduledDateBR(selectedPublicTrip.departureDate)} às{' '}
                        {selectedPublicTrip.departureTime}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl pm-subcard border">
                      <p className="pm-text-muted">Passagem (por vaga)</p>
                      <p className="font-mono text-base font-bold tabular-nums mt-0.5">
                        {formatBRL(selectedPublicTrip.pricePerSeat)}
                      </p>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl pm-subcard border space-y-2 text-xs">
                    <p className="font-semibold flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-[#2563EB]" />
                      <span className="tabular-nums">
                        {selectedPublicTrip.availableSeats}{' '}
                        {selectedPublicTrip.availableSeats === 1
                          ? 'vaga disponível'
                          : 'vagas disponíveis'}{' '}
                        para reserva (capacidade {selectedPublicTrip.totalSeats})
                      </span>
                    </p>
                    <p className="pm-text-muted flex items-start gap-1.5">
                      <MapPin className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                      <span>Ponto de encontro: {selectedPublicTrip.departureLocation}</span>
                    </p>
                    <p className="pm-text-muted">
                      Motorista: <strong className="text-[var(--pm-text)]">{selectedPublicTrip.driverName}</strong>
                      {' · '}
                      <strong className="text-[var(--pm-text)]">
                        {VEHICLE_CATEGORY_LABELS[selectedPublicTrip.vehicleType]}
                      </strong>
                      {selectedPublicTrip.vehicleInfo
                        ? ` · ${selectedPublicTrip.vehicleInfo.brand} ${selectedPublicTrip.vehicleInfo.model} (${selectedPublicTrip.vehicleInfo.color} · ${selectedPublicTrip.vehicleInfo.plate})`
                        : ''}
                    </p>
                    {selectedPublicTrip.description && (
                      <p className="pt-1 border-t pm-divider text-[var(--pm-text)]">
                        {selectedPublicTrip.description}
                      </p>
                    )}
                    {selectedPublicTrip.additionalInfo && (
                      <p className="pm-text-muted">
                        Informações adicionais: {selectedPublicTrip.additionalInfo}
                      </p>
                    )}
                  </div>

                  {/* Cutoff Warning / Closed Notice inside Trip Details */}
                  {selectedTripReservationsClosed && !existingBookingForSelectedTrip ? (
                    <div
                      role="alert"
                      data-testid="passenger-sch-reservations-closed-banner"
                      className="p-3.5 rounded-xl bg-red-500/12 border border-red-500/35 text-xs text-red-700 dark:text-red-300 flex items-start gap-2.5"
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold uppercase tracking-wide">RESERVAS ENCERRADAS</p>
                        <p className="mt-0.5">
                          O horário programado de partida foi atingido. Não é possível realizar novas reservas para esta viagem.
                        </p>
                      </div>
                    </div>
                  ) : !existingBookingForSelectedTrip ? (
                    <div
                      role="note"
                      data-testid="passenger-sch-modal-cutoff-notice"
                      className="p-3 rounded-xl bg-amber-500/12 border border-amber-500/30 text-[11px] sm:text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2"
                    >
                      <Clock className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
                      <span className="font-medium leading-relaxed">{MANDATORY_BOOKING_CUTOFF_NOTICE}</span>
                    </div>
                  ) : null}

                  {/* Interactive Blueprint Seat Map for Multi-Seat Selection */}
                  {!existingBookingForSelectedTrip &&
                    selectedPublicTrip.driverId !== user.uid && (() => {
                      const seatStatuses = resolveTripSeatStatuses(selectedPublicTrip);
                      const totalPrice = selectedSeats.length * selectedPublicTrip.pricePerSeat;
                      return (
                        <div className="space-y-3">
                          <VehicleSeatMap
                            mode="passenger"
                            vehicleType={selectedPublicTrip.vehicleType}
                            totalSeats={selectedPublicTrip.totalSeats}
                            seatStatuses={seatStatuses}
                            selectedSeats={selectedSeats}
                            disabled={selectedTripReservationsClosed}
                            onToggleSeat={(seatNum) => {
                              if (isScheduledTripReservationsClosed(selectedPublicTrip, Date.now())) {
                                setBookingError(
                                  'As reservas desta viagem foram encerradas automaticamente no horário de partida.'
                                );
                                return;
                              }
                              setBookingError(null);
                              setSelectedSeats((prev) =>
                                toggleSelectedSeat(
                                  prev,
                                  seatNum,
                                  seatStatuses,
                                  selectedPublicTrip.totalSeats
                                )
                              );
                            }}
                          />

                          <div
                            data-testid="passenger-sch-seat-selection-summary"
                            className="p-3.5 rounded-xl pm-subcard border flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <p className="pm-text-muted">Assentos selecionados</p>
                              <p className="font-mono font-bold text-sm text-[var(--pm-text)] mt-0.5 tabular-nums">
                                {selectedSeats.length > 0
                                  ? selectedSeats.map((s) => `#${s}`).join(', ')
                                  : 'Nenhum assento selecionado'}
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="pm-text-muted">Total estimado</p>
                              <p className="font-mono font-bold text-base text-[#2563EB] dark:text-blue-400 tabular-nums mt-0.5">
                                {formatBRL(totalPrice)}
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                  <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-[11px] pm-text-muted flex items-start gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                    <span>
                      Por privacidade, apenas você e o motorista têm acesso ao seu endereço de embarque e ao chat individual.
                    </span>
                  </div>

                  {existingBookingForSelectedTrip ? (
                    <button
                      type="button"
                      onClick={() => {
                        closeTripModal();
                        setSubTab('bookings');
                        setSelectedBookingId(existingBookingForSelectedTrip.id);
                      }}
                      className="w-full min-h-[46px] rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700"
                    >
                      Você já tem vaga confirmada · Ver minha reserva
                    </button>
                  ) : selectedPublicTrip.driverId === user.uid ? (
                    <p className="text-xs text-amber-600 dark:text-amber-300 text-center py-2">
                      Você é o motorista responsável por esta viagem e não pode reservar vaga como passageiro.
                    </p>
                  ) : selectedTripReservationsClosed ? (
                    <button
                      type="button"
                      disabled
                      data-testid="passenger-sch-start-reserve-btn"
                      className="w-full min-h-[48px] rounded-xl bg-slate-600 text-white text-sm font-bold opacity-60 cursor-not-allowed"
                    >
                      RESERVAS ENCERRADAS
                    </button>
                  ) : (
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        disabled={selectedSeats.length === 0 || selectedTripReservationsClosed}
                        data-testid="passenger-sch-start-reserve-btn"
                        onClick={() => {
                          if (isScheduledTripReservationsClosed(selectedPublicTrip, Date.now())) {
                            setBookingError(
                              'As reservas desta viagem foram encerradas automaticamente no horário de partida.'
                            );
                            return;
                          }
                          if (selectedSeats.length === 0) {
                            setBookingError('Selecione ao menos 1 assento verde no mapa acima.');
                            return;
                          }
                          setBookingError(null);
                          setBookingStep('form');
                        }}
                        className="w-full min-h-[48px] rounded-xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] disabled:opacity-50 transition-colors"
                      >
                        {selectedSeats.length > 0
                          ? `RESERVAR ${selectedSeats.length} ${selectedSeats.length === 1 ? 'ASSENTO' : 'ASSENTOS'} (${formatBRL(selectedSeats.length * selectedPublicTrip.pricePerSeat)})`
                          : 'RESERVAR VAGA'}
                      </button>
                      {selectedSeats.length === 0 && (
                        <p className="text-[11px] text-center pm-text-muted">
                          Escolha ao menos 1 assento verde no mapa acima para continuar.
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}

              {bookingStep === 'form' && (
                <form onSubmit={handleGoToConfirmStep} className="space-y-3.5">
                  <div className="p-3 rounded-xl bg-[#EFF6FF] dark:bg-[#0F1E3A] border border-[#BFDBFE] dark:border-blue-500/30 flex items-center justify-between gap-2 text-xs">
                    <span>
                      Assentos:{' '}
                      <strong className="font-mono">
                        {selectedSeats.map((s) => `#${s}`).join(', ')}
                      </strong>
                    </span>
                    <strong className="font-mono text-[#1D4ED8] dark:text-blue-300 tabular-nums">
                      {formatBRL(selectedSeats.length * selectedPublicTrip.pricePerSeat)}
                    </strong>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold pm-text-muted mb-1">
                        Passageiro
                      </label>
                      <input
                        type="text"
                        value={user.name}
                        disabled
                        className="w-full min-h-[42px] px-3 rounded-xl border pm-muted-well pm-text-muted text-sm"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="sch-booking-phone"
                        className="block text-xs font-semibold pm-text-muted mb-1"
                      >
                        Telefone de contato
                      </label>
                      <input
                        id="sch-booking-phone"
                        type="tel"
                        value={bookingPhone}
                        onChange={(e) => setBookingPhone(e.target.value)}
                        placeholder="(98) 9xxxx-xxxx"
                        className="w-full min-h-[42px] px-3 rounded-xl border pm-input text-sm"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <span className="block text-xs font-semibold pm-text-muted">
                      Modalidade de embarque *
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label
                        data-testid="passenger-sch-modality-door"
                        className={`p-3 rounded-xl border text-xs cursor-pointer flex items-start gap-2 transition-colors ${
                          boardingModality === 'door_to_door'
                            ? 'border-[#2563EB] bg-[#2563EB]/10 font-semibold'
                            : 'pm-subcard'
                        }`}
                      >
                        <input
                          type="radio"
                          name="sch-boarding-modality"
                          checked={boardingModality === 'door_to_door'}
                          onChange={() => setBoardingModality('door_to_door')}
                          className="mt-0.5"
                        />
                        <span>Busca no endereço (porta a porta)</span>
                      </label>

                      <label
                        data-testid="passenger-sch-modality-meeting"
                        className={`p-3 rounded-xl border text-xs cursor-pointer flex items-start gap-2 transition-colors ${
                          boardingModality === 'meeting_point'
                            ? 'border-[#2563EB] bg-[#2563EB]/10 font-semibold'
                            : 'pm-subcard'
                        }`}
                      >
                        <input
                          type="radio"
                          name="sch-boarding-modality"
                          checked={boardingModality === 'meeting_point'}
                          onChange={() => setBoardingModality('meeting_point')}
                          className="mt-0.5"
                        />
                        <span>Ponto de embarque combinado</span>
                      </label>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label
                        htmlFor="sch-pickup-address"
                        className="block text-xs font-semibold pm-text-muted"
                      >
                        {boardingModality === 'meeting_point'
                          ? 'Ponto ou endereço de embarque *'
                          : 'Endereço completo de embarque *'}
                      </label>
                      {boardingModality === 'meeting_point' && (
                        <button
                          type="button"
                          onClick={() =>
                            setPickupAddress(selectedPublicTrip.departureLocation)
                          }
                          className="text-[11px] font-semibold text-[#2563EB] hover:underline"
                        >
                          Usar ponto da viagem
                        </button>
                      )}
                    </div>
                    <input
                      id="sch-pickup-address"
                      data-testid="passenger-sch-pickup-input"
                      type="text"
                      required
                      maxLength={240}
                      value={pickupAddress}
                      onChange={(e) => setPickupAddress(e.target.value)}
                      placeholder={
                        boardingModality === 'meeting_point'
                          ? `Ex: ${selectedPublicTrip.departureLocation}`
                          : 'Ex: Rua Principal, nº 142, Centro - Pirapemas'
                      }
                      className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="sch-dropoff-location"
                      className="block text-xs font-semibold pm-text-muted mb-1"
                    >
                      Local de desembarque (opcional)
                    </label>
                    <input
                      id="sch-dropoff-location"
                      data-testid="passenger-sch-dropoff-input"
                      type="text"
                      maxLength={200}
                      value={dropoffLocation}
                      onChange={(e) => setDropoffLocation(e.target.value)}
                      placeholder={`Ex: Terminal / Centro de ${selectedPublicTrip.destinationCity}`}
                      className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="sch-pickup-ref"
                      className="block text-xs font-semibold pm-text-muted mb-1"
                    >
                      Ponto de referência (opcional)
                    </label>
                    <input
                      id="sch-pickup-ref"
                      data-testid="passenger-sch-reference-input"
                      type="text"
                      maxLength={180}
                      value={pickupReference}
                      onChange={(e) => setPickupReference(e.target.value)}
                      placeholder="Ex: Em frente à farmácia / portão azul"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="sch-pickup-notes"
                      className="block text-xs font-semibold pm-text-muted mb-1"
                    >
                      Observação para o motorista (opcional)
                    </label>
                    <textarea
                      id="sch-pickup-notes"
                      rows={2}
                      maxLength={300}
                      value={pickupNotes}
                      onChange={(e) => setPickupNotes(e.target.value)}
                      placeholder="Ex: Levarei 1 bolsa de mão e estarei aguardando 10 min antes"
                      className="w-full p-3 rounded-xl border pm-input text-sm"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setBookingStep('details')}
                      className="min-h-[44px] rounded-xl border pm-subcard text-sm font-semibold"
                    >
                      Voltar
                    </button>
                    <button
                      type="submit"
                      data-testid="passenger-sch-review-booking-btn"
                      className="min-h-[44px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8]"
                    >
                      Revisar reserva
                    </button>
                  </div>
                </form>
              )}

              {bookingStep === 'confirm' && (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl pm-subcard border space-y-2 text-xs">
                    <p className="text-sm font-bold text-[var(--pm-text)]">
                      Resumo da sua reserva
                    </p>
                    <p>
                      <span className="pm-text-muted">Rota:</span>{' '}
                      <strong>
                        {selectedPublicTrip.originCity} → {selectedPublicTrip.destinationCity}
                      </strong>
                    </p>
                    <p>
                      <span className="pm-text-muted">Data e saída:</span>{' '}
                      <strong className="tabular-nums">
                        {formatScheduledDateBR(selectedPublicTrip.departureDate)} às{' '}
                        {selectedPublicTrip.departureTime}
                      </strong>
                    </p>
                    <p>
                      <span className="pm-text-muted">Assento(s) selecionado(s):</span>{' '}
                      <strong className="font-mono text-[#2563EB] dark:text-blue-400">
                        {selectedSeats.map((s) => `#${s}`).join(', ')} ({selectedSeats.length}{' '}
                        {selectedSeats.length === 1 ? 'lugar' : 'lugares'})
                      </strong>
                    </p>
                    <p>
                      <span className="pm-text-muted">Valor total:</span>{' '}
                      <strong className="font-mono tabular-nums">
                        {formatBRL(selectedPublicTrip.pricePerSeat)} × {selectedSeats.length} ={' '}
                        {formatBRL(selectedSeats.length * selectedPublicTrip.pricePerSeat)}
                      </strong>
                    </p>
                    <p>
                      <span className="pm-text-muted">Modalidade:</span>{' '}
                      <strong>{BOARDING_MODALITY_LABELS[boardingModality]}</strong>
                    </p>
                    <p>
                      <span className="pm-text-muted">Local de embarque:</span>{' '}
                      <strong>{pickupAddress.trim()}</strong>
                    </p>
                    <p>
                      <span className="pm-text-muted">Local de desembarque:</span>{' '}
                      <strong>{dropoffLocation.trim() || selectedPublicTrip.destinationCity}</strong>
                    </p>
                    {pickupReference.trim() && (
                      <p>
                        <span className="pm-text-muted">Referência:</span> {pickupReference.trim()}
                      </p>
                    )}
                    {pickupNotes.trim() && (
                      <p>
                        <span className="pm-text-muted">Observação:</span> {pickupNotes.trim()}
                      </p>
                    )}
                  </div>

                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-200 flex items-start gap-2">
                    <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{MANDATORY_BOOKING_CUTOFF_NOTICE}</span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      disabled={bookingBusy}
                      onClick={() => setBookingStep('form')}
                      className="min-h-[44px] rounded-xl border pm-subcard text-sm font-semibold disabled:opacity-50"
                    >
                      Editar dados
                    </button>
                    <button
                      type="button"
                      disabled={bookingBusy || selectedTripReservationsClosed}
                      data-testid="passenger-sch-confirm-booking-btn"
                      onClick={handleFinalizeBooking}
                      className="min-h-[44px] rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 disabled:opacity-60"
                    >
                      {selectedTripReservationsClosed
                        ? 'Reservas encerradas'
                        : bookingBusy
                          ? 'Confirmando...'
                          : 'CONFIRMAR RESERVA'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CANCEL BOOKING */}
      {cancellingBooking && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cancelar reserva agendada"
          data-testid="passenger-sch-cancel-modal"
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
        >
          <div className="pm-card border rounded-2xl max-w-md w-full p-6 space-y-4">
            <div>
              <h3 className="font-display text-lg font-bold">Cancelar reserva</h3>
              <p className="text-xs pm-text-muted mt-0.5">
                Sua vaga será liberada imediatamente e o chat privado desta reserva será encerrado.
              </p>
            </div>

            {cancelError && (
              <div
                role="alert"
                data-testid="passenger-sch-cancel-error"
                className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300"
              >
                {cancelError}
              </div>
            )}

            <div className="space-y-2">
              {SCHEDULED_BOOKING_CANCEL_REASONS.map((reason) => (
                <label
                  key={reason}
                  className="flex items-center gap-2.5 p-3 rounded-xl border pm-subcard text-xs sm:text-sm cursor-pointer"
                >
                  <input
                    type="radio"
                    name="sch-booking-cancel-reason"
                    checked={cancelReason === reason}
                    onChange={() => setCancelReason(reason)}
                    disabled={cancelBusy}
                  />
                  <span>{reason}</span>
                </label>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={cancelBusy}
                onClick={() => setCancellingBooking(null)}
                className="min-h-[44px] rounded-xl border pm-subcard text-sm font-semibold disabled:opacity-50"
              >
                Manter vaga
              </button>
              <button
                type="button"
                disabled={cancelBusy}
                data-testid="passenger-sch-confirm-cancel-btn"
                onClick={handleConfirmCancelBooking}
                className="min-h-[44px] rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-60"
              >
                {cancelBusy ? 'Cancelando...' : 'Confirmar cancelamento'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: 1-ON-1 PRIVATE CHAT */}
      {activeChat && (
        <ScheduledTripChatPanel
          chat={activeChat}
          trip={tripById.get(activeChat.tripId) || null}
          booking={myBookings.find((b) => b.id === activeChat.bookingId) || null}
          currentUserId={user.uid}
          currentUserRole="passenger"
          messages={messages}
          onSendMessage={onSendChatMessage}
          onMarkRead={onMarkChatRead}
          onClose={() => setActiveChatId(null)}
        />
      )}

      {/* MODAL: PASSAGEM DIGITAL AUTOMÁTICA */}
      {ticketModalTickets && ticketModalTickets.length > 0 && (
        <DigitalTicketModal
          tickets={ticketModalTickets}
          initialTicketId={ticketModalInitialId}
          onClose={() => {
            setTicketModalTickets(null);
            setTicketModalInitialId(null);
          }}
        />
      )}
    </div>
  );
}
