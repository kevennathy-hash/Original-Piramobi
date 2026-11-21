import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Bike,
  Car,
  CheckCircle2,
  Clock,
  DollarSign,
  ExternalLink,
  History,
  KeyRound,
  MapPin,
  Navigation,
  Power,
  Star,
  User,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { LegalDocumentPage, type LegalDocType } from '../../components/LegalDocumentModal';
import { OpenStreetMapView } from '../../components/OpenStreetMapView';
import { PushNotificationPanel } from '../../components/PushNotificationPanel';
import { RideChatPanel } from '../../components/RideChatPanel';
import { ThemeToggleButton } from '../../components/ThemeToggleButton';
import type { AppTheme } from '../../utils/theme';
import {
  BETA_COMPLIANCE_NOTICE,
  DRIVER_CANCEL_REASONS,
  RIDE_STATUS_DESCRIPTIONS,
  RIDE_STATUS_LABELS,
  VEHICLE_CATEGORY_LABELS,
} from '../../constants';
import { useGeolocation } from '../../hooks/useGeolocation';
import { useRoadRoute } from '../../hooks/useRoadRoute';
import type {
  AppNotification,
  DriverProfile,
  OnlineDriverPresence,
  PushTokenRecord,
  Ride,
  RideChatMessage,
  RideStatus,
  UserProfile,
  Vehicle,
  VehicleCategory,
} from '../../types';
import {
  isPickupApproachPhase,
  isWithinSameCity,
} from '../../utils/mapFraming';
import {
  formatRemainingHistoryTtlBR,
  formatRemainingNotificationTtlBR,
} from '../../utils/rideHistoryRetention';
import {
  buildGoogleMapsDirectionsUrl,
  buildWazeNavigationUrl,
  doesRideMatchDriverVehicle,
  formatBRL,
  formatDateTimeBR,
  getNextDriverStatus,
  isActiveRideStatus,
  isValidBrazilianPlate,
  isValidPixKey,
  normalizePlate,
  sanitizePixKey,
} from '../../utils/rideEngine';
import {
  getActiveAlertRideIds,
  playDriverRideAlertTone,
  unlockRideAlertAudio,
} from '../../utils/rideSoundAlert';

type DriverTab = 'operation' | 'earnings' | 'vehicle' | 'notifications' | 'profile';

interface DriverWorkspaceProps {
  user: UserProfile;
  driver: DriverProfile;
  vehicle: Vehicle | null;
  driverRides: Ride[];
  openRides: Ride[];
  notifications: AppNotification[];
  pushTokens: PushTokenRecord[];
  onlineDrivers: OnlineDriverPresence[];
  onToggleOnline: (
    online: boolean,
    location?: { lat: number; lng: number },
    gpsActive?: boolean
  ) => Promise<void>;
  onSyncDriverGps: (location: { lat: number; lng: number }, gpsActive: boolean) => Promise<void>;
  onAcceptRide: (rideId: string, location?: { lat: number; lng: number }) => Promise<{ accepted: boolean; reason?: string }>;
  onDeclineRide: (rideId: string) => Promise<void>;
  onAdvanceRideStatus: (ride: Ride, nextStatus: RideStatus, location?: { lat: number; lng: number }) => Promise<void>;
  onCancelRide: (rideId: string, reason: string) => Promise<void>;
  onSaveVehicle: (vehicle: Omit<Vehicle, 'id' | 'driverId'>) => Promise<void>;
  onUpdateProfile: (updates: { name: string; phone: string }) => Promise<void>;
  onUpdatePixKey?: (pixKey: string) => Promise<void>;
  onMarkNotificationRead: (id: string) => Promise<void>;
  onRegisterPushToken: () => Promise<void>;
  onRegisterExpoToken: (expoToken: string) => Promise<void>;
  onSendTestPush: () => Promise<{ ok: boolean; message: string }>;
  chatMessages?: RideChatMessage[];
  onSendChatMessage?: (ride: Ride, text: string) => Promise<void>;
  theme?: AppTheme;
  onToggleTheme?: () => void;
}

export function DriverWorkspace({
  user,
  driver,
  vehicle,
  driverRides,
  openRides,
  notifications,
  pushTokens,
  onlineDrivers,
  onToggleOnline,
  onSyncDriverGps,
  onAcceptRide,
  onDeclineRide,
  onAdvanceRideStatus,
  onCancelRide,
  onSaveVehicle,
  onUpdateProfile,
  onUpdatePixKey,
  onMarkNotificationRead,
  onRegisterPushToken,
  onRegisterExpoToken,
  onSendTestPush,
  chatMessages = [],
  onSendChatMessage,
  theme,
  onToggleTheme,
}: DriverWorkspaceProps) {
  const [tab, setTab] = useState<DriverTab>('operation');
  const [openLegalDoc, setOpenLegalDoc] = useState<LegalDocType | null>(null);
  const geo = useGeolocation(driver.online);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [busyRideId, setBusyRideId] = useState<string | null>(null);

  // Continuous incoming ride alert sound state
  const [soundMutedGlobal, setSoundMutedGlobal] = useState(false);
  const [mutedRideIds, setMutedRideIds] = useState<string[]>([]);
  const [soundPulseCount, setSoundPulseCount] = useState(0);

  // Cancel modal
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState(DRIVER_CANCEL_REASONS[0]);

  // Vehicle form
  const [vehicleType, setVehicleType] = useState<VehicleCategory>(vehicle?.vehicleType || 'car');
  const [brand, setBrand] = useState(vehicle?.brand || '');
  const [model, setModel] = useState(vehicle?.model || '');
  const [color, setColor] = useState(vehicle?.color || '');
  const [plate, setPlate] = useState(vehicle?.plate || '');
  const [year, setYear] = useState(String(vehicle?.year || 2023));
  const [vehicleFeedback, setVehicleFeedback] = useState<string | null>(null);

  // Profile & Pix form
  const [editName, setEditName] = useState(user.name);
  const [editPhone, setEditPhone] = useState(user.phone);
  const [editPixKey, setEditPixKey] = useState(driver.pixKey || '');
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (vehicle) {
      setVehicleType(vehicle.vehicleType || 'car');
      setBrand(vehicle.brand);
      setModel(vehicle.model);
      setColor(vehicle.color);
      setPlate(vehicle.plate);
      setYear(String(vehicle.year));
    }
  }, [vehicle?.id, vehicle?.vehicleType, vehicle?.brand, vehicle?.model, vehicle?.color, vehicle?.plate, vehicle?.year]);

  useEffect(() => {
    setEditPixKey(driver.pixKey || '');
  }, [driver.pixKey]);

  // Tick every second to update expiration timers on incoming rides
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Sync live GPS coordinates to map presence whenever driver is online with GPS active
  useEffect(() => {
    if (!driver.online) return;
    const timer = window.setTimeout(() => {
      onSyncDriverGps({ lat: geo.lat, lng: geo.lng }, geo.source === 'gps');
    }, 800);
    return () => window.clearTimeout(timer);
  }, [driver.online, geo.lat, geo.lng, geo.source]);

  const activeRide = useMemo(
    () => driverRides.find((r) => isActiveRideStatus(r.status)) || null,
    [driverRides]
  );

  const driverVehicleType: VehicleCategory = vehicle?.vehicleType || 'car';

  const eligibleOpenRides = useMemo(() => {
    if (!driver.online || activeRide) return [];
    return openRides.filter((r) => {
      if (r.passengerId === user.uid) return false;
      if (r.declinedBy?.includes(user.uid)) return false;
      if (r.expiresAt && r.expiresAt < nowMs) return false;
      if (!doesRideMatchDriverVehicle(r.vehicleType, driverVehicleType)) return false;
      return true;
    });
  }, [driver.online, activeRide, openRides, user.uid, nowMs, driverVehicleType]);

  const activeAlertRideIds = useMemo(
    () =>
      getActiveAlertRideIds({
        isDriverOnline: driver.online,
        hasActiveRide: Boolean(activeRide),
        openRides: eligibleOpenRides,
        mutedRideIds,
        globalMuted: soundMutedGlobal,
      }),
    [driver.online, activeRide, eligibleOpenRides, mutedRideIds, soundMutedGlobal]
  );

  // Repeating audible alert loop while any eligible incoming ride awaits response within timeout
  const alertLoopSignature = activeAlertRideIds.join(',');
  useEffect(() => {
    if (activeAlertRideIds.length === 0) return;

    playDriverRideAlertTone();
    setSoundPulseCount((c) => c + 1);

    const timer = window.setInterval(() => {
      playDriverRideAlertTone();
      setSoundPulseCount((c) => c + 1);
    }, 2200);

    return () => window.clearInterval(timer);
  }, [alertLoopSignature]);

  const displayedRide = activeRide || eligibleOpenRides[0] || null;
  const { route: driverRoadRoute } = useRoadRoute(
    displayedRide?.origin || null,
    displayedRide?.destination || null
  );

  const driverPoint = useMemo(() => ({ lat: geo.lat, lng: geo.lng }), [geo.lat, geo.lng]);
  const shouldFetchDriverApproach = Boolean(
    activeRide &&
      isPickupApproachPhase(activeRide.status) &&
      isWithinSameCity(driverPoint, activeRide.origin)
  );
  const { route: driverApproachRoute } = useRoadRoute(
    shouldFetchDriverApproach ? driverPoint : null,
    shouldFetchDriverApproach ? activeRide?.origin : null
  );

  const completedRides = useMemo(
    () => driverRides.filter((r) => r.status === 'completed'),
    [driverRides]
  );

  const totalEarnings = useMemo(
    () =>
      completedRides.reduce(
        (sum, r) => sum + (r.finalPrice ?? r.estimatedPrice ?? 0),
        0
      ),
    [completedRides]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const handleAccept = async (rideId: string) => {
    setActionMsg(null);
    if (!vehicle) {
      setActionMsg('Cadastre seu veículo na aba Veículo antes de aceitar corridas.');
      setTab('vehicle');
      return;
    }
    setMutedRideIds((prev) => (prev.includes(rideId) ? prev : [...prev, rideId]));
    setBusyRideId(rideId);
    try {
      const res = await onAcceptRide(rideId, { lat: geo.lat, lng: geo.lng });
      if (!res.accepted && res.reason) {
        setActionMsg(res.reason);
      }
    } finally {
      setBusyRideId(null);
    }
  };

  const handleSilenceCurrentRides = () => {
    setMutedRideIds((prev) => {
      const next = new Set(prev);
      eligibleOpenRides.forEach((r) => next.add(r.id));
      return Array.from(next);
    });
  };

  const handleToggleGlobalSound = async () => {
    const nextMuted = !soundMutedGlobal;
    setSoundMutedGlobal(nextMuted);
    if (!nextMuted) {
      setMutedRideIds([]);
      await unlockRideAlertAudio();
      if (eligibleOpenRides.length > 0 && driver.online && !activeRide) {
        playDriverRideAlertTone();
      }
    }
  };

  const handleAdvance = async () => {
    if (!activeRide) return;
    const next = getNextDriverStatus(activeRide.status);
    if (!next) return;
    setBusyRideId(activeRide.id);
    try {
      await onAdvanceRideStatus(activeRide, next.nextStatus, { lat: geo.lat, lng: geo.lng });
    } finally {
      setBusyRideId(null);
    }
  };

  const handleConfirmCancel = async () => {
    if (!activeRide) return;
    await onCancelRide(activeRide.id, cancelReason);
    setCancelModalOpen(false);
  };

  const handleVehicleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setVehicleFeedback(null);
    if (!isValidBrazilianPlate(plate)) {
      setVehicleFeedback('Placa inválida. Use o formato Mercosul (ABC1D23) ou antigo (ABC-1234).');
      return;
    }
    await onSaveVehicle({
      vehicleType,
      brand: brand.trim(),
      model: model.trim(),
      color: color.trim(),
      plate: normalizePlate(plate),
      year: Number(year),
    });
    setVehicleFeedback(
      `Veículo (${VEHICLE_CATEGORY_LABELS[vehicleType]}) salvo com sucesso.`
    );
  };

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSavedMsg(null);
    const cleanedPix = sanitizePixKey(editPixKey);
    if (!isValidPixKey(cleanedPix)) {
      setProfileSavedMsg('Chave Pix inválida. Informe pelo menos 5 caracteres (CPF, telefone, e-mail ou aleatória).');
      return;
    }
    await onUpdateProfile({ name: editName, phone: editPhone });
    if (onUpdatePixKey) {
      await onUpdatePixKey(cleanedPix);
    }
    setEditPixKey(cleanedPix);
    setProfileSavedMsg('Perfil e chave Pix do motorista atualizados.');
  };

  const nextAction = activeRide ? getNextDriverStatus(activeRide.status) : null;

  return (
    <div className="pb-24 lg:pb-10">
      {/* Desktop Sub-Nav Tabs */}
      <div className="hidden lg:flex items-center gap-2 mb-6 border-b pm-divider pb-3">
        {[
          { id: 'operation' as const, label: 'Operação ao Vivo', icon: Navigation },
          { id: 'earnings' as const, label: `Ganhos e Histórico (${driverRides.length})`, icon: DollarSign },
          { id: 'vehicle' as const, label: 'Veículo', icon: Car },
          {
            id: 'notifications' as const,
            label: `Notificações${unreadCount > 0 ? ` (${unreadCount})` : ''}`,
            icon: Bell,
          },
          { id: 'profile' as const, label: 'Perfil', icon: User },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[40px] px-4 rounded-xl text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#2563EB] text-white shadow-xs'
                  : 'pm-text-muted hover:opacity-90 pm-card border border-transparent hover:border-[var(--pm-border)]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB: OPERATION */}
      {tab === 'operation' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Map & Quick Earnings Bar */}
          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="pm-card border rounded-2xl p-4">
                <p className="text-xs pm-text-muted">Disponibilidade</p>
                <p
                  className={`font-display text-base font-bold mt-1 ${
                    driver.online ? 'text-emerald-600 dark:text-emerald-400' : 'pm-text-muted'
                  }`}
                >
                  {activeRide ? 'Em corrida' : driver.online ? 'Online' : 'Offline'}
                </p>
              </div>
              <div className="pm-card border rounded-2xl p-4">
                <p className="text-xs pm-text-muted">Ganhos (24h)</p>
                <p className="font-mono text-base font-bold tabular-nums mt-1">
                  {formatBRL(totalEarnings)}
                </p>
              </div>
              <div className="pm-card border rounded-2xl p-4">
                <p className="text-xs pm-text-muted">Avaliação</p>
                <p className="font-mono text-base font-bold tabular-nums mt-1 flex items-center gap-1">
                  <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                  {driver.rating.toFixed(1)}
                </p>
              </div>
            </div>

            <OpenStreetMapView
              center={{ lat: geo.lat, lng: geo.lng }}
              origin={activeRide?.origin || eligibleOpenRides[0]?.origin || null}
              destination={activeRide?.destination || eligibleOpenRides[0]?.destination || null}
              driverLocation={driver.online ? driverPoint : null}
              assignedDriverId={user.uid}
              assignedVehicleType={driverVehicleType}
              onlineDrivers={onlineDrivers}
              rideStatus={activeRide?.status || null}
              routeGeometry={driverRoadRoute?.coordinates || null}
              approachRouteGeometry={driverApproachRoute?.coordinates || null}
              routeSource={driverRoadRoute?.source || 'estimate'}
              onRequestGps={geo.requestLocation}
              gpsSource={geo.source}
            />
          </div>

          {/* Right Operation Column */}
          <div className="lg:col-span-5 space-y-5">
            {/* Online/Offline Control */}
            <section className="pm-card border rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold">
                    {driver.online ? 'Você está online' : 'Você está offline'}
                  </h2>
                  <p className="text-xs pm-text-muted mt-0.5">
                    {VEHICLE_CATEGORY_LABELS[driverVehicleType]} ·{' '}
                    {vehicle
                      ? `${vehicle.brand} ${vehicle.model} · ${vehicle.plate}`
                      : 'Nenhum veículo cadastrado'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(activeRide)}
                  onClick={() => {
                    unlockRideAlertAudio();
                    onToggleOnline(
                      !driver.online,
                      { lat: geo.lat, lng: geo.lng },
                      geo.source === 'gps'
                    );
                  }}
                  className={`min-h-[48px] px-5 rounded-xl text-sm font-bold flex items-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap ${
                    driver.online
                      ? 'bg-red-500/15 border border-red-500/35 text-red-600 dark:text-red-300 hover:bg-red-500/20'
                      : 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
                  }`}
                >
                  <Power className="w-4 h-4" />
                  {driver.online ? 'Ficar offline' : 'Ficar online'}
                </button>
              </div>

              {actionMsg && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300"
                >
                  {actionMsg}
                </div>
              )}
            </section>

            {/* Active Ride Control Card */}
            {activeRide ? (
              <section
                aria-label="Controle da corrida em andamento"
                className="pm-card border rounded-2xl p-5 sm:p-6 space-y-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#2563EB] dark:text-blue-400">
                      Corrida ativa · #{activeRide.id.slice(-6)}
                    </p>
                    <h3 className="font-display text-xl font-bold mt-0.5">
                      {RIDE_STATUS_LABELS[activeRide.status]}
                    </h3>
                    <p className="text-xs pm-text-muted mt-1">
                      {RIDE_STATUS_DESCRIPTIONS[activeRide.status]}
                    </p>
                  </div>
                  <span className="font-mono text-lg font-bold tabular-nums">
                    {formatBRL(activeRide.estimatedPrice)}
                  </span>
                </div>

                <div className="p-4 rounded-xl pm-subcard border space-y-2 text-sm">
                  <p className="text-xs font-semibold pm-text-muted">
                    Passageiro: <span className="text-[var(--pm-text)]">{activeRide.passengerName}</span> ·{' '}
                    {(activeRide.passengerCount ?? 1) === 1
                      ? '1 pessoa'
                      : `${activeRide.passengerCount} pessoas`}{' '}
                    · {activeRide.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'}
                  </p>
                  <div className="flex items-start gap-2">
                    <MapPin className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span className="text-xs">{activeRide.origin.address}</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <Navigation className="w-4 h-4 text-[#2563EB] dark:text-blue-400 shrink-0 mt-0.5" />
                    <span className="text-xs">{activeRide.destination.address}</span>
                  </div>
                </div>

                {/* Temporary In-Ride Chat */}
                {onSendChatMessage && (
                  <RideChatPanel
                    ride={activeRide}
                    currentUserId={user.uid}
                    currentUserRole="driver"
                    messages={chatMessages}
                    onSendMessage={onSendChatMessage}
                  />
                )}

                {/* External Navigation Links */}
                <div className="grid grid-cols-2 gap-2.5">
                  <a
                    href={buildGoogleMapsDirectionsUrl(
                      { lat: geo.lat, lng: geo.lng },
                      activeRide.status === 'in_progress'
                        ? activeRide.destination
                        : activeRide.origin
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-3 rounded-xl border pm-subcard text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-90"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400" />
                    Google Maps
                  </a>
                  <a
                    href={buildWazeNavigationUrl(
                      activeRide.status === 'in_progress'
                        ? activeRide.destination
                        : activeRide.origin
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-3 rounded-xl border pm-subcard text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-90"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400" />
                    Waze
                  </a>
                </div>

                {/* Primary State Machine Progression Button */}
                {nextAction && (
                  <button
                    type="button"
                    disabled={busyRideId === activeRide.id}
                    onClick={handleAdvance}
                    className="w-full min-h-[52px] rounded-xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
                  >
                    {busyRideId === activeRide.id ? 'Atualizando...' : nextAction.actionLabel}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setCancelModalOpen(true)}
                  className="w-full min-h-[44px] rounded-xl border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-300 text-xs font-semibold hover:bg-red-500/15 transition-colors flex items-center justify-center gap-1.5"
                >
                  <XCircle className="w-4 h-4" />
                  Cancelar com justificativa
                </button>
              </section>
            ) : (
              /* Incoming Ride Requests List */
              <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-bold">
                      Solicitações disponíveis
                    </h3>
                    <p className="text-[11px] pm-text-muted">
                      Categoria ativa: {VEHICLE_CATEGORY_LABELS[driverVehicleType]} ·{' '}
                      <span className="font-mono tabular-nums">
                        {eligibleOpenRides.length} pendente{eligibleOpenRides.length === 1 ? '' : 's'}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="driver-sound-toggle"
                    onClick={handleToggleGlobalSound}
                    className={`min-h-[34px] px-3 rounded-xl border text-[11px] font-semibold flex items-center gap-1.5 transition-colors ${
                      soundMutedGlobal
                        ? 'pm-subcard pm-text-muted'
                        : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {soundMutedGlobal ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5" />
                        Som silenciado
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5" />
                        Som ativo
                      </>
                    )}
                  </button>
                </div>

                {/* Urgent Repeating Audio Alert Banner */}
                {driver.online && eligibleOpenRides.length > 0 && (
                  <div
                    data-testid="driver-incoming-alert-banner"
                    data-sound-pulses={soundPulseCount}
                    data-alert-active={activeAlertRideIds.length > 0 ? 'true' : 'false'}
                    className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                      activeAlertRideIds.length > 0
                        ? 'bg-amber-500/15 border-amber-500/45 text-amber-800 dark:text-amber-200'
                        : 'pm-subcard pm-text-muted'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {activeAlertRideIds.length > 0 ? (
                        <Volume2 className="w-4 h-4 shrink-0 animate-pulse text-amber-600 dark:text-amber-400" />
                      ) : (
                        <VolumeX className="w-4 h-4 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold">
                          {activeAlertRideIds.length > 0
                            ? 'Nova corrida aguardando! Alerta sonoro contínuo ativo'
                            : 'Alerta sonoro silenciado para as solicitações atuais'}
                        </p>
                        <p className="text-[11px] opacity-85">
                          O som para automaticamente ao aceitar, recusar ou silenciar.
                        </p>
                      </div>
                    </div>
                    {activeAlertRideIds.length > 0 ? (
                      <button
                        type="button"
                        data-testid="driver-silence-current-btn"
                        onClick={handleSilenceCurrentRides}
                        className="min-h-[36px] px-3 rounded-lg bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 transition-colors whitespace-nowrap"
                      >
                        Silenciar alerta
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSoundMutedGlobal(false);
                          setMutedRideIds([]);
                          unlockRideAlertAudio();
                        }}
                        className="min-h-[36px] px-3 rounded-lg border pm-card text-xs font-semibold hover:opacity-90 whitespace-nowrap"
                      >
                        Reativar som
                      </button>
                    )}
                  </div>
                )}

                {!driver.online ? (
                  <p className="text-sm pm-text-muted py-6 text-center">
                    Fique online para receber solicitações de corridas particulares em tempo real.
                  </p>
                ) : eligibleOpenRides.length === 0 ? (
                  <p className="text-sm pm-text-muted py-6 text-center">
                    Nenhuma solicitação de {VEHICLE_CATEGORY_LABELS[driverVehicleType].toLowerCase()} aberta no momento. Aguardando passageiros...
                  </p>
                ) : (
                  <div className="space-y-4">
                    {eligibleOpenRides.map((ride) => {
                      const remainingSec = ride.expiresAt
                        ? Math.max(0, Math.ceil((ride.expiresAt - nowMs) / 1000))
                        : null;
                      return (
                        <div
                          key={ride.id}
                          className="p-4 rounded-xl border pm-subcard space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-bold">
                                  {ride.passengerName}
                                </p>
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-300">
                                  {ride.vehicleType === 'moto' ? 'Mototáxi' : 'Carro'}
                                </span>
                              </div>
                              <p className="text-xs pm-text-muted tabular-nums">
                                ~{ride.distanceKm.toFixed(1)} km ·{' '}
                                {(ride.passengerCount ?? 1) === 1
                                  ? '1 pessoa'
                                  : `${ride.passengerCount} pessoas`}{' '}
                                · {ride.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'}
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="font-mono text-lg font-bold tabular-nums">
                                {formatBRL(ride.estimatedPrice)}
                              </p>
                              {remainingSec !== null && (
                                <p className="font-mono text-[11px] text-amber-600 dark:text-amber-400 tabular-nums flex items-center justify-end gap-1">
                                  <Clock className="w-3 h-3" />
                                  {remainingSec}s
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="space-y-1.5 text-xs pm-text-muted">
                            <p>
                              <strong className="text-[var(--pm-text)]">Origem:</strong> {ride.origin.address}
                            </p>
                            <p>
                              <strong className="text-[var(--pm-text)]">Destino:</strong> {ride.destination.address}
                            </p>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5 pt-1">
                            <button
                              type="button"
                              onClick={() => onDeclineRide(ride.id)}
                              className="min-h-[44px] rounded-xl border pm-card text-xs font-semibold hover:opacity-90"
                            >
                              Recusar
                            </button>
                            <button
                              type="button"
                              disabled={busyRideId === ride.id}
                              onClick={() => handleAccept(ride.id)}
                              className="min-h-[44px] rounded-xl bg-[#2563EB] text-white text-xs font-bold hover:bg-[#1D4ED8] disabled:opacity-60"
                            >
                              {busyRideId === ride.id ? 'Aceitando...' : 'Aceitar corrida'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      )}

      {/* TAB: EARNINGS & HISTORY */}
      {tab === 'earnings' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="pm-card border rounded-2xl p-5">
              <p className="text-xs pm-text-muted">Total recebido (últimas 24h)</p>
              <p className="font-mono text-2xl font-bold tabular-nums mt-1">
                {formatBRL(totalEarnings)}
              </p>
            </div>
            <div className="pm-card border rounded-2xl p-5">
              <p className="text-xs pm-text-muted">Corridas finalizadas</p>
              <p className="font-mono text-2xl font-bold tabular-nums mt-1">
                {completedRides.length}
              </p>
            </div>
            <div className="pm-card border rounded-2xl p-5">
              <p className="text-xs pm-text-muted">Nota média</p>
              <p className="font-mono text-2xl font-bold tabular-nums mt-1">
                {driver.rating.toFixed(1)} / 5.0
              </p>
            </div>
          </div>

          <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="font-display text-lg font-bold">
                Histórico de corridas do motorista
              </h2>
              <p className="text-xs pm-text-muted mt-0.5">
                Histórico das últimas 24h · Corridas finalizadas ou canceladas são apagadas automaticamente após 24 horas para economizar dados.
              </p>
            </div>
            {driverRides.length === 0 ? (
              <p className="text-sm pm-text-muted py-8 text-center">
                Nenhuma corrida atendida ainda.
              </p>
            ) : (
              <div className="divide-y divide-[var(--pm-border)]">
                {driverRides.map((ride) => {
                  const ttlLabel = formatRemainingHistoryTtlBR(ride);
                  return (
                  <div
                    key={ride.id}
                    className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs pm-text-muted">
                        <strong className="text-[var(--pm-text)]">
                          {RIDE_STATUS_LABELS[ride.status]}
                        </strong>
                        <span aria-hidden="true">·</span>
                        <span>{formatDateTimeBR(ride.createdAt)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{ride.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'}</span>
                        {ttlLabel && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              data-testid="driver-ride-history-ttl"
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400"
                            >
                              <Clock className="w-3 h-3" />
                              {ttlLabel}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-sm font-semibold">
                        {ride.origin.address} → {ride.destination.address}
                      </p>
                      <p className="text-xs pm-text-muted">Passageiro: {ride.passengerName}</p>
                    </div>
                    <span className="font-mono text-base font-bold tabular-nums">
                      {formatBRL(ride.finalPrice ?? ride.estimatedPrice)}
                    </span>
                  </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB: VEHICLE */}
      {tab === 'vehicle' && (
        <form
          onSubmit={handleVehicleSubmit}
          className="max-w-xl pm-card border rounded-2xl p-5 sm:p-6 space-y-4"
        >
          <div>
            <h2 className="font-display text-lg font-bold">Cadastro do veículo</h2>
            <p className="text-xs pm-text-muted mt-0.5">
              Estes dados são exibidos ao passageiro quando você aceita uma corrida.
            </p>
          </div>

          {vehicleFeedback && (
            <p className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {vehicleFeedback}
            </p>
          )}

          <div className="space-y-2">
            <p className="text-xs font-semibold pm-text-muted">Categoria de atendimento</p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="driver-vehicle-car"
                onClick={() => setVehicleType('car')}
                className={`min-h-[46px] px-3 rounded-xl border text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                  vehicleType === 'car'
                    ? 'border-[#2563EB] bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-300'
                    : 'pm-subcard pm-text-muted hover:opacity-90'
                }`}
              >
                <Car className="w-4 h-4" />
                Carro
              </button>
              <button
                type="button"
                data-testid="driver-vehicle-moto"
                onClick={() => setVehicleType('moto')}
                className={`min-h-[46px] px-3 rounded-xl border text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                  vehicleType === 'moto'
                    ? 'border-[#2563EB] bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-300'
                    : 'pm-subcard pm-text-muted hover:opacity-90'
                }`}
              >
                <Bike className="w-4 h-4" />
                Moto (Mototáxi)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="v-brand" className="block text-xs font-semibold pm-text-muted mb-1">
                Marca
              </label>
              <input
                id="v-brand"
                type="text"
                required
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
              />
            </div>
            <div>
              <label htmlFor="v-model" className="block text-xs font-semibold pm-text-muted mb-1">
                Modelo
              </label>
              <input
                id="v-model"
                type="text"
                required
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
              />
            </div>
            <div>
              <label htmlFor="v-color" className="block text-xs font-semibold pm-text-muted mb-1">
                Cor
              </label>
              <input
                id="v-color"
                type="text"
                required
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
              />
            </div>
            <div>
              <label htmlFor="v-plate" className="block text-xs font-semibold pm-text-muted mb-1">
                Placa
              </label>
              <input
                id="v-plate"
                type="text"
                required
                value={plate}
                onChange={(e) => setPlate(normalizePlate(e.target.value))}
                className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono uppercase"
              />
            </div>
            <div>
              <label htmlFor="v-year" className="block text-xs font-semibold pm-text-muted mb-1">
                Ano
              </label>
              <input
                id="v-year"
                type="number"
                required
                min={1995}
                max={2030}
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
              />
            </div>
          </div>

          <p className="text-xs pm-text-muted pm-subcard border rounded-xl p-3.5 leading-relaxed">
            {BETA_COMPLIANCE_NOTICE}
          </p>

          <button
            type="submit"
            className="w-full min-h-[46px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] transition-colors"
          >
            Salvar dados do veículo
          </button>
        </form>
      )}

      {/* TAB: NOTIFICATIONS */}
      {tab === 'notifications' && (
        <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold">
              Notificações do motorista
            </h2>
            <p className="text-xs pm-text-muted mt-0.5">
              Novas solicitações, cancelamentos e avisos. Notificações são apagadas automaticamente após 24 horas para economizar dados.
            </p>
          </div>

          <PushNotificationPanel
            pushTokens={pushTokens}
            onRegisterWebPush={onRegisterPushToken}
            onRegisterExpoToken={onRegisterExpoToken}
            onSendTestPush={onSendTestPush}
          />

          {notifications.length === 0 ? (
            <p className="text-sm pm-text-muted py-8 text-center">Sem notificações no momento.</p>
          ) : (
            <div className="divide-y divide-[var(--pm-border)]">
              {notifications.map((n) => {
                const ttlLabel = formatRemainingNotificationTtlBR(n);
                return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    if (!n.read) onMarkNotificationRead(n.id);
                    setTab('operation');
                  }}
                  className={`w-full text-left py-4 px-3 rounded-xl flex items-start justify-between gap-4 ${
                    n.read
                      ? 'hover:bg-black/5 dark:hover:bg-white/5'
                      : 'bg-[#2563EB]/10 hover:bg-[#2563EB]/15'
                  }`}
                >
                  <div className="space-y-1">
                    <p className="text-sm font-semibold">{n.title}</p>
                    <p className="text-xs pm-text-muted">{n.body}</p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] pm-text-muted">
                      <span>{formatDateTimeBR(n.createdAt)}</span>
                      {ttlLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            data-testid="driver-notif-ttl"
                            className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400"
                          >
                            <Clock className="w-3 h-3" />
                            {ttlLabel}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  {!n.read && (
                    <span className="text-[11px] font-semibold text-[#2563EB] dark:text-blue-400">
                      Nova
                    </span>
                  )}
                </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB: PROFILE */}
      {tab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleProfileSubmit}
            className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold">Perfil do motorista</h2>
            {profileSavedMsg && (
              <p className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3">
                {profileSavedMsg}
              </p>
            )}
            <div>
              <label htmlFor="d-name" className="block text-xs font-semibold pm-text-muted mb-1">
                Nome completo
              </label>
              <input
                id="d-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
              />
            </div>
            <div>
              <label htmlFor="d-phone" className="block text-xs font-semibold pm-text-muted mb-1">
                Telefone
              </label>
              <input
                id="d-phone"
                type="tel"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="d-pix-key"
                className="block text-xs font-semibold pm-text-muted mb-1 flex items-center gap-1.5"
              >
                <KeyRound className="w-3.5 h-3.5 text-emerald-500" />
                Chave Pix para recebimento direto
              </label>
              <input
                id="d-pix-key"
                data-testid="driver-pix-input"
                type="text"
                maxLength={140}
                value={editPixKey}
                onChange={(e) => setEditPixKey(e.target.value)}
                placeholder="CPF, telefone, e-mail ou chave aleatória"
                className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
              />
              <p className="text-[11px] pm-text-muted mt-1">
                Exibida com botão &quot;Copiar chave Pix&quot; para o passageiro ao finalizar corridas no Pix.
              </p>
            </div>
            <button
              type="submit"
              data-testid="save-driver-pix-btn"
              className="w-full min-h-[44px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] active:scale-[0.98] transition-all"
            >
              Salvar perfil e chave Pix
            </button>

            <div className="pt-3 border-t pm-divider flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setOpenLegalDoc('terms')}
                className="min-h-[38px] px-3.5 rounded-xl border pm-subcard text-xs font-semibold active:scale-[0.98] transition-all"
              >
                Termos de Uso
              </button>
              <button
                type="button"
                onClick={() => setOpenLegalDoc('privacy')}
                className="min-h-[38px] px-3.5 rounded-xl border pm-subcard text-xs font-semibold active:scale-[0.98] transition-all"
              >
                Política de Privacidade
              </button>
            </div>
          </form>

          {theme && onToggleTheme && (
            <section className="pm-card border rounded-2xl p-5 flex items-center justify-between gap-4 self-start">
              <div>
                <h2 className="font-display text-sm font-bold">Aparência do aplicativo</h2>
                <p className="text-xs pm-text-muted mt-0.5">
                  {theme === 'dark'
                    ? 'Modo escuro ativo para dirigir com conforto à noite e de dia.'
                    : 'Modo claro ativo com contraste suave.'}
                </p>
              </div>
              <ThemeToggleButton theme={theme} onToggle={onToggleTheme} variant="surface" />
            </section>
          )}
        </div>
      )}

      {/* Driver Cancel Modal */}
      {cancelModalOpen && activeRide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cancelar corrida com justificativa"
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
        >
          <div className="pm-card border rounded-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="font-display text-lg font-bold">
              Justificativa de cancelamento
            </h3>
            <div className="space-y-2">
              {DRIVER_CANCEL_REASONS.map((reason) => (
                <label
                  key={reason}
                  className="flex items-center gap-2.5 p-3 rounded-xl border pm-subcard text-sm cursor-pointer hover:opacity-95"
                >
                  <input
                    type="radio"
                    name="driver-cancel-reason"
                    checked={cancelReason === reason}
                    onChange={() => setCancelReason(reason)}
                  />
                  <span>{reason}</span>
                </label>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => setCancelModalOpen(false)}
                className="min-h-[44px] rounded-xl border pm-subcard text-sm font-semibold"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={handleConfirmCancel}
                className="min-h-[44px] rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700"
              >
                Confirmar cancelamento
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        aria-label="Navegação do motorista"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0F172A]/95 dark:bg-[#0B111C]/95 backdrop-blur-md border-t border-slate-800 grid grid-cols-5 min-h-16 pt-1 safe-pb"
      >
        {[
          { id: 'operation' as const, label: 'Ao vivo', icon: Navigation },
          { id: 'earnings' as const, label: 'Ganhos', icon: History },
          { id: 'vehicle' as const, label: 'Veículo', icon: Car },
          { id: 'notifications' as const, label: 'Avisos', icon: Bell },
          { id: 'profile' as const, label: 'Perfil', icon: User },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold active:scale-95 transition-transform ${
                active ? 'text-blue-400' : 'text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {openLegalDoc && (
        <LegalDocumentPage
          type={openLegalDoc}
          onClose={() => setOpenLegalDoc(null)}
          onSwitchType={setOpenLegalDoc}
        />
      )}
    </div>
  );
}
