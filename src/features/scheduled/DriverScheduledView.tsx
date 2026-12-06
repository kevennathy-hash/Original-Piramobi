import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarPlus,
  Car,
  CheckCircle2,
  Edit3,
  ListChecks,
  MapPin,
  MessageCircle,
  Phone,
  Play,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { MARANHAO_DESTINATIONS } from '../../constants';
import type {
  DriverProfile,
  ScheduledTrip,
  ScheduledTripBooking,
  ScheduledTripChat,
  ScheduledTripMessage,
  UserProfile,
  Vehicle,
} from '../../types';
import { formatBRL } from '../../utils/rideEngine';
import {
  countDriverActiveScheduledTrips,
  filterVisibleBookingsForDriver,
  formatScheduledActionErrorBR,
  formatScheduledDateBR,
  isScheduledTripActiveStatus,
  MAX_DRIVER_ACTIVE_SCHEDULED_TRIPS,
  MAX_SCHEDULE_HORIZON_MS,
  resolveEffectiveScheduledTripStatus,
  SCHEDULED_BOOKING_STATUS_LABELS,
  SCHEDULED_TRIP_CANCEL_REASONS,
  SCHEDULED_TRIP_STATUS_LABELS,
  toLocalDateInputValue,
  validateScheduledTripInput,
} from '../../utils/scheduledTrips';
import { sanitizeSafeImageUrl } from '../../utils/securityPrivacy';
import { ScheduledTripChatPanel } from './ScheduledTripChatPanel';

interface DriverScheduledViewProps {
  user: UserProfile;
  driver: DriverProfile;
  activeVehicle: Vehicle | null;
  trips: ScheduledTrip[];
  bookings: ScheduledTripBooking[];
  chats: ScheduledTripChat[];
  messages: ScheduledTripMessage[];
  onCreateTrip: (params: {
    originCity: string;
    destinationCity: string;
    departureDate: string;
    departureTime: string;
    departureLocation: string;
    pricePerSeat: number;
    totalSeats: number;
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

export function DriverScheduledView({
  user,
  driver,
  activeVehicle,
  trips,
  bookings,
  chats,
  messages,
  onCreateTrip,
  onUpdateTrip,
  onStartTrip,
  onCompleteTrip,
  onCancelTrip,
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

  // Cancel Trip Modal
  const [cancellingTrip, setCancellingTrip] = useState<ScheduledTrip | null>(null);
  const [cancelReason, setCancelReason] = useState(SCHEDULED_TRIP_CANCEL_REASONS[0]);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [lifecycleBusyId, setLifecycleBusyId] = useState<string | null>(null);

  // Form state
  const tomorrowDefault = useMemo(
    () => toLocalDateInputValue(Date.now() + 24 * 60 * 60 * 1000),
    []
  );
  const [originCity, setOriginCity] = useState('Pirapemas - MA');
  const [destinationCity, setDestinationCity] = useState('São Luís - MA');
  const [departureDate, setDepartureDate] = useState(tomorrowDefault);
  const [departureTime, setDepartureTime] = useState('07:00');
  const [totalSeats, setTotalSeats] = useState(
    activeVehicle?.vehicleType === 'moto' ? '1' : '4'
  );
  const [pricePerSeat, setPricePerSeat] = useState('75');
  const [departureLocation, setDepartureLocation] = useState('');
  const [description, setDescription] = useState('');
  const [additionalInfo, setAdditionalInfo] = useState('');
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

  const activeTripsCount = useMemo(
    () => countDriverActiveScheduledTrips(myTrips, user.uid),
    [myTrips, user.uid]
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

  const todayStr = toLocalDateInputValue(Date.now());
  const maxDateStr = toLocalDateInputValue(Date.now() + MAX_SCHEDULE_HORIZON_MS);

  const resetForm = () => {
    setEditingTrip(null);
    setOriginCity('Pirapemas - MA');
    setDestinationCity('São Luís - MA');
    setDepartureDate(tomorrowDefault);
    setDepartureTime('07:00');
    setTotalSeats(activeVehicle?.vehicleType === 'moto' ? '1' : '4');
    setPricePerSeat('75');
    setDepartureLocation('');
    setDescription('');
    setAdditionalInfo('');
    setFormError(null);
  };

  const openEditTrip = (trip: ScheduledTrip) => {
    setEditingTrip(trip);
    setOriginCity(trip.originCity);
    setDestinationCity(trip.destinationCity);
    setDepartureDate(trip.departureDate);
    setDepartureTime(trip.departureTime);
    setTotalSeats(String(trip.totalSeats));
    setPricePerSeat(String(trip.pricePerSeat));
    setDepartureLocation(trip.departureLocation);
    setDescription(trip.description || '');
    setAdditionalInfo(trip.additionalInfo || '');
    setFormError(null);
    setSubTab('create');
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formBusy) return;
    setFormError(null);
    setActionFeedback(null);

    const parsedSeats = Number(totalSeats);
    const parsedPrice = Number(pricePerSeat.replace(',', '.'));
    const bookedSeats = editingTrip
      ? Math.max(0, editingTrip.totalSeats - editingTrip.availableSeats)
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
      totalSeats: parsedSeats,
      pricePerSeat: parsedPrice,
      departureLocation,
      vehicleType: editingTrip?.vehicleType || driver.activeVehicleType || activeVehicle?.vehicleType || 'car',
    });

    if (!validation.valid) {
      setFormError(validation.error || 'Revise os campos da viagem agendada.');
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
          totalSeats: parsedSeats,
          description: description.trim() || undefined,
          additionalInfo: additionalInfo.trim() || undefined,
        });
        setActionFeedback('Viagem agendada atualizada com sucesso.');
        setSelectedTripId(editingTrip.id);
      } else {
        const created = await onCreateTrip({
          originCity: originCity.trim(),
          destinationCity: destinationCity.trim(),
          departureDate: departureDate.trim(),
          departureTime: departureTime.trim(),
          departureLocation: departureLocation.trim(),
          pricePerSeat: parsedPrice,
          totalSeats: parsedSeats,
          description: description.trim() || undefined,
          additionalInfo: additionalInfo.trim() || undefined,
        });
        setActionFeedback(
          `Viagem ${created.originCity} → ${created.destinationCity} publicada para os passageiros!`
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

  const selectedTripBookings = useMemo(() => {
    if (!selectedTrip) return [];
    return filterVisibleBookingsForDriver(bookings, user.uid, selectedTrip.id);
  }, [bookings, user.uid, selectedTrip]);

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
                Máximo de {MAX_DRIVER_ACTIVE_SCHEDULED_TRIPS} viagens ativas simultâneas · Data até 7 dias à frente.
              </p>
            </div>
            {activeVehicle && (
              <span className="text-xs pm-text-muted flex items-center gap-1.5">
                <Car className="w-4 h-4 text-[#2563EB]" />
                <span>
                  {activeVehicle.brand} {activeVehicle.model} · {activeVehicle.plate}
                </span>
              </span>
            )}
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

          <form onSubmit={handleSubmitForm} className="space-y-4">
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

              <div>
                <label
                  htmlFor="drv-sch-seats"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Total de vagas disponíveis *
                </label>
                <input
                  id="drv-sch-seats"
                  data-testid="driver-sch-seats-input"
                  type="number"
                  required
                  min={1}
                  max={activeVehicle?.vehicleType === 'moto' ? 1 : 8}
                  value={totalSeats}
                  onChange={(e) => setTotalSeats(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono tabular-nums"
                />
              </div>

              <div>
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
                required
                maxLength={240}
                value={departureLocation}
                onChange={(e) => setDepartureLocation(e.target.value)}
                placeholder="Ex: Praça da Matriz (ou busca nos endereços em Pirapemas)"
                className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="drv-sch-desc"
                className="block text-xs font-semibold pm-text-muted mb-1"
              >
                Descrição opcional da viagem
              </label>
              <textarea
                id="drv-sch-desc"
                rows={2}
                maxLength={500}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex: Viagem direta pela BR-135, carro climatizado..."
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
          {/* Trips Column */}
          <div className="lg:col-span-6 space-y-3">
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
              myTrips.map((trip) => {
                const effectiveStatus = resolveEffectiveScheduledTripStatus(trip);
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
                      isSelected ? 'ring-2 ring-[#2563EB]/45 border-[#2563EB]/40' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span
                            className={`font-bold ${
                              effectiveStatus === 'cancelled' || effectiveStatus === 'expired'
                                ? 'text-red-600 dark:text-red-400'
                                : effectiveStatus === 'completed'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-[#2563EB] dark:text-blue-400'
                            }`}
                          >
                            {SCHEDULED_TRIP_STATUS_LABELS[effectiveStatus] || effectiveStatus}
                          </span>
                          <span aria-hidden="true" className="pm-text-muted">·</span>
                          <span className="pm-text-muted tabular-nums">
                            {formatScheduledDateBR(trip.departureDate)} às {trip.departureTime}
                          </span>
                        </div>
                        <h2 className="font-display text-base font-bold mt-1 flex flex-wrap items-center gap-1.5">
                          <span>{trip.originCity}</span>
                          <ArrowRight className="w-4 h-4 text-[#2563EB] shrink-0" />
                          <span>{trip.destinationCity}</span>
                        </h2>
                      </div>
                      <p className="font-mono text-base font-bold tabular-nums shrink-0">
                        {formatBRL(trip.pricePerSeat)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs pm-text-muted">
                      <span className="flex items-center gap-1 tabular-nums font-semibold text-[var(--pm-text)]">
                        <Users className="w-3.5 h-3.5 text-[#2563EB]" />
                        {confirmedCount}/{trip.totalSeats} reservadas ({trip.availableSeats} livres)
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
                        <span>Gerenciar passageiros ({tripBookings.length})</span>
                        {tripUnread > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-white text-[#2563EB] text-[10px] font-bold flex items-center justify-center tabular-nums">
                            {tripUnread}
                          </span>
                        )}
                      </button>

                      {(effectiveStatus === 'available' ||
                        effectiveStatus === 'partially_reserved' ||
                        effectiveStatus === 'full') && (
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
              })
            )}
          </div>

          {/* Trip Management & Private Passengers List */}
          <div className="lg:col-span-6">
            {!selectedTrip ? (
              <section className="pm-card border rounded-2xl p-6 text-center space-y-2">
                <Users className="w-7 h-7 text-[#2563EB] mx-auto opacity-80" />
                <h2 className="font-display text-sm font-bold">
                  Selecione uma viagem para gerenciar
                </h2>
                <p className="text-xs pm-text-muted">
                  Clique em Gerenciar passageiros em qualquer viagem à esquerda para ver os endereços de embarque e abrir chats individuais.
                </p>
              </section>
            ) : (() => {
              const effStatus = resolveEffectiveScheduledTripStatus(selectedTrip);
              return (
                <section
                  data-testid="driver-sch-trip-detail-panel"
                  className="pm-card border rounded-2xl p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3 border-b pm-divider pb-3">
                    <div>
                      <p className="text-xs font-semibold text-[#2563EB] dark:text-blue-400">
                        {SCHEDULED_TRIP_STATUS_LABELS[effStatus] || effStatus} ·{' '}
                        {formatScheduledDateBR(selectedTrip.departureDate)} às{' '}
                        {selectedTrip.departureTime}
                      </p>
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

                  {/* Lifecycle Controls */}
                  {isScheduledTripActiveStatus(effStatus) && (
                    <div className="flex flex-wrap gap-2">
                      {(effStatus === 'available' ||
                        effStatus === 'partially_reserved' ||
                        effStatus === 'full') && (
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
                              setActionFeedback('Viagem iniciada! Passageiros notificados.');
                            } catch (err) {
                              const msg = formatScheduledActionErrorBR(err, 'start_trip');
                              console.error('[DriverScheduledView] start_trip failed:', { tripId: selectedTrip.id, message: msg, err });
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

                      <button
                        type="button"
                        disabled={lifecycleBusyId === selectedTrip.id}
                        data-testid="driver-sch-complete-trip-btn"
                        onClick={async () => {
                          if (lifecycleBusyId) return;
                          setActionError(null);
                          setLifecycleBusyId(selectedTrip.id);
                          try {
                            await onCompleteTrip(selectedTrip);
                            setActionFeedback(
                              'Viagem encerrada e reservas marcadas como concluídas.'
                            );
                          } catch (err) {
                            const msg = formatScheduledActionErrorBR(err, 'complete_trip');
                            console.error('[DriverScheduledView] complete_trip failed:', { tripId: selectedTrip.id, message: msg, err });
                            setActionError(msg);
                          } finally {
                            setLifecycleBusyId(null);
                          }
                        }}
                        className="min-h-[42px] px-4 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] disabled:opacity-60 inline-flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>
                          {lifecycleBusyId === selectedTrip.id ? 'Encerrando...' : 'Encerrar viagem'}
                        </span>
                      </button>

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
                    </div>
                  )}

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
                                <p>
                                  <span className="pm-text-muted">Embarque:</span>{' '}
                                  <strong>{bkg.pickupAddress}</strong>
                                </p>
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
    </div>
  );
}
