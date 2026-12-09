import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bus,
  CalendarPlus,
  Car,
  CheckCircle2,
  ClipboardList,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  History,
  ImageDown,
  ListChecks,
  Lock,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Play,
  QrCode,
  Share2,
  Ticket,
  UserCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { MARANHAO_DESTINATIONS, VEHICLE_CATEGORY_LABELS } from '../../constants';
import type {
  DriverProfile,
  ScheduledTrip,
  ScheduledTripBooking,
  ScheduledTripChat,
  ScheduledTripMessage,
  ScheduledTripTicket,
  SeatStatus,
  UserProfile,
  Vehicle,
} from '../../types';
import { VehicleSeatMap } from '../../components/VehicleSeatMap';
import { formatBRL } from '../../utils/rideEngine';
import {
  BOARDING_MODALITY_LABELS,
  createConfiguredSeatStatuses,
  getVehicleSeatCapacity,
  resolveTripSeatStatuses,
  summarizeSeatStatuses,
  TICKET_STATUS_LABELS,
} from '../../utils/scheduledSeats';
import {
  canDriverFinalizeScheduledTrip,
  countDriverActiveScheduledTrips,
  createEmptyScheduledTripFormValues,
  DRIVER_COMPLETE_TRIP_CONFIRM_TEXT,
  filterVisibleBookingsForDriver,
  formatScheduledActionErrorBR,
  formatScheduledDateBR,
  getScheduledTripDisplayBadge,
  getScheduledTripRelativeDayLabel,
  groupDriverScheduledTripsIntoSections,
  isScheduledTripActiveStatus,
  isScheduledTripReservationsClosed,
  MAX_DRIVER_ACTIVE_SCHEDULED_TRIPS,
  MAX_SCHEDULE_HORIZON_MS,
  resolveEffectiveScheduledTripStatus,
  SCHEDULED_BOOKING_STATUS_LABELS,
  SCHEDULED_TRIP_CANCEL_REASONS,
  SCHEDULED_TRIP_STATUS_LABELS,
  toLocalDateInputValue,
  validateScheduledTripInput,
} from '../../utils/scheduledTrips';
import { buildScheduledBoardingReport } from '../../utils/scheduledBoardingReport';
import {
  downloadScheduledBoardingReportImage,
  downloadScheduledBoardingReportPdf,
  shareScheduledBoardingReport,
} from '../../utils/scheduledBoardingReportRenderer';
import { sanitizeSafeImageUrl } from '../../utils/securityPrivacy';
import { QrScannerModal } from './QrScannerModal';
import { ScheduledTripChatPanel } from './ScheduledTripChatPanel';

interface DriverScheduledViewProps {
  user: UserProfile;
  driver: DriverProfile;
  activeVehicle: Vehicle | null;
  trips: ScheduledTrip[];
  bookings: ScheduledTripBooking[];
  tickets?: ScheduledTripTicket[];
  chats: ScheduledTripChat[];
  messages: ScheduledTripMessage[];
  onCreateTrip: (params: {
    vehicleType: 'car' | 'van';
    originCity: string;
    destinationCity: string;
    departureDate: string;
    departureTime: string;
    departureLocation: string;
    pricePerSeat: number;
    totalSeats: number;
    blockedSeatNumbers?: number[];
    seatStatuses?: Record<string, SeatStatus>;
    description?: string;
    additionalInfo?: string;
  }) => Promise<ScheduledTrip>;
  onUpdateTrip: (params: {
    tripId: string;
    originCity: string;
    destinationCity: string;
    departureDate: string;
    departureTime: string;
    departureLocation: string;
    pricePerSeat: number;
    totalSeats: number;
    description?: string;
    additionalInfo?: string;
  }) => Promise<void>;
  onStartTrip: (trip: ScheduledTrip) => Promise<void>;
  onCompleteTrip: (trip: ScheduledTrip) => Promise<void>;
  onCancelTrip: (trip: ScheduledTrip, reason: string) => Promise<void>;
  onValidateTicket?: (params: {
    trip: ScheduledTrip;
    ticketId: string;
  }) => Promise<{ ticket: ScheduledTripTicket; trip: ScheduledTrip }>;
  onToggleSeatBlock?: (params: {
    trip: ScheduledTrip;
    seatNumber: number;
  }) => Promise<{
    trip: ScheduledTrip;
    seatNumber: number;
    nextStatus: 'available' | 'blocked';
  }>;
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
  new Set(['Pirapemas - MA', ...MARANHAO_DESTINATIONS.map((d) => d.address)])
);

const SEAT_HISTORY_ACTION_LABELS: Record<string, string> = {
  configured: 'Configuração inicial',
  blocked: 'Bloqueado pelo motorista',
  unblocked: 'Liberado pelo motorista',
  reserved: 'Reservado por passageiro',
  cancelled: 'Reserva cancelada',
  validated: 'Embarque validado',
};

export function DriverScheduledView({
  user,
  trips,
  bookings,
  tickets = [],
  chats,
  messages,
  onCreateTrip,
  onUpdateTrip,
  onStartTrip,
  onCompleteTrip,
  onCancelTrip,
  onValidateTicket,
  onToggleSeatBlock,
  onSendChatMessage,
  onMarkChatRead,
  onChatTargetChange,
  focusSignal,
  onConsumeFocusSignal,
}: DriverScheduledViewProps) {
  const [subTab, setSubTab] = useState<'trips' | 'create'>('trips');
  const [editingTrip, setEditingTrip] = useState<ScheduledTrip | null>(null);
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [inspectedSeatNumber, setInspectedSeatNumber] = useState<number | null>(null);
  const [blockingSeatNumber, setBlockingSeatNumber] = useState<number | null>(null);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [validatingTicketId, setValidatingTicketId] = useState<string | null>(null);

  // Cancel & Finalize Trip Modals
  const [cancellingTrip, setCancellingTrip] = useState<ScheduledTrip | null>(null);
  const [cancelReason, setCancelReason] = useState(SCHEDULED_TRIP_CANCEL_REASONS[0]);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [pendingFinalizeTrip, setPendingFinalizeTrip] = useState<ScheduledTrip | null>(null);
  const [finalizeBusy, setFinalizeBusy] = useState(false);
  const [lifecycleBusyId, setLifecycleBusyId] = useState<string | null>(null);
  const [boardingReportOpen, setBoardingReportOpen] = useState(true);
  const [reportExportBusy, setReportExportBusy] = useState<'pdf' | 'image' | 'share' | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  // Form state (always starts empty on creation — no auto-filled origin/dest/date/time/vehicle/price)
  const initialEmptyForm = createEmptyScheduledTripFormValues();
  const [vehicleType, setVehicleType] = useState<'' | 'car' | 'van'>(initialEmptyForm.vehicleType);
  const [configuredSeatStatuses, setConfiguredSeatStatuses] = useState<Record<string, SeatStatus>>({});
  const [seatsConfirmed, setSeatsConfirmed] = useState(false);
  const [originCity, setOriginCity] = useState(initialEmptyForm.originCity);
  const [destinationCity, setDestinationCity] = useState(initialEmptyForm.destinationCity);
  const [departureDate, setDepartureDate] = useState(initialEmptyForm.departureDate);
  const [departureTime, setDepartureTime] = useState(initialEmptyForm.departureTime);
  const [pricePerSeat, setPricePerSeat] = useState(initialEmptyForm.pricePerSeat);
  const [departureLocation, setDepartureLocation] = useState(initialEmptyForm.departureLocation);
  const [description, setDescription] = useState(initialEmptyForm.description);
  const [additionalInfo, setAdditionalInfo] = useState(initialEmptyForm.additionalInfo);
  const [formError, setFormError] = useState<string | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    onChatTargetChange?.(activeChatId);
  }, [activeChatId, onChatTargetChange]);

  const myTrips = useMemo(
    () =>
      trips
        .filter((t) => t.driverId === user.uid)
        .sort((a, b) => a.departureTimestamp - b.departureTimestamp),
    [trips, user.uid]
  );

  const driverTripSections = useMemo(
    () => groupDriverScheduledTripsIntoSections(myTrips, nowMs),
    [myTrips, nowMs]
  );

  const activeTripsCount = useMemo(
    () => countDriverActiveScheduledTrips(myTrips, user.uid, nowMs),
    [myTrips, user.uid, nowMs]
  );

  const atTripLimit =
    !editingTrip && activeTripsCount >= MAX_DRIVER_ACTIVE_SCHEDULED_TRIPS;

  const unreadChatsTotal = useMemo(
    () =>
      chats
        .filter((c) => c.driverId === user.uid)
        .reduce((acc, c) => acc + (c.unreadByDriver || 0), 0),
    [chats, user.uid]
  );

  // Deep-link from header notification bell or push click
  useEffect(() => {
    if (!focusSignal) return;
    setActionError(null);
    if (focusSignal.chatId) {
      setSubTab('trips');
      const targetChat = chats.find(
        (c) => c.id === focusSignal.chatId && c.driverId === user.uid
      );
      if (targetChat) {
        setSelectedTripId(targetChat.tripId);
        setActiveChatId(targetChat.id);
      } else {
        setActiveChatId(null);
        setActionError(
          'Esta conversa ou viagem agendada já foi encerrada ou removida após 24 horas.'
        );
      }
      onConsumeFocusSignal?.();
      return;
    }
    if (focusSignal.tripId) {
      setSubTab('trips');
      const targetTrip = myTrips.find((t) => t.id === focusSignal.tripId);
      if (targetTrip) {
        setSelectedTripId(targetTrip.id);
      } else {
        setSelectedTripId(null);
        setActionError(
          'Esta viagem agendada já foi encerrada ou removida após 24 horas.'
        );
      }
    }
    onConsumeFocusSignal?.();
  }, [focusSignal?.seq]);

  const todayStr = toLocalDateInputValue(nowMs);
  const maxDateStr = toLocalDateInputValue(nowMs + MAX_SCHEDULE_HORIZON_MS);

  const resetForm = () => {
    const empty = createEmptyScheduledTripFormValues();
    setEditingTrip(null);
    setVehicleType(empty.vehicleType);
    setConfiguredSeatStatuses({});
    setSeatsConfirmed(false);
    setOriginCity(empty.originCity);
    setDestinationCity(empty.destinationCity);
    setDepartureDate(empty.departureDate);
    setDepartureTime(empty.departureTime);
    setPricePerSeat(empty.pricePerSeat);
    setDepartureLocation(empty.departureLocation);
    setDescription(empty.description);
    setAdditionalInfo(empty.additionalInfo);
    setFormError(null);
  };

  const openEditTrip = (trip: ScheduledTrip) => {
    const resolvedType: 'car' | 'van' = trip.vehicleType === 'van' ? 'van' : 'car';
    setEditingTrip(trip);
    setVehicleType(resolvedType);
    setConfiguredSeatStatuses(resolveTripSeatStatuses(trip));
    setSeatsConfirmed(true);
    setOriginCity(trip.originCity);
    setDestinationCity(trip.destinationCity);
    setDepartureDate(trip.departureDate);
    setDepartureTime(trip.departureTime);
    setPricePerSeat(String(trip.pricePerSeat));
    setDepartureLocation(trip.departureLocation);
    setDescription(trip.description || '');
    setAdditionalInfo(trip.additionalInfo || '');
    setFormError(null);
    setSubTab('create');
  };

  const handleSelectVehicleType = (nextType: 'car' | 'van') => {
    if (editingTrip) return;
    const cap = getVehicleSeatCapacity(nextType);
    setVehicleType(nextType);
    setConfiguredSeatStatuses(createConfiguredSeatStatuses(cap, []));
    setSeatsConfirmed(false);
    setFormError(null);
  };

  const handleTogglePrePublishSeat = (seatNumber: number) => {
    if (editingTrip || !vehicleType) return;
    const cap = getVehicleSeatCapacity(vehicleType);
    if (seatNumber < 1 || seatNumber > cap) return;
    setConfiguredSeatStatuses((prev) => {
      const current = prev[String(seatNumber)] || 'available';
      const next: SeatStatus = current === 'blocked' ? 'available' : 'blocked';
      return {
        ...prev,
        [String(seatNumber)]: next,
      };
    });
    setSeatsConfirmed(false);
    setFormError(null);
  };

  const selectedVehicleCapacity = vehicleType ? getVehicleSeatCapacity(vehicleType) : 0;
  const seatConfigSummary = useMemo(() => {
    if (!vehicleType || selectedVehicleCapacity <= 0) return null;
    return summarizeSeatStatuses(configuredSeatStatuses, selectedVehicleCapacity);
  }, [vehicleType, selectedVehicleCapacity, configuredSeatStatuses]);

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formBusy) return;
    setFormError(null);
    setActionFeedback(null);

    if (!editingTrip && !vehicleType) {
      setFormError('Selecione o tipo de veículo (Carro de passeio ou Van) antes de publicar.');
      return;
    }

    const activeType: 'car' | 'van' = editingTrip
      ? editingTrip.vehicleType === 'van'
        ? 'van'
        : 'car'
      : (vehicleType as 'car' | 'van');
    const resolvedTotalSeats = editingTrip
      ? editingTrip.totalSeats
      : getVehicleSeatCapacity(activeType);
    const resolvedAvailableSeats = editingTrip
      ? editingTrip.availableSeats
      : seatConfigSummary?.availableCount ?? 0;

    const parsedPrice = pricePerSeat.trim() ? Number(pricePerSeat.replace(',', '.')) : NaN;
    const bookedSeats = editingTrip
      ? (() => {
          const sum = summarizeSeatStatuses(
            resolveTripSeatStatuses(editingTrip),
            editingTrip.totalSeats
          );
          return sum.reservedCount + sum.validatedCount;
        })()
      : 0;

    const validation = validateScheduledTripInput({
      driverId: user.uid,
      existingDriverTrips: myTrips,
      editingTripId: editingTrip?.id,
      alreadyBookedSeats: bookedSeats,
      originCity,
      destinationCity,
      departureDate,
      departureTime,
      totalSeats: resolvedTotalSeats,
      availableSeats: editingTrip ? undefined : resolvedAvailableSeats,
      pricePerSeat: parsedPrice,
      departureLocation,
      vehicleType: activeType,
      requireVehicleSelection: !editingTrip,
    });

    if (!validation.valid) {
      setFormError(validation.error || 'Revise os campos da viagem agendada.');
      return;
    }

    if (!editingTrip && !seatsConfirmed) {
      setFormError(
        'Clique em "CONFIRMAR ASSENTOS DISPONÍVEIS" para validar os lugares da viagem antes de publicar.'
      );
      return;
    }

    setFormBusy(true);
    try {
      if (editingTrip) {
        await onUpdateTrip({
          tripId: editingTrip.id,
          originCity: originCity.trim(),
          destinationCity: destinationCity.trim(),
          departureDate: departureDate.trim(),
          departureTime: departureTime.trim(),
          departureLocation: departureLocation.trim(),
          pricePerSeat: parsedPrice,
          totalSeats: editingTrip.totalSeats,
          description: description.trim() || undefined,
          additionalInfo: additionalInfo.trim() || undefined,
        });
        setActionFeedback('Viagem agendada atualizada com sucesso.');
        setSelectedTripId(editingTrip.id);
      } else {
        const created = await onCreateTrip({
          vehicleType: activeType,
          originCity: originCity.trim(),
          destinationCity: destinationCity.trim(),
          departureDate: departureDate.trim(),
          departureTime: departureTime.trim(),
          departureLocation: departureLocation.trim(),
          pricePerSeat: parsedPrice,
          totalSeats: resolvedTotalSeats,
          blockedSeatNumbers: seatConfigSummary?.blockedSeatNumbers || [],
          seatStatuses: configuredSeatStatuses,
          description: description.trim() || undefined,
          additionalInfo: additionalInfo.trim() || undefined,
        });
        setActionFeedback(
          `Viagem ${created.originCity} → ${created.destinationCity} publicada com ${created.availableSeats} ${created.availableSeats === 1 ? 'vaga disponível' : 'vagas disponíveis'}!`
        );
        setSelectedTripId(created.id);
      }
      resetForm();
      setSubTab('trips');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Não foi possível salvar a viagem agendada.'
      );
    } finally {
      setFormBusy(false);
    }
  };

  const handleConfirmCancelTrip = async () => {
    if (!cancellingTrip || cancelBusy) return;
    const targetTrip = cancellingTrip;
    setCancelError(null);
    setActionError(null);
    setCancelBusy(true);
    try {
      await onCancelTrip(targetTrip, cancelReason);
      const currentChat = chats.find((c) => c.id === activeChatId);
      if (currentChat && currentChat.tripId === targetTrip.id) {
        setActiveChatId(null);
      }
      setCancellingTrip(null);
      setActionFeedback(
        'Viagem cancelada. Todos os passageiros com vaga reservada foram notificados.'
      );
    } catch (err) {
      const msg = formatScheduledActionErrorBR(err, 'cancel_trip');
      console.error('[DriverScheduledView] cancel_trip failed:', { tripId: targetTrip.id, message: msg, err });
      setCancelError(msg);
    } finally {
      setCancelBusy(false);
    }
  };

  const selectedTrip = useMemo(
    () => myTrips.find((t) => t.id === selectedTripId) || null,
    [myTrips, selectedTripId]
  );

  useEffect(() => {
    setInspectedSeatNumber(null);
    setQrScannerOpen(false);
  }, [selectedTripId]);

  const selectedTripBookings = useMemo(() => {
    if (!selectedTrip || selectedTrip.driverId !== user.uid) return [];
    return filterVisibleBookingsForDriver(bookings, user.uid, selectedTrip.id);
  }, [bookings, user.uid, selectedTrip]);

  const selectedTripTickets = useMemo(() => {
    if (!selectedTrip || selectedTrip.driverId !== user.uid) return [];
    return tickets
      .filter((t) => t.tripId === selectedTrip.id && t.driverId === user.uid)
      .sort((a, b) => a.seatNumber - b.seatNumber);
  }, [tickets, selectedTrip, user.uid]);

  const selectedTripBoardingReport = useMemo(() => {
    if (!selectedTrip || selectedTrip.driverId !== user.uid) return null;
    return buildScheduledBoardingReport({
      trip: selectedTrip,
      bookings: selectedTripBookings,
      tickets: selectedTripTickets,
      nowMs,
    });
  }, [selectedTrip, selectedTripBookings, selectedTripTickets, user.uid, nowMs]);

  const handleConfirmFinalizeTrip = async () => {
    if (!pendingFinalizeTrip || finalizeBusy) return;
    const targetTrip = pendingFinalizeTrip;
    setActionError(null);
    setActionFeedback(null);
    setFinalizeBusy(true);
    try {
      await onCompleteTrip(targetTrip);
      setPendingFinalizeTrip(null);
      setActionFeedback(
        'Viagem finalizada com sucesso! As reservas e passagens digitais foram concluídas.'
      );
    } catch (err) {
      const msg = formatScheduledActionErrorBR(err, 'complete_trip');
      console.error('[DriverScheduledView] complete_trip failed:', {
        tripId: targetTrip.id,
        message: msg,
        err,
      });
      setActionError(msg);
      setPendingFinalizeTrip(null);
    } finally {
      setFinalizeBusy(false);
    }
  };

  const handleValidateSingleTicket = async (trip: ScheduledTrip, ticketId: string) => {
    if (!onValidateTicket || validatingTicketId) return;
    setActionError(null);
    setActionFeedback(null);
    setValidatingTicketId(ticketId);
    try {
      const res = await onValidateTicket({ trip, ticketId });
      setActionFeedback(
        `Passagem ${res.ticket.ticketNumber} (Assento ${res.ticket.seatNumber} · ${res.ticket.passengerName}) validada!`
      );
    } catch (err) {
      setActionError(formatScheduledActionErrorBR(err, 'validate_ticket'));
    } finally {
      setValidatingTicketId(null);
    }
  };

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId && c.driverId === user.uid) || null,
    [chats, activeChatId, user.uid]
  );

  return (
    <div className="space-y-5" data-testid="driver-scheduled-view">
      {/* Header & Sub-tabs */}
      <section className="pm-card border rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-lg sm:text-xl font-bold">
              Viagens Agendadas
            </h1>
            <span
              data-testid="driver-scheduled-active-counter"
              className={`text-xs font-bold tabular-nums px-2 py-0.5 rounded-md ${
                activeTripsCount >= MAX_DRIVER_ACTIVE_SCHEDULED_TRIPS
                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                  : 'bg-[#2563EB]/12 text-[#2563EB] dark:text-blue-400'
              }`}
            >
              {activeTripsCount}/{MAX_DRIVER_ACTIVE_SCHEDULED_TRIPS} ativas
            </span>
          </div>
          <p className="text-xs sm:text-sm pm-text-muted mt-0.5">
            Publique viagens intermunicipais futuras (até 7 dias), gerencie reservas e converse individualmente com cada passageiro.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Seções de agendamentos do motorista"
          className="flex items-center gap-1.5 p-1 pm-muted-well border rounded-xl shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'trips'}
            data-testid="driver-scheduled-tab-trips"
            onClick={() => {
              setEditingTrip(null);
              setSubTab('trips');
            }}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'trips'
                ? 'bg-[#2563EB] text-white shadow-xs'
                : 'pm-text-muted hover:text-[var(--pm-text)]'
            }`}
          >
            <ListChecks className="w-3.5 h-3.5" />
            <span>Minhas viagens ({myTrips.length})</span>
            {unreadChatsTotal > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {unreadChatsTotal}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'create'}
            data-testid="driver-scheduled-tab-create"
            onClick={() => {
              resetForm();
              setSubTab('create');
            }}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'create'
                ? 'bg-[#2563EB] text-white shadow-xs'
                : 'pm-text-muted hover:text-[var(--pm-text)]'
            }`}
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            <span>+ CRIAR VIAGEM</span>
          </button>
        </div>
      </section>

      {actionFeedback && (
        <div
          role="status"
          data-testid="driver-scheduled-feedback"
          className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs sm:text-sm text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-3"
        >
          <span className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {actionFeedback}
          </span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            aria-label="Fechar mensagem"
            className="p-1 rounded-lg hover:bg-emerald-500/15"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          data-testid="driver-scheduled-action-error"
          className="p-4 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs sm:text-sm text-red-600 dark:text-red-300 flex items-center justify-between gap-3"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {actionError}
          </span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Fechar erro"
            className="p-1 rounded-lg hover:bg-red-500/15"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* SUBTAB: CREATE / EDIT FORM */}
      {subTab === 'create' && (
        <section className="pm-card border rounded-2xl p-5 sm:p-6 max-w-3xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold">
                {editingTrip ? 'Editar viagem agendada' : 'Publicar nova viagem agendada'}
              </h2>
              <p className="text-xs pm-text-muted mt-0.5">
                Campos obrigatórios identificados com asterisco * · Máximo de {MAX_DRIVER_ACTIVE_SCHEDULED_TRIPS} viagens ativas simultâneas.
              </p>
            </div>
          </div>

          {atTripLimit && (
            <div
              role="alert"
              data-testid="driver-scheduled-limit-banner"
              className="p-4 rounded-xl bg-amber-500/15 border border-amber-500/35 text-xs sm:text-sm text-amber-800 dark:text-amber-200 flex items-start gap-2.5"
            >
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">
                  Limite de {MAX_DRIVER_ACTIVE_SCHEDULED_TRIPS} viagens agendadas simultâneas atingido
                </p>
                <p className="mt-0.5 opacity-90">
                  Você precisa encerrar, cancelar ou aguardar a conclusão de uma viagem existente antes de publicar outra.
                </p>
              </div>
            </div>
          )}

          {formError && (
            <div
              role="alert"
              data-testid="driver-scheduled-form-error"
              className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs sm:text-sm text-red-600 dark:text-red-300"
            >
              {formError}
            </div>
          )}

          <datalist id="piramobi-driver-sch-cities">
            {CITY_SUGGESTIONS.map((city) => (
              <option key={city} value={city} />
            ))}
          </datalist>

          <form onSubmit={handleSubmitForm} noValidate autoComplete="off" className="space-y-5">
            {/* TIPO DE VEÍCULO (Mandatory manual selector, starts unselected on create) */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="block text-xs font-bold uppercase tracking-wide pm-text-muted">
                  TIPO DE VEÍCULO *
                </span>
                {editingTrip && (
                  <span className="text-[11px] pm-text-muted">
                    Veículo fixo após publicação ({VEHICLE_CATEGORY_LABELS[editingTrip.vehicleType]})
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={Boolean(editingTrip)}
                  data-testid="driver-sch-vehicle-car"
                  aria-pressed={vehicleType === 'car'}
                  onClick={() => handleSelectVehicleType('car')}
                  className={`p-4 rounded-2xl border-2 text-left flex items-center gap-3.5 transition-all disabled:opacity-70 ${
                    vehicleType === 'car'
                      ? 'border-[#2563EB] bg-[#2563EB]/10 shadow-xs'
                      : 'pm-subcard border-[var(--pm-border)] hover:border-[#2563EB]/50'
                  }`}
                >
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                      vehicleType === 'car'
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-[#2563EB]/12 text-[#2563EB] dark:text-blue-400'
                    }`}
                  >
                    <Car className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-bold text-[var(--pm-text)]">
                      CARRO DE PASSEIO
                    </p>
                    <p className="text-xs pm-text-muted mt-0.5">
                      Capacidade máxima: 4 passageiros (assentos 1 a 4)
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={Boolean(editingTrip)}
                  data-testid="driver-sch-vehicle-van"
                  aria-pressed={vehicleType === 'van'}
                  onClick={() => handleSelectVehicleType('van')}
                  className={`p-4 rounded-2xl border-2 text-left flex items-center gap-3.5 transition-all disabled:opacity-70 ${
                    vehicleType === 'van'
                      ? 'border-[#2563EB] bg-[#2563EB]/10 shadow-xs'
                      : 'pm-subcard border-[var(--pm-border)] hover:border-[#2563EB]/50'
                  }`}
                >
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                      vehicleType === 'van'
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    <Bus className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-bold text-[var(--pm-text)]">
                      VAN
                    </p>
                    <p className="text-xs pm-text-muted mt-0.5">
                      Capacidade máxima: 15 passageiros (assentos 1 a 15)
                    </p>
                  </div>
                </button>
              </div>
            </div>

            {/* CONFIGURAR ASSENTOS DISPONÍVEIS PARA RESERVA */}
            {!editingTrip && vehicleType && seatConfigSummary && (
              <div
                data-testid="driver-sch-seat-configurator"
                className="p-4 rounded-2xl pm-subcard border space-y-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-xs sm:text-sm font-bold uppercase tracking-wide text-[var(--pm-text)]">
                      CONFIGURAR ASSENTOS DISPONÍVEIS PARA RESERVA
                    </h3>
                    <p className="text-xs pm-text-muted mt-0.5">
                      Toque nos assentos que já foram ocupados fora do app ou indisponíveis para bloqueá-los (cinza).
                    </p>
                  </div>
                  <span
                    data-testid="driver-sch-available-counter"
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold tabular-nums ${
                      seatConfigSummary.availableCount >= 1
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                        : 'bg-red-500/15 text-red-600 dark:text-red-300 border border-red-500/30'
                    }`}
                  >
                    {seatConfigSummary.availableCount}{' '}
                    {seatConfigSummary.availableCount === 1
                      ? 'vaga disponível'
                      : 'vagas disponíveis'}{' '}
                    para reserva
                  </span>
                </div>

                <VehicleSeatMap
                  mode="driver_config"
                  vehicleType={vehicleType}
                  totalSeats={selectedVehicleCapacity}
                  seatStatuses={configuredSeatStatuses}
                  onToggleSeat={handleTogglePrePublishSeat}
                />

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="text-xs">
                    {seatsConfirmed ? (
                      <span
                        data-testid="driver-sch-seats-confirmed-badge"
                        className="inline-flex items-center gap-1.5 font-bold text-emerald-600 dark:text-emerald-400"
                      >
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        Assentos confirmados ({seatConfigSummary.availableCount} de{' '}
                        {seatConfigSummary.totalSeats} liberados para reserva)
                      </span>
                    ) : (
                      <span className="pm-text-muted">
                        Confirme a configuração dos assentos para liberar a publicação.
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    data-testid="driver-sch-confirm-seats-btn"
                    disabled={seatConfigSummary.availableCount < 1}
                    onClick={() => {
                      if (seatConfigSummary.availableCount < 1) {
                        setFormError('Deixe pelo menos 1 assento disponível para reservas no aplicativo.');
                        return;
                      }
                      setFormError(null);
                      setSeatsConfirmed(true);
                    }}
                    className={`min-h-[42px] px-4 rounded-xl text-xs font-bold transition-colors disabled:opacity-50 ${
                      seatsConfirmed
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
                    }`}
                  >
                    {seatsConfirmed ? 'ASSENTOS CONFIRMADOS' : 'CONFIRMAR ASSENTOS DISPONÍVEIS'}
                  </button>
                </div>
              </div>
            )}

            {editingTrip && (
              <div className="p-3.5 rounded-xl pm-subcard border text-xs flex flex-wrap items-center justify-between gap-2">
                <span>
                  Capacidade do veículo:{' '}
                  <strong>
                    {editingTrip.totalSeats}{' '}
                    {editingTrip.totalSeats === 1 ? 'assento' : 'assentos'}
                  </strong>
                </span>
                <span className="font-semibold text-[#2563EB] dark:text-blue-400 tabular-nums">
                  {editingTrip.availableSeats} vagas disponíveis para reserva
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="drv-sch-origin"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Cidade de origem *
                </label>
                <input
                  id="drv-sch-origin"
                  data-testid="driver-sch-origin-input"
                  list="piramobi-driver-sch-cities"
                  type="text"
                  autoComplete="off"
                  required
                  value={originCity}
                  onChange={(e) => setOriginCity(e.target.value)}
                  placeholder="Ex: Pirapemas - MA"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="drv-sch-dest"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Cidade de destino *
                </label>
                <input
                  id="drv-sch-dest"
                  data-testid="driver-sch-dest-input"
                  list="piramobi-driver-sch-cities"
                  type="text"
                  autoComplete="off"
                  required
                  value={destinationCity}
                  onChange={(e) => setDestinationCity(e.target.value)}
                  placeholder="Ex: São Luís - MA"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="drv-sch-date"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Data da viagem (até 7 dias) *
                </label>
                <input
                  id="drv-sch-date"
                  data-testid="driver-sch-date-input"
                  type="date"
                  required
                  min={todayStr}
                  max={maxDateStr}
                  value={departureDate}
                  onChange={(e) => setDepartureDate(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="drv-sch-time"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Hora prevista de saída *
                </label>
                <input
                  id="drv-sch-time"
                  data-testid="driver-sch-time-input"
                  type="time"
                  required
                  value={departureTime}
                  onChange={(e) => setDepartureTime(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="drv-sch-price"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Valor por passageiro (R$) *
                </label>
                <input
                  id="drv-sch-price"
                  data-testid="driver-sch-price-input"
                  type="number"
                  step="0.01"
                  min={1}
                  max={5000}
                  required
                  value={pricePerSeat}
                  onChange={(e) => setPricePerSeat(e.target.value)}
                  placeholder="Ex: 55.00"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="drv-sch-location"
                className="block text-xs font-semibold pm-text-muted mb-1"
              >
                Local de partida ou ponto de encontro *
              </label>
              <input
                id="drv-sch-location"
                data-testid="driver-sch-location-input"
                type="text"
                autoComplete="off"
                required
                maxLength={240}
                value={departureLocation}
                onChange={(e) => setDepartureLocation(e.target.value)}
                placeholder="Ex: Praça da Matriz, Pirapemas"
                className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="drv-sch-desc"
                className="block text-xs font-semibold pm-text-muted mb-1"
              >
                Descrição da viagem
              </label>
              <textarea
                id="drv-sch-desc"
                data-testid="driver-sch-desc-input"
                rows={2}
                maxLength={500}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex: Viagem direta pela BR-135, veículo climatizado..."
                className="w-full p-3 rounded-xl border pm-input text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="drv-sch-info"
                className="block text-xs font-semibold pm-text-muted mb-1"
              >
                Informações adicionais (bagagem, paradas, pagamento)
              </label>
              <textarea
                id="drv-sch-info"
                rows={2}
                maxLength={500}
                value={additionalInfo}
                onChange={(e) => setAdditionalInfo(e.target.value)}
                placeholder="Ex: Aceito Pix ou dinheiro · 1 mala média por passageiro"
                className="w-full p-3 rounded-xl border pm-input text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setSubTab('trips');
                }}
                className="min-h-[46px] px-5 rounded-xl border pm-subcard text-sm font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={formBusy || atTripLimit}
                data-testid="driver-sch-submit-btn"
                className="flex-1 min-h-[46px] px-6 rounded-xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] disabled:opacity-55 transition-colors"
              >
                {formBusy
                  ? 'Salvando...'
                  : editingTrip
                    ? 'Salvar alterações da viagem'
                    : 'Publicar viagem agendada'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* SUBTAB: MINHAS VIAGENS */}
      {subTab === 'trips' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Trips Column Organized by Sections */}
          <div className="lg:col-span-6 space-y-5">
            {myTrips.length === 0 ? (
              <section className="pm-card border rounded-2xl p-8 text-center space-y-3">
                <CalendarPlus className="w-8 h-8 text-[#2563EB] mx-auto opacity-80" />
                <h2 className="font-display text-base font-bold">
                  Nenhuma viagem agendada cadastrada
                </h2>
                <p className="text-xs sm:text-sm pm-text-muted">
                  Clique em + CRIAR VIAGEM para publicar sua primeira rota intermunicipal e receber reservas de passageiros.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setSubTab('create');
                  }}
                  className="min-h-[42px] px-4 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8]"
                >
                  + Criar primeira viagem
                </button>
              </section>
            ) : (
              (
                [
                  {
                    key: 'hoje',
                    title: 'VIAGENS DE HOJE',
                    subtitle: 'Saídas programadas para hoje — prioridade de embarque',
                    items: driverTripSections.hoje,
                    highlight: true,
                    emptyText: 'Nenhuma viagem publicada aguardando saída para hoje.',
                  },
                  {
                    key: 'emAndamento',
                    title: 'EM ANDAMENTO',
                    subtitle: 'Reservas encerradas — finalize ao concluir o percurso',
                    items: driverTripSections.emAndamento,
                    highlight: true,
                    emptyText: null,
                  },
                  {
                    key: 'proximas',
                    title: 'PRÓXIMAS VIAGENS',
                    subtitle: 'Viagens futuras em ordem cronológica',
                    items: driverTripSections.proximas,
                    highlight: false,
                    emptyText: null,
                  },
                  {
                    key: 'finalizadas',
                    title: 'FINALIZADAS',
                    subtitle: 'Viagens concluídas pelo motorista',
                    items: driverTripSections.finalizadas,
                    highlight: false,
                    emptyText: null,
                  },
                  {
                    key: 'canceladas',
                    title: 'CANCELADAS',
                    subtitle: 'Viagens canceladas',
                    items: driverTripSections.canceladas,
                    highlight: false,
                    emptyText: null,
                  },
                  ...(driverTripSections.expiradas.length > 0
                    ? [
                        {
                          key: 'expiradas',
                          title: 'ENCERRADAS (ANTERIORES)',
                          subtitle: 'Registros anteriores',
                          items: driverTripSections.expiradas,
                          highlight: false,
                          emptyText: null,
                        },
                      ]
                    : []),
                ] as const
              )
                .filter((section) => section.key === 'hoje' || section.items.length > 0)
                .map((section) => (
                  <div
                    key={section.key}
                    data-testid={`driver-sch-section-${section.key}`}
                    className="space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 px-1">
                      <div>
                        <h2 className="font-display text-xs sm:text-sm font-extrabold uppercase tracking-wide flex items-center gap-2 text-[var(--pm-text)]">
                          <span>{section.title}</span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${
                              section.highlight
                                ? 'bg-[#2563EB] text-white'
                                : 'pm-muted-well pm-text-muted border'
                            }`}
                          >
                            {section.items.length}
                          </span>
                        </h2>
                        <p className="text-[11px] pm-text-muted">{section.subtitle}</p>
                      </div>
                    </div>

                    {section.items.length === 0 && section.emptyText ? (
                      <div className="pm-card border rounded-2xl p-4 text-xs pm-text-muted">
                        {section.emptyText}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {section.items.map((trip) => {
                          const effectiveStatus = resolveEffectiveScheduledTripStatus(trip, nowMs);
                          const displayBadge = getScheduledTripDisplayBadge(trip, nowMs);
                          const dayLabel = getScheduledTripRelativeDayLabel(
                            trip.departureDate,
                            nowMs
                          );
                          const canFinalize = canDriverFinalizeScheduledTrip(
                            trip,
                            user.uid,
                            nowMs
                          );
                          const tripBookings = filterVisibleBookingsForDriver(
                            bookings,
                            user.uid,
                            trip.id
                          );
                          const confirmedCount = tripBookings.filter(
                            (b) => b.status === 'confirmed' || b.status === 'completed'
                          ).length;
                          const tripUnread = chats
                            .filter((c) => c.tripId === trip.id && c.driverId === user.uid)
                            .reduce((sum, c) => sum + (c.unreadByDriver || 0), 0);
                          const isSelected = selectedTrip?.id === trip.id;

                          return (
                            <article
                              key={trip.id}
                              data-testid={`driver-sch-trip-card-${trip.id}`}
                              className={`pm-card border rounded-2xl p-4 sm:p-5 space-y-3 transition-colors ${
                                isSelected
                                  ? 'ring-2 ring-[#2563EB]/45 border-[#2563EB]/40'
                                  : section.key === 'hoje' || section.key === 'emAndamento'
                                    ? 'border-[#2563EB]/35'
                                    : ''
                              }`}
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                    <span
                                      data-testid={`driver-sch-trip-badge-${trip.id}`}
                                      className={`px-2 py-0.5 rounded-md font-bold text-[11px] ${
                                        effectiveStatus === 'cancelled' ||
                                        effectiveStatus === 'expired'
                                          ? 'bg-red-500/15 text-red-600 dark:text-red-300'
                                          : effectiveStatus === 'completed'
                                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                            : effectiveStatus === 'in_progress'
                                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                              : effectiveStatus === 'reservations_closed'
                                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                                : 'bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-300'
                                      }`}
                                    >
                                      {displayBadge.primaryLabel}
                                    </span>
                                    {displayBadge.primaryLabel === 'EM ANDAMENTO' && (
                                      <span className="px-2 py-0.5 rounded-md bg-slate-500/15 text-slate-600 dark:text-slate-300 font-semibold text-[10px]">
                                        RESERVAS ENCERRADAS
                                      </span>
                                    )}
                                    {(dayLabel === 'HOJE' || dayLabel === 'AMANHÃ') &&
                                      !displayBadge.isTerminal && (
                                        <span className="px-1.5 py-0.5 rounded-md bg-[#2563EB]/12 text-[#2563EB] dark:text-blue-300 font-bold text-[10px]">
                                          {dayLabel}
                                        </span>
                                      )}
                                    <span aria-hidden="true" className="pm-text-muted">·</span>
                                    <span className="pm-text-muted tabular-nums">
                                      {formatScheduledDateBR(trip.departureDate)} às{' '}
                                      {trip.departureTime}
                                    </span>
                                  </div>
                                  <h3 className="font-display text-base font-bold mt-1 flex flex-wrap items-center gap-1.5">
                                    <span>{trip.originCity}</span>
                                    <ArrowRight className="w-4 h-4 text-[#2563EB] shrink-0" />
                                    <span>{trip.destinationCity}</span>
                                  </h3>
                                </div>
                                <p className="font-mono text-base font-bold tabular-nums shrink-0">
                                  {formatBRL(trip.pricePerSeat)}
                                </p>
                              </div>

                              <div className="flex flex-wrap items-center gap-2.5 text-xs pm-text-muted">
                                <span className="font-semibold text-[var(--pm-text)]">
                                  {VEHICLE_CATEGORY_LABELS[trip.vehicleType]}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="flex items-center gap-1 tabular-nums font-semibold text-[var(--pm-text)]">
                                  <Users className="w-3.5 h-3.5 text-[#2563EB]" />
                                  {trip.availableSeats}{' '}
                                  {trip.availableSeats === 1
                                    ? 'vaga disponível'
                                    : 'vagas disponíveis'}{' '}
                                  ({confirmedCount} reservada(s))
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{trip.departureLocation}</span>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  data-testid={`driver-sch-manage-btn-${trip.id}`}
                                  onClick={() => setSelectedTripId(trip.id)}
                                  className="min-h-[40px] px-3.5 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] inline-flex items-center gap-1.5"
                                >
                                  <Users className="w-3.5 h-3.5" />
                                  <span>Gerenciar passageiros ({confirmedCount})</span>
                                  {tripUnread > 0 && (
                                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-white text-[#2563EB] text-[10px] font-bold flex items-center justify-center tabular-nums">
                                      {tripUnread}
                                    </span>
                                  )}
                                </button>

                                {canFinalize && (
                                  <button
                                    type="button"
                                    data-testid={`driver-sch-card-finalize-btn-${trip.id}`}
                                    onClick={() => setPendingFinalizeTrip(trip)}
                                    className="min-h-[40px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 inline-flex items-center gap-1"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>FINALIZAR VIAGEM</span>
                                  </button>
                                )}

                                {(effectiveStatus === 'available' ||
                                  effectiveStatus === 'partially_reserved' ||
                                  effectiveStatus === 'full') &&
                                  !isScheduledTripReservationsClosed(trip, nowMs) && (
                                    <button
                                      type="button"
                                      onClick={() => openEditTrip(trip)}
                                      className="min-h-[40px] px-3 rounded-xl border pm-subcard text-xs font-semibold inline-flex items-center gap-1"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                      <span>Editar</span>
                                    </button>
                                  )}

                                {isScheduledTripActiveStatus(effectiveStatus) && (
                                  <button
                                    type="button"
                                    data-testid={`driver-sch-cancel-trip-btn-${trip.id}`}
                                    onClick={() => {
                                      setCancelError(null);
                                      setCancelReason(SCHEDULED_TRIP_CANCEL_REASONS[0]);
                                      setCancellingTrip(trip);
                                    }}
                                    className="min-h-[40px] px-3 rounded-xl border border-red-500/35 bg-red-500/10 text-red-600 dark:text-red-300 text-xs font-semibold inline-flex items-center gap-1"
                                  >
                                    <XCircle className="w-3.5 h-3.5" />
                                    <span>Cancelar</span>
                                  </button>
                                )}
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))
            )}
          </div>

          {/* Trip Management, Boarding Report & Private Passengers List */}
          <div className="lg:col-span-6">
            {!selectedTrip ? (
              <section className="pm-card border rounded-2xl p-6 text-center space-y-2">
                <Users className="w-7 h-7 text-[#2563EB] mx-auto opacity-80" />
                <h2 className="font-display text-sm font-bold">
                  Selecione uma viagem para gerenciar
                </h2>
                <p className="text-xs pm-text-muted">
                  Clique em Gerenciar passageiros em qualquer viagem à esquerda para ver o relatório de embarques, endereços e abrir chats individuais.
                </p>
              </section>
            ) : (() => {
              const effStatus = resolveEffectiveScheduledTripStatus(selectedTrip, nowMs);
              const detailBadge = getScheduledTripDisplayBadge(selectedTrip, nowMs);
              const canFinalizeDetail = canDriverFinalizeScheduledTrip(
                selectedTrip,
                user.uid,
                nowMs
              );
              const reservationsClosed = isScheduledTripReservationsClosed(selectedTrip, nowMs);
              return (
                <section
                  data-testid="driver-sch-trip-detail-panel"
                  className="pm-card border rounded-2xl p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3 border-b pm-divider pb-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-bold text-[#2563EB] dark:text-blue-400">
                          {detailBadge.primaryLabel}
                        </span>
                        {detailBadge.primaryLabel === 'EM ANDAMENTO' && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold text-[10px]">
                            RESERVAS ENCERRADAS
                          </span>
                        )}
                        <span aria-hidden="true" className="pm-text-muted">·</span>
                        <span className="pm-text-muted tabular-nums">
                          {formatScheduledDateBR(selectedTrip.departureDate)} às{' '}
                          {selectedTrip.departureTime}
                        </span>
                      </div>
                      <h2 className="font-display text-lg font-bold mt-0.5">
                        {selectedTrip.originCity} → {selectedTrip.destinationCity}
                      </h2>
                      <p className="text-xs pm-text-muted mt-0.5 flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                        <span>{selectedTrip.departureLocation}</span>
                      </p>
                    </div>
                    <span className="font-mono text-base font-bold tabular-nums">
                      {formatBRL(selectedTrip.pricePerSeat)}/vaga
                    </span>
                  </div>

                  {/* Lifecycle & Boarding Report Controls */}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      data-testid="driver-sch-boarding-report-btn"
                      onClick={() => {
                        setBoardingReportOpen((prev) => !prev);
                      }}
                      className={`min-h-[42px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                        boardingReportOpen
                          ? 'bg-[#1D4ED8] text-white'
                          : 'bg-[#2563EB]/12 text-[#2563EB] dark:text-blue-300 border border-[#2563EB]/30 hover:bg-[#2563EB]/20'
                      }`}
                    >
                      <ClipboardList className="w-4 h-4" />
                      <span>LISTA DE PASSAGEIROS E EMBARQUES</span>
                    </button>

                    {(effStatus === 'available' ||
                      effStatus === 'partially_reserved' ||
                      effStatus === 'full') &&
                      !reservationsClosed && (
                        <button
                          type="button"
                          disabled={lifecycleBusyId === selectedTrip.id}
                          data-testid="driver-sch-start-trip-btn"
                          onClick={async () => {
                            if (lifecycleBusyId) return;
                            setActionError(null);
                            setLifecycleBusyId(selectedTrip.id);
                            try {
                              await onStartTrip(selectedTrip);
                              setActionFeedback(
                                'Viagem iniciada! Reservas encerradas e passageiros notificados.'
                              );
                            } catch (err) {
                              const msg = formatScheduledActionErrorBR(err, 'start_trip');
                              console.error('[DriverScheduledView] start_trip failed:', {
                                tripId: selectedTrip.id,
                                message: msg,
                                err,
                              });
                              setActionError(msg);
                            } finally {
                              setLifecycleBusyId(null);
                            }
                          }}
                          className="min-h-[42px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-60 inline-flex items-center gap-1.5"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>
                            {lifecycleBusyId === selectedTrip.id ? 'Atualizando...' : 'Iniciar viagem'}
                          </span>
                        </button>
                      )}

                    {canFinalizeDetail && (
                      <button
                        type="button"
                        disabled={finalizeBusy}
                        data-testid="driver-sch-complete-trip-btn"
                        onClick={() => setPendingFinalizeTrip(selectedTrip)}
                        className="min-h-[42px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-60 inline-flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>FINALIZAR VIAGEM</span>
                      </button>
                    )}

                    {isScheduledTripActiveStatus(effStatus) && (
                      <button
                        type="button"
                        disabled={lifecycleBusyId === selectedTrip.id}
                        data-testid="driver-sch-detail-cancel-trip-btn"
                        onClick={() => {
                          setCancelError(null);
                          setCancelReason(SCHEDULED_TRIP_CANCEL_REASONS[0]);
                          setCancellingTrip(selectedTrip);
                        }}
                        className="min-h-[42px] px-4 rounded-xl border border-red-500/35 bg-red-500/10 text-red-600 dark:text-red-300 text-xs font-semibold disabled:opacity-50 inline-flex items-center gap-1.5"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Cancelar viagem</span>
                      </button>
                    )}
                  </div>

                  {/* Driver-Only Boarding Report Panel */}
                  {boardingReportOpen && selectedTripBoardingReport && (
                    <section
                      id="driver-boarding-report-section"
                      data-testid="driver-boarding-report-panel"
                      className="p-4 rounded-2xl bg-[#EFF6FF]/60 dark:bg-[#0B1426] border border-[#2563EB]/30 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b pm-divider pb-3">
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wide text-[#2563EB] dark:text-blue-400">
                            {selectedTripBoardingReport.reportTitle}
                          </p>
                          <p className="text-xs font-semibold text-[var(--pm-text)] mt-0.5">
                            {selectedTripBoardingReport.vehicleTypeLabel} ·{' '}
                            {selectedTripBoardingReport.vehicleModel} · Placa{' '}
                            {selectedTripBoardingReport.vehiclePlate}
                          </p>
                          <p className="text-[11px] pm-text-muted mt-0.5 flex items-center gap-1">
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>
                              Gerado em {selectedTripBoardingReport.generatedAtBR} (
                              {selectedTripBoardingReport.timezoneLabel})
                            </span>
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={reportExportBusy !== null}
                            data-testid="driver-report-pdf-btn"
                            onClick={async () => {
                              setReportExportBusy('pdf');
                              setActionError(null);
                              try {
                                await downloadScheduledBoardingReportPdf(
                                  selectedTripBoardingReport
                                );
                                setActionFeedback(
                                  'PDF da Lista de Passageiros e Embarques baixado com sucesso!'
                                );
                              } catch (err) {
                                setActionError(
                                  err instanceof Error
                                    ? err.message
                                    : 'Não foi possível gerar o PDF do relatório.'
                                );
                              } finally {
                                setReportExportBusy(null);
                              }
                            }}
                            className="min-h-[38px] px-3 rounded-xl bg-[#2563EB] text-white text-xs font-bold hover:bg-[#1D4ED8] disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>{reportExportBusy === 'pdf' ? 'Gerando...' : 'BAIXAR PDF'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={reportExportBusy !== null}
                            data-testid="driver-report-image-btn"
                            onClick={async () => {
                              setReportExportBusy('image');
                              setActionError(null);
                              try {
                                await downloadScheduledBoardingReportImage(
                                  selectedTripBoardingReport
                                );
                                setActionFeedback(
                                  'Imagem PNG da Lista de Passageiros salva com sucesso!'
                                );
                              } catch (err) {
                                setActionError(
                                  err instanceof Error
                                    ? err.message
                                    : 'Não foi possível salvar a imagem do relatório.'
                                );
                              } finally {
                                setReportExportBusy(null);
                              }
                            }}
                            className="min-h-[38px] px-3 rounded-xl border pm-subcard text-xs font-semibold hover:opacity-90 disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <ImageDown className="w-3.5 h-3.5 text-[#2563EB]" />
                            <span>
                              {reportExportBusy === 'image' ? 'Salvando...' : 'SALVAR IMAGEM'}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={reportExportBusy !== null}
                            data-testid="driver-report-share-btn"
                            onClick={async () => {
                              setReportExportBusy('share');
                              setActionError(null);
                              try {
                                const res = await shareScheduledBoardingReport(
                                  selectedTripBoardingReport
                                );
                                setActionFeedback(res.message);
                              } catch (err) {
                                setActionError(
                                  err instanceof Error
                                    ? err.message
                                    : 'Não foi possível compartilhar o relatório.'
                                );
                              } finally {
                                setReportExportBusy(null);
                              }
                            }}
                            className="min-h-[38px] px-3 rounded-xl border pm-subcard text-xs font-semibold hover:opacity-90 disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Share2 className="w-3.5 h-3.5 text-emerald-500" />
                            <span>
                              {reportExportBusy === 'share' ? 'Preparando...' : 'COMPARTILHAR'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {selectedTripBoardingReport.stops.length === 0 ? (
                        <p className="text-xs pm-text-muted text-center py-3">
                          Nenhum passageiro confirmado para listar embarques ainda.
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {selectedTripBoardingReport.stops.map((stop) => (
                            <div
                              key={stop.stopCode}
                              data-testid={`driver-report-stop-${stop.stopIndex}`}
                              className="rounded-xl border border-[var(--pm-border)] bg-[var(--pm-surface)] p-3.5 space-y-2.5"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#2563EB] dark:text-blue-400">
                                    {stop.stopCode} · {stop.passengerCount}{' '}
                                    {stop.passengerCount === 1 ? 'passageiro' : 'passageiros'} ·{' '}
                                    {stop.seatCount}{' '}
                                    {stop.seatCount === 1 ? 'assento' : 'assentos'}
                                  </p>
                                  <p className="text-xs sm:text-sm font-bold text-[var(--pm-text)] mt-0.5">
                                    {stop.pickupAddress}
                                  </p>
                                  {stop.neighborhood && (
                                    <p className="text-[11px] font-semibold text-[#2563EB] dark:text-blue-300">
                                      Bairro identificado: {stop.neighborhood}
                                    </p>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                  <a
                                    href={stop.googleMapsUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="min-h-[32px] px-2.5 rounded-lg border pm-subcard text-[11px] font-semibold inline-flex items-center gap-1 hover:border-[#2563EB]"
                                  >
                                    <Navigation className="w-3 h-3 text-[#2563EB]" />
                                    <span>Maps</span>
                                    <ExternalLink className="w-2.5 h-2.5 opacity-70" />
                                  </a>
                                  <a
                                    href={stop.wazeUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="min-h-[32px] px-2.5 rounded-lg border pm-subcard text-[11px] font-semibold inline-flex items-center gap-1 hover:border-[#2563EB]"
                                  >
                                    <span>Waze</span>
                                    <ExternalLink className="w-2.5 h-2.5 opacity-70" />
                                  </a>
                                </div>
                              </div>

                              <div className="space-y-2 border-t pm-divider pt-2">
                                {stop.passengers.map((pax) => (
                                  <div
                                    key={pax.bookingId}
                                    className="p-2.5 rounded-lg pm-subcard border text-xs space-y-1"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <p className="font-bold text-[var(--pm-text)]">
                                        {pax.sequenceNumber}. {pax.passengerName}
                                      </p>
                                      <span
                                        className={`font-semibold text-[11px] ${
                                          pax.boardingState === 'boarded'
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : pax.boardingState === 'partial'
                                              ? 'text-amber-600 dark:text-amber-400'
                                              : 'text-[#2563EB] dark:text-blue-400'
                                        }`}
                                      >
                                        {pax.boardingStatusLabel}
                                      </span>
                                    </div>
                                    <p className="pm-text-muted">
                                      Assentos:{' '}
                                      <strong className="font-mono text-[var(--pm-text)]">
                                        {pax.seatNumbersLabel}
                                      </strong>{' '}
                                      ({pax.ticketCount}{' '}
                                      {pax.ticketCount === 1 ? 'passagem' : 'passagens'}) · Tel:{' '}
                                      <strong className="text-[var(--pm-text)]">
                                        {pax.passengerPhone}
                                      </strong>
                                    </p>
                                    {pax.pickupReference && (
                                      <p className="pm-text-muted">
                                        Referência: {pax.pickupReference}
                                      </p>
                                    )}
                                    {pax.dropoffLocation && (
                                      <p className="pm-text-muted">
                                        Desembarque: {pax.dropoffLocation}
                                      </p>
                                    )}
                                    {pax.pickupNotes && (
                                      <p className="pm-text-muted">Obs.: {pax.pickupNotes}</p>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Report Summary Footer */}
                      <div
                        data-testid="driver-report-summary"
                        className="p-3.5 rounded-xl bg-slate-950/90 text-slate-100 border border-blue-500/30 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px]"
                      >
                        <div>
                          <p className="text-slate-400">Confirmados</p>
                          <p className="font-mono font-bold text-sm tabular-nums">
                            {selectedTripBoardingReport.summary.totalConfirmedPassengers} pass.
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-400">Assentos ocupados</p>
                          <p className="font-mono font-bold text-sm tabular-nums">
                            {selectedTripBoardingReport.summary.totalReservedSeats}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-400">Embarcados (QR)</p>
                          <p className="font-mono font-bold text-sm text-emerald-400 tabular-nums">
                            {selectedTripBoardingReport.summary.boardedPassengersCount} (
                            {selectedTripBoardingReport.summary.boardedSeatsCount} ass.)
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-400">Pontos / Bloq. / Cancel.</p>
                          <p className="font-mono font-bold text-sm tabular-nums">
                            {selectedTripBoardingReport.summary.distinctPickupStopsCount} /{' '}
                            {selectedTripBoardingReport.summary.blockedSeatsCount} /{' '}
                            {selectedTripBoardingReport.summary.cancelledBookingsCount}
                          </p>
                        </div>
                      </div>
                    </section>
                  )}

                  {/* Seat Map, Availability Blocking & QR Boarding Validation Panel */}
                  {(() => {
                    const seatStatuses = resolveTripSeatStatuses(selectedTrip);
                    const seatSummary = summarizeSeatStatuses(seatStatuses, selectedTrip.totalSeats);
                    const canManageSeats =
                      (effStatus === 'available' ||
                        effStatus === 'partially_reserved' ||
                        effStatus === 'full') &&
                      !reservationsClosed;
                    const nonCancelledTickets = selectedTripTickets.filter(
                      (t) => t.status !== 'cancelled'
                    );
                    const validatedTicketsCount = nonCancelledTickets.filter(
                      (t) => t.status === 'validated'
                    ).length;
                    const inspectedTicket =
                      inspectedSeatNumber !== null
                        ? nonCancelledTickets.find(
                            (t) => t.seatNumber === inspectedSeatNumber
                          ) || null
                        : null;
                    const inspectedBooking =
                      inspectedSeatNumber !== null
                        ? selectedTripBookings.find(
                            (b) =>
                              b.id === inspectedTicket?.bookingId ||
                              (b.status !== 'cancelled' &&
                                b.seatNumbers?.includes(inspectedSeatNumber))
                          ) || null
                        : null;

                    return (
                      <div
                        data-testid="driver-sch-seat-panel"
                        className="space-y-3 pt-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="font-display text-sm font-bold flex items-center gap-1.5">
                              <Ticket className="w-4 h-4 text-[#2563EB]" />
                              <span>Passageiros e Assentos</span>
                            </h3>
                            <p
                              data-testid="driver-sch-detail-available-counter"
                              className="text-[11px] pm-text-muted tabular-nums"
                            >
                              {seatSummary.availableCount}{' '}
                              {seatSummary.availableCount === 1
                                ? 'vaga disponível'
                                : 'vagas disponíveis'}{' '}
                              para reserva · {validatedTicketsCount}/{nonCancelledTickets.length} passagens validadas
                            </p>
                          </div>

                          {onValidateTicket && isScheduledTripActiveStatus(effStatus) && (
                            <button
                              type="button"
                              data-testid="driver-sch-open-qr-btn"
                              onClick={() => setQrScannerOpen(true)}
                              className="min-h-[42px] px-3.5 rounded-xl bg-[#2563EB] text-white text-xs font-bold hover:bg-[#1D4ED8] inline-flex items-center gap-1.5 shadow-xs"
                            >
                              <QrCode className="w-4 h-4" />
                              <span>ESCANEAR QR CODE</span>
                            </button>
                          )}
                        </div>

                        <VehicleSeatMap
                          mode="driver"
                          vehicleType={selectedTrip.vehicleType}
                          totalSeats={selectedTrip.totalSeats}
                          seatStatuses={seatStatuses}
                          activeSeatNumber={inspectedSeatNumber}
                          disableSeatBlocking={!canManageSeats || !onToggleSeatBlock}
                          blockingSeatNumber={blockingSeatNumber}
                          onInspectSeat={(seatNum) =>
                            setInspectedSeatNumber((prev) =>
                              prev === seatNum ? null : seatNum
                            )
                          }
                          onToggleDriverSeatBlock={async (seatNum) => {
                            if (!onToggleSeatBlock || blockingSeatNumber !== null) return;
                            setActionError(null);
                            setActionFeedback(null);
                            setBlockingSeatNumber(seatNum);
                            try {
                              const res = await onToggleSeatBlock({
                                trip: selectedTrip,
                                seatNumber: seatNum,
                              });
                              setActionFeedback(
                                res.nextStatus === 'blocked'
                                  ? `Assento #${seatNum} bloqueado (indisponível para reserva). ${res.trip.availableSeats} ${res.trip.availableSeats === 1 ? 'vaga disponível' : 'vagas disponíveis'} para reserva.`
                                  : `Assento #${seatNum} liberado novamente para reservas no aplicativo. ${res.trip.availableSeats} ${res.trip.availableSeats === 1 ? 'vaga disponível' : 'vagas disponíveis'} para reserva.`
                              );
                            } catch (err) {
                              setActionError(
                                err instanceof Error
                                  ? err.message
                                  : 'Não foi possível alterar a disponibilidade deste assento.'
                              );
                            } finally {
                              setBlockingSeatNumber(null);
                            }
                          }}
                        />

                        {inspectedSeatNumber !== null && (
                          <div
                            data-testid="driver-sch-seat-inspector"
                            className="p-4 rounded-xl pm-subcard border border-[#2563EB]/35 space-y-2.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-sm font-extrabold px-2.5 py-1 rounded-lg bg-[#2563EB] text-white tabular-nums">
                                  Assento {inspectedSeatNumber}
                                </span>
                                <span className="font-bold text-[var(--pm-text)]">
                                  {inspectedTicket
                                    ? TICKET_STATUS_LABELS[inspectedTicket.status]
                                    : seatStatuses[String(inspectedSeatNumber)] === 'validated'
                                      ? 'Validado'
                                      : 'Reservado'}
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={() => setInspectedSeatNumber(null)}
                                className="text-[11px] font-semibold pm-text-muted hover:text-[var(--pm-text)]"
                              >
                                Fechar detalhe
                              </button>
                            </div>

                            <div
                              data-testid="driver-sch-seat-lock-warning"
                              className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-200 flex items-start gap-2"
                            >
                              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>
                                Assento protegido: assentos reservados ou validados por passageiros não podem ser bloqueados ou alterados diretamente pelo motorista.
                              </span>
                            </div>

                            {inspectedTicket || inspectedBooking ? (
                              <div className="space-y-1">
                                <p className="text-sm font-bold text-[var(--pm-text)]">
                                  {inspectedTicket?.passengerName ||
                                    inspectedBooking?.passengerName ||
                                    'Passageiro'}
                                </p>
                                {(inspectedTicket?.passengerPhone ||
                                  inspectedBooking?.passengerPhone) && (
                                  <p className="pm-text-muted flex items-center gap-1">
                                    <Phone className="w-3 h-3" />
                                    <span>
                                      {inspectedTicket?.passengerPhone ||
                                        inspectedBooking?.passengerPhone}
                                    </span>
                                  </p>
                                )}
                                {inspectedTicket && (
                                  <p className="font-mono text-[11px] text-[#2563EB] dark:text-blue-400">
                                    Passagem: {inspectedTicket.ticketNumber}
                                  </p>
                                )}
                                {(inspectedTicket?.boardingModality ||
                                  inspectedBooking?.boardingModality) && (
                                  <p className="pm-text-muted">
                                    Modalidade:{' '}
                                    <strong className="text-[var(--pm-text)]">
                                      {
                                        BOARDING_MODALITY_LABELS[
                                          (inspectedTicket?.boardingModality ||
                                            inspectedBooking?.boardingModality)!
                                        ]
                                      }
                                    </strong>
                                  </p>
                                )}
                                <p>
                                  <span className="pm-text-muted">Embarque:</span>{' '}
                                  <strong>
                                    {inspectedTicket?.pickupAddress ||
                                      inspectedBooking?.pickupAddress}
                                  </strong>
                                </p>
                                {(inspectedTicket?.dropoffLocation ||
                                  inspectedBooking?.dropoffLocation) && (
                                  <p>
                                    <span className="pm-text-muted">Desembarque:</span>{' '}
                                    <strong>
                                      {inspectedTicket?.dropoffLocation ||
                                        inspectedBooking?.dropoffLocation}
                                    </strong>
                                  </p>
                                )}

                                {inspectedTicket?.status === 'reserved' &&
                                  onValidateTicket &&
                                  isScheduledTripActiveStatus(effStatus) && (
                                    <button
                                      type="button"
                                      disabled={validatingTicketId === inspectedTicket.id}
                                      data-testid="driver-sch-validate-seat-btn"
                                      onClick={() =>
                                        handleValidateSingleTicket(
                                          selectedTrip,
                                          inspectedTicket.id
                                        )
                                      }
                                      className="mt-2 w-full min-h-[42px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
                                    >
                                      <UserCheck className="w-4 h-4" />
                                      <span>
                                        {validatingTicketId === inspectedTicket.id
                                          ? 'Validando...'
                                          : 'VALIDAR PASSAGEM'}
                                      </span>
                                    </button>
                                  )}
                              </div>
                            ) : (
                              <p className="pm-text-muted">
                                Assento ocupado sem passagem individual vinculada (reserva anterior).
                              </p>
                            )}
                          </div>
                        )}

                        {selectedTrip.seatHistory && selectedTrip.seatHistory.length > 0 && (
                          <details
                            data-testid="driver-sch-seat-history"
                            className="rounded-xl pm-subcard border px-3.5 py-2.5 text-xs"
                          >
                            <summary className="cursor-pointer font-semibold flex items-center gap-1.5 select-none">
                              <History className="w-3.5 h-3.5 text-[#2563EB]" />
                              <span>
                                Histórico de assentos ({selectedTrip.seatHistory.length})
                              </span>
                            </summary>
                            <ul className="mt-2.5 space-y-1.5 max-h-40 overflow-y-auto border-t pm-divider pt-2">
                              {[...selectedTrip.seatHistory]
                                .reverse()
                                .slice(0, 15)
                                .map((entry, idx) => (
                                  <li
                                    key={`${entry.at}_${entry.seatNumber}_${idx}`}
                                    className="flex items-start justify-between gap-2 text-[11px] pm-text-muted"
                                  >
                                    <span>
                                      {entry.seatNumber > 0 ? (
                                        <strong className="font-mono text-[var(--pm-text)]">
                                          Assento #{entry.seatNumber}
                                        </strong>
                                      ) : (
                                        <strong className="text-[var(--pm-text)]">Mapa</strong>
                                      )}{' '}
                                      · {SEAT_HISTORY_ACTION_LABELS[entry.action] || entry.action}
                                      {entry.note ? ` (${entry.note})` : ''}
                                    </span>
                                    <span className="font-mono shrink-0 tabular-nums">
                                      {new Date(entry.at).toLocaleTimeString('pt-BR', {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                    </span>
                                  </li>
                                ))}
                            </ul>
                          </details>
                        )}
                      </div>
                    );
                  })()}

                  {/* Private Booked Passengers List */}
                  <div className="space-y-3">
                    <h3 className="font-display text-sm font-bold">
                      Passageiros reservados ({selectedTripBookings.length})
                    </h3>

                    {selectedTripBookings.length === 0 ? (
                      <p className="text-xs pm-text-muted p-4 rounded-xl pm-subcard border text-center">
                        Nenhum passageiro reservou vaga nesta viagem ainda.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {selectedTripBookings.map((bkg) => {
                          const passengerDisplayName = bkg.passengerName || 'Passageiro';
                          const avatar = sanitizeSafeImageUrl(bkg.passengerPhotoURL);
                          const chat =
                            chats.find(
                              (c) =>
                                c.bookingId === bkg.id ||
                                (c.tripId === bkg.tripId &&
                                  c.passengerId === bkg.passengerId &&
                                  c.driverId === user.uid)
                            ) || null;
                          const unreadForDriver = chat?.unreadByDriver || 0;
                          const bookingTickets = selectedTripTickets.filter(
                            (t) => t.bookingId === bkg.id
                          );
                          const seatList =
                            bkg.seatNumbers && bkg.seatNumbers.length > 0
                              ? bkg.seatNumbers
                              : bookingTickets.map((t) => t.seatNumber);

                          return (
                            <div
                              key={bkg.id}
                              data-testid={`driver-sch-passenger-row-${bkg.id}`}
                              className="p-3.5 rounded-xl pm-subcard border space-y-2.5 text-xs"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {avatar ? (
                                    <img
                                      src={avatar}
                                      alt={passengerDisplayName}
                                      referrerPolicy="no-referrer"
                                      className="w-9 h-9 rounded-full object-cover border border-[var(--pm-border)] shrink-0"
                                    />
                                  ) : (
                                    <div className="w-9 h-9 rounded-full bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-400 font-bold flex items-center justify-center shrink-0">
                                      {passengerDisplayName.slice(0, 2).toUpperCase()}
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <p className="text-sm font-bold truncate">
                                      {passengerDisplayName}
                                    </p>
                                    {bkg.passengerPhone && (
                                      <p className="pm-text-muted flex items-center gap-1">
                                        <Phone className="w-3 h-3 shrink-0" />
                                        <span>{bkg.passengerPhone}</span>
                                      </p>
                                    )}
                                  </div>
                                </div>

                                <span
                                  className={`font-bold shrink-0 ${
                                    bkg.status === 'confirmed'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : bkg.status === 'cancelled'
                                        ? 'text-red-600 dark:text-red-400'
                                        : 'text-[#2563EB] dark:text-blue-400'
                                  }`}
                                >
                                  {SCHEDULED_BOOKING_STATUS_LABELS[bkg.status] || bkg.status}
                                </span>
                              </div>

                              <div className="space-y-1">
                                {seatList.length > 0 && (
                                  <p>
                                    <span className="pm-text-muted">Assentos:</span>{' '}
                                    <strong className="font-mono tabular-nums">
                                      {seatList.map((s) => `#${s}`).join(', ')}
                                    </strong>
                                  </p>
                                )}
                                {bkg.boardingModality && (
                                  <p className="pm-text-muted">
                                    Modalidade:{' '}
                                    <strong className="text-[var(--pm-text)]">
                                      {BOARDING_MODALITY_LABELS[bkg.boardingModality]}
                                    </strong>
                                  </p>
                                )}
                                <p>
                                  <span className="pm-text-muted">Embarque:</span>{' '}
                                  <strong>{bkg.pickupAddress}</strong>
                                </p>
                                {bkg.dropoffLocation && (
                                  <p>
                                    <span className="pm-text-muted">Desembarque:</span>{' '}
                                    <strong>{bkg.dropoffLocation}</strong>
                                  </p>
                                )}
                                {bkg.pickupReference && (
                                  <p className="pm-text-muted">
                                    Referência: {bkg.pickupReference}
                                  </p>
                                )}
                                {bkg.pickupNotes && (
                                  <p className="pm-text-muted">
                                    Observação: {bkg.pickupNotes}
                                  </p>
                                )}
                              </div>

                              {bookingTickets.length > 0 && (
                                <div className="space-y-1.5 pt-1 border-t pm-divider">
                                  {bookingTickets.map((tk) => (
                                    <div
                                      key={tk.id}
                                      className="flex flex-wrap items-center justify-between gap-2 py-1"
                                    >
                                      <div className="min-w-0">
                                        <span className="font-mono font-bold">
                                          Assento {tk.seatNumber} · {tk.ticketNumber}
                                        </span>
                                        <span
                                          className={`ml-2 font-semibold ${
                                            tk.status === 'validated'
                                              ? 'text-emerald-600 dark:text-emerald-400'
                                              : tk.status === 'cancelled'
                                                ? 'text-red-500'
                                                : 'text-amber-600 dark:text-amber-400'
                                          }`}
                                        >
                                          ({TICKET_STATUS_LABELS[tk.status]})
                                        </span>
                                      </div>

                                      {tk.status === 'reserved' &&
                                        onValidateTicket &&
                                        isScheduledTripActiveStatus(effStatus) && (
                                          <button
                                            type="button"
                                            disabled={validatingTicketId === tk.id}
                                            data-testid={`driver-sch-validate-ticket-${tk.id}`}
                                            onClick={() =>
                                              handleValidateSingleTicket(selectedTrip, tk.id)
                                            }
                                            className="min-h-[36px] px-3 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 disabled:opacity-60 inline-flex items-center gap-1"
                                          >
                                            <UserCheck className="w-3.5 h-3.5" />
                                            <span>
                                              {validatingTicketId === tk.id
                                                ? 'Validando...'
                                                : 'VALIDAR PASSAGEM'}
                                            </span>
                                          </button>
                                        )}
                                    </div>
                                  ))}
                                </div>
                              )}

                              {chat && (
                                <button
                                  type="button"
                                  data-testid={`driver-sch-chat-btn-${bkg.id}`}
                                  onClick={() => setActiveChatId(chat.id)}
                                  className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] inline-flex items-center justify-center gap-2"
                                >
                                  <MessageCircle className="w-4 h-4" />
                                  <span>Chat privado com {passengerDisplayName.split(' ')[0]}</span>
                                  {unreadForDriver > 0 && (
                                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-white text-[#2563EB] text-[11px] font-bold flex items-center justify-center tabular-nums">
                                      {unreadForDriver}
                                    </span>
                                  )}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </section>
              );
            })()}
          </div>
        </div>
      )}

      {/* MODAL: FINALIZE TRIP CONFIRMATION */}
      {pendingFinalizeTrip && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar finalização da viagem"
          data-testid="driver-sch-finalize-confirm-modal"
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
        >
          <div className="pm-card border rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold">FINALIZAR VIAGEM</h3>
                <p className="text-xs font-semibold text-[#2563EB] dark:text-blue-400 mt-0.5">
                  {pendingFinalizeTrip.originCity} → {pendingFinalizeTrip.destinationCity} ·{' '}
                  {formatScheduledDateBR(pendingFinalizeTrip.departureDate)} às{' '}
                  {pendingFinalizeTrip.departureTime}
                </p>
              </div>
            </div>

            <p className="text-sm leading-relaxed text-[var(--pm-text)]">
              {DRIVER_COMPLETE_TRIP_CONFIRM_TEXT}
            </p>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={finalizeBusy}
                data-testid="driver-sch-finalize-back-btn"
                onClick={() => setPendingFinalizeTrip(null)}
                className="min-h-[44px] rounded-xl border pm-subcard text-sm font-semibold disabled:opacity-50"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={finalizeBusy}
                data-testid="driver-sch-confirm-finalize-btn"
                onClick={handleConfirmFinalizeTrip}
                className="min-h-[44px] rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 disabled:opacity-60"
              >
                {finalizeBusy ? 'Finalizando...' : 'Confirmar finalização'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CANCEL TRIP */}
      {cancellingTrip && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cancelar viagem agendada"
          data-testid="driver-sch-cancel-modal"
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
        >
          <div className="pm-card border rounded-2xl max-w-md w-full p-6 space-y-4">
            <div>
              <h3 className="font-display text-lg font-bold">Cancelar viagem agendada</h3>
              <p className="text-xs pm-text-muted mt-0.5">
                Todas as reservas confirmadas nesta viagem serão canceladas automaticamente, os chats serão encerrados e os passageiros receberão notificação.
              </p>
            </div>

            {cancelError && (
              <div
                role="alert"
                data-testid="driver-sch-cancel-error"
                className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300"
              >
                {cancelError}
              </div>
            )}

            <div className="space-y-2">
              {SCHEDULED_TRIP_CANCEL_REASONS.map((reason) => (
                <label
                  key={reason}
                  className="flex items-center gap-2.5 p-3 rounded-xl border pm-subcard text-xs sm:text-sm cursor-pointer"
                >
                  <input
                    type="radio"
                    name="drv-sch-cancel-reason"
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
                data-testid="driver-sch-cancel-back-btn"
                onClick={() => {
                  setCancelError(null);
                  setCancellingTrip(null);
                }}
                className="min-h-[44px] rounded-xl border pm-subcard text-sm font-semibold disabled:opacity-50"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={cancelBusy}
                data-testid="driver-sch-confirm-cancel-btn"
                onClick={handleConfirmCancelTrip}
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
          trip={myTrips.find((t) => t.id === activeChat.tripId) || null}
          booking={bookings.find((b) => b.id === activeChat.bookingId) || null}
          currentUserId={user.uid}
          currentUserRole="driver"
          messages={messages}
          onSendMessage={onSendChatMessage}
          onMarkRead={onMarkChatRead}
          onClose={() => setActiveChatId(null)}
        />
      )}

      {/* MODAL: QR CODE SCANNER & TICKET VALIDATION */}
      {qrScannerOpen && selectedTrip && onValidateTicket && (
        <QrScannerModal
          trip={selectedTrip}
          driverUid={user.uid}
          tickets={selectedTripTickets}
          onValidateTicket={onValidateTicket}
          onClose={() => setQrScannerOpen(false)}
        />
      )}
    </div>
  );
}
