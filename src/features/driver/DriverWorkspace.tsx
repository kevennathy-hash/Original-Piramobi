import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Car,
  CheckCircle2,
  Clock,
  DollarSign,
  ExternalLink,
  History,
  MapPin,
  Navigation,
  Power,
  Star,
  User,
  XCircle,
} from 'lucide-react';
import { LegalDocumentPage, type LegalDocType } from '../../components/LegalDocumentModal';
import { OpenStreetMapView } from '../../components/OpenStreetMapView';
import { PushNotificationPanel } from '../../components/PushNotificationPanel';
import {
  BETA_COMPLIANCE_NOTICE,
  DRIVER_CANCEL_REASONS,
  RIDE_STATUS_DESCRIPTIONS,
  RIDE_STATUS_LABELS,
} from '../../constants';
import { useGeolocation } from '../../hooks/useGeolocation';
import { useRoadRoute } from '../../hooks/useRoadRoute';
import type {
  AppNotification,
  DriverProfile,
  OnlineDriverPresence,
  PushTokenRecord,
  Ride,
  RideStatus,
  UserProfile,
  Vehicle,
} from '../../types';
import {
  isPickupApproachPhase,
  isWithinSameCity,
} from '../../utils/mapFraming';
import {
  buildGoogleMapsDirectionsUrl,
  buildWazeNavigationUrl,
  formatBRL,
  formatDateTimeBR,
  getNextDriverStatus,
  isActiveRideStatus,
  isValidBrazilianPlate,
  normalizePlate,
} from '../../utils/rideEngine';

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
  onMarkNotificationRead: (id: string) => Promise<void>;
  onRegisterPushToken: () => Promise<void>;
  onRegisterExpoToken: (expoToken: string) => Promise<void>;
  onSendTestPush: () => Promise<{ ok: boolean; message: string }>;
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
  onMarkNotificationRead,
  onRegisterPushToken,
  onRegisterExpoToken,
  onSendTestPush,
}: DriverWorkspaceProps) {
  const [tab, setTab] = useState<DriverTab>('operation');
  const [openLegalDoc, setOpenLegalDoc] = useState<LegalDocType | null>(null);
  const geo = useGeolocation(driver.online);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [busyRideId, setBusyRideId] = useState<string | null>(null);

  // Cancel modal
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState(DRIVER_CANCEL_REASONS[0]);

  // Vehicle form
  const [brand, setBrand] = useState(vehicle?.brand || '');
  const [model, setModel] = useState(vehicle?.model || '');
  const [color, setColor] = useState(vehicle?.color || '');
  const [plate, setPlate] = useState(vehicle?.plate || '');
  const [year, setYear] = useState(String(vehicle?.year || 2023));
  const [vehicleFeedback, setVehicleFeedback] = useState<string | null>(null);

  // Profile form
  const [editName, setEditName] = useState(user.name);
  const [editPhone, setEditPhone] = useState(user.phone);
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);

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

  const eligibleOpenRides = useMemo(() => {
    if (!driver.online || activeRide) return [];
    return openRides.filter((r) => {
      if (r.passengerId === user.uid) return false;
      if (r.declinedBy?.includes(user.uid)) return false;
      if (r.expiresAt && r.expiresAt < nowMs) return false;
      return true;
    });
  }, [driver.online, activeRide, openRides, user.uid, nowMs]);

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
      brand: brand.trim(),
      model: model.trim(),
      color: color.trim(),
      plate: normalizePlate(plate),
      year: Number(year),
    });
    setVehicleFeedback('Dados do veículo salvos com sucesso.');
  };

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSavedMsg(null);
    await onUpdateProfile({ name: editName, phone: editPhone });
    setProfileSavedMsg('Perfil do motorista atualizado.');
  };

  const nextAction = activeRide ? getNextDriverStatus(activeRide.status) : null;

  return (
    <div className="pb-24 lg:pb-10">
      {/* Desktop Sub-Nav Tabs */}
      <div className="hidden lg:flex items-center gap-2 mb-6 border-b border-slate-200 pb-3">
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
                  ? 'bg-[#0A0D14] text-white'
                  : 'text-slate-600 hover:text-[#0A0D14] hover:bg-slate-100'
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
              <div className="bg-white border border-slate-200 rounded-2xl p-4">
                <p className="text-xs text-slate-500">Disponibilidade</p>
                <p
                  className={`font-display text-base font-bold mt-1 ${
                    driver.online ? 'text-emerald-700' : 'text-slate-600'
                  }`}
                >
                  {activeRide ? 'Em corrida' : driver.online ? 'Online' : 'Offline'}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-4">
                <p className="text-xs text-slate-500">Ganhos totais</p>
                <p className="font-mono text-base font-bold text-[#0A0D14] tabular-nums mt-1">
                  {formatBRL(totalEarnings)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-4">
                <p className="text-xs text-slate-500">Avaliação</p>
                <p className="font-mono text-base font-bold text-[#0A0D14] tabular-nums mt-1 flex items-center gap-1">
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
            <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#0A0D14]">
                    {driver.online ? 'Você está online' : 'Você está offline'}
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Base: Pirapemas - MA ·{' '}
                    {vehicle
                      ? `${vehicle.brand} ${vehicle.model} · ${vehicle.plate}`
                      : 'Nenhum veículo cadastrado'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(activeRide)}
                  onClick={() =>
                    onToggleOnline(
                      !driver.online,
                      { lat: geo.lat, lng: geo.lng },
                      geo.source === 'gps'
                    )
                  }
                  className={`min-h-[48px] px-5 rounded-xl text-sm font-bold flex items-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap ${
                    driver.online
                      ? 'bg-red-50 border border-red-200 text-red-700 hover:bg-red-100'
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
                  className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900"
                >
                  {actionMsg}
                </div>
              )}
            </section>

            {/* Active Ride Control Card */}
            {activeRide ? (
              <section
                aria-label="Controle da corrida em andamento"
                className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#2563EB]">
                      Corrida ativa · #{activeRide.id.slice(-6)}
                    </p>
                    <h3 className="font-display text-xl font-bold text-[#0A0D14] mt-0.5">
                      {RIDE_STATUS_LABELS[activeRide.status]}
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">
                      {RIDE_STATUS_DESCRIPTIONS[activeRide.status]}
                    </p>
                  </div>
                  <span className="font-mono text-lg font-bold text-[#0A0D14] tabular-nums">
                    {formatBRL(activeRide.estimatedPrice)}
                  </span>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-sm">
                  <p className="text-xs font-semibold text-slate-500">
                    Passageiro: <span className="text-[#0A0D14]">{activeRide.passengerName}</span> ·{' '}
                    {(activeRide.passengerCount ?? 1) === 1
                      ? '1 pessoa'
                      : `${activeRide.passengerCount} pessoas`}{' '}
                    · {activeRide.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'}
                  </p>
                  <div className="flex items-start gap-2">
                    <MapPin className="w-4 h-4 text-[#0A0D14] shrink-0 mt-0.5" />
                    <span className="text-xs text-slate-800">{activeRide.origin.address}</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <Navigation className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                    <span className="text-xs text-slate-800">{activeRide.destination.address}</span>
                  </div>
                </div>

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
                    className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-[#0A0D14] flex items-center justify-center gap-1.5 hover:bg-slate-50"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#2563EB]" />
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
                    className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-[#0A0D14] flex items-center justify-center gap-1.5 hover:bg-slate-50"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#2563EB]" />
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
                  className="w-full min-h-[44px] rounded-xl border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 transition-colors flex items-center justify-center gap-1.5"
                >
                  <XCircle className="w-4 h-4" />
                  Cancelar com justificativa
                </button>
              </section>
            ) : (
              /* Incoming Ride Requests List */
              <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base font-bold text-[#0A0D14]">
                    Solicitações disponíveis
                  </h3>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {eligibleOpenRides.length} pendente{eligibleOpenRides.length === 1 ? '' : 's'}
                  </span>
                </div>

                {!driver.online ? (
                  <p className="text-sm text-slate-500 py-6 text-center">
                    Fique online para receber solicitações de corridas particulares em tempo real.
                  </p>
                ) : eligibleOpenRides.length === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">
                    Nenhuma solicitação aberta no momento. Aguardando passageiros...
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
                          className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-bold text-[#0A0D14]">
                                {ride.passengerName}
                              </p>
                              <p className="text-xs text-slate-500 tabular-nums">
                                ~{ride.distanceKm.toFixed(1)} km ·{' '}
                                {(ride.passengerCount ?? 1) === 1
                                  ? '1 pessoa'
                                  : `${ride.passengerCount} pessoas`}{' '}
                                · {ride.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'}
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="font-mono text-lg font-bold text-[#0A0D14] tabular-nums">
                                {formatBRL(ride.estimatedPrice)}
                              </p>
                              {remainingSec !== null && (
                                <p className="font-mono text-[11px] text-amber-700 tabular-nums flex items-center justify-end gap-1">
                                  <Clock className="w-3 h-3" />
                                  {remainingSec}s
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="space-y-1.5 text-xs text-slate-700">
                            <p>
                              <strong>Origem:</strong> {ride.origin.address}
                            </p>
                            <p>
                              <strong>Destino:</strong> {ride.destination.address}
                            </p>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5 pt-1">
                            <button
                              type="button"
                              onClick={() => onDeclineRide(ride.id)}
                              className="min-h-[44px] rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100"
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
            <div className="bg-white border border-slate-200 rounded-2xl p-5">
              <p className="text-xs text-slate-500">Total recebido (concluídas)</p>
              <p className="font-mono text-2xl font-bold text-[#0A0D14] tabular-nums mt-1">
                {formatBRL(totalEarnings)}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-5">
              <p className="text-xs text-slate-500">Corridas finalizadas</p>
              <p className="font-mono text-2xl font-bold text-[#0A0D14] tabular-nums mt-1">
                {completedRides.length}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-5">
              <p className="text-xs text-slate-500">Nota média</p>
              <p className="font-mono text-2xl font-bold text-[#0A0D14] tabular-nums mt-1">
                {driver.rating.toFixed(1)} / 5.0
              </p>
            </div>
          </div>

          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-[#0A0D14]">
              Histórico de corridas do motorista
            </h2>
            {driverRides.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                Nenhuma corrida atendida ainda.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {driverRides.map((ride) => (
                  <div
                    key={ride.id}
                    className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="space-y-1">
                      <p className="text-xs text-slate-500">
                        <strong className="text-[#0A0D14]">
                          {RIDE_STATUS_LABELS[ride.status]}
                        </strong>{' '}
                        · {formatDateTimeBR(ride.createdAt)} ·{' '}
                        {ride.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'}
                      </p>
                      <p className="text-sm font-semibold text-[#0A0D14]">
                        {ride.origin.address} → {ride.destination.address}
                      </p>
                      <p className="text-xs text-slate-500">Passageiro: {ride.passengerName}</p>
                    </div>
                    <span className="font-mono text-base font-bold text-[#0A0D14] tabular-nums">
                      {formatBRL(ride.finalPrice ?? ride.estimatedPrice)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB: VEHICLE */}
      {tab === 'vehicle' && (
        <form
          onSubmit={handleVehicleSubmit}
          className="max-w-xl bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4"
        >
          <div>
            <h2 className="font-display text-lg font-bold text-[#0A0D14]">Cadastro do veículo</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Estes dados são exibidos ao passageiro quando você aceita uma corrida.
            </p>
          </div>

          {vehicleFeedback && (
            <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {vehicleFeedback}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="v-brand" className="block text-xs font-semibold text-slate-700 mb-1">
                Marca
              </label>
              <input
                id="v-brand"
                type="text"
                required
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label htmlFor="v-model" className="block text-xs font-semibold text-slate-700 mb-1">
                Modelo
              </label>
              <input
                id="v-model"
                type="text"
                required
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label htmlFor="v-color" className="block text-xs font-semibold text-slate-700 mb-1">
                Cor
              </label>
              <input
                id="v-color"
                type="text"
                required
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label htmlFor="v-plate" className="block text-xs font-semibold text-slate-700 mb-1">
                Placa
              </label>
              <input
                id="v-plate"
                type="text"
                required
                value={plate}
                onChange={(e) => setPlate(normalizePlate(e.target.value))}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono uppercase"
              />
            </div>
            <div>
              <label htmlFor="v-year" className="block text-xs font-semibold text-slate-700 mb-1">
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
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono"
              />
            </div>
          </div>

          <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3.5 leading-relaxed">
            {BETA_COMPLIANCE_NOTICE}
          </p>

          <button
            type="submit"
            className="w-full min-h-[46px] rounded-xl bg-[#0A0D14] text-white text-sm font-semibold hover:bg-slate-800 transition-colors"
          >
            Salvar dados do veículo
          </button>
        </form>
      )}

      {/* TAB: NOTIFICATIONS */}
      {tab === 'notifications' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0A0D14]">
              Notificações do motorista
            </h2>
            <p className="text-xs text-slate-500">
              Novas solicitações, cancelamentos e avisos operacionais em tempo real.
            </p>
          </div>

          <PushNotificationPanel
            pushTokens={pushTokens}
            onRegisterWebPush={onRegisterPushToken}
            onRegisterExpoToken={onRegisterExpoToken}
            onSendTestPush={onSendTestPush}
          />

          {notifications.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">Sem notificações no momento.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {notifications.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    if (!n.read) onMarkNotificationRead(n.id);
                    setTab('operation');
                  }}
                  className={`w-full text-left py-4 px-3 rounded-xl flex items-start justify-between gap-4 ${
                    n.read ? 'hover:bg-slate-50' : 'bg-blue-50/50 hover:bg-blue-50'
                  }`}
                >
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[#0A0D14]">{n.title}</p>
                    <p className="text-xs text-slate-600">{n.body}</p>
                    <p className="text-[11px] text-slate-500">{formatDateTimeBR(n.createdAt)}</p>
                  </div>
                  {!n.read && <span className="text-[11px] font-semibold text-[#2563EB]">Nova</span>}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB: PROFILE */}
      {tab === 'profile' && (
        <form
          onSubmit={handleProfileSubmit}
          className="max-w-xl bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-bold text-[#0A0D14]">Perfil do motorista</h2>
          {profileSavedMsg && (
            <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
              {profileSavedMsg}
            </p>
          )}
          <div>
            <label htmlFor="d-name" className="block text-xs font-semibold text-slate-700 mb-1">
              Nome completo
            </label>
            <input
              id="d-name"
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label htmlFor="d-phone" className="block text-xs font-semibold text-slate-700 mb-1">
              Telefone
            </label>
            <input
              id="d-phone"
              type="tel"
              value={editPhone}
              onChange={(e) => setEditPhone(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <button
            type="submit"
            className="w-full min-h-[44px] rounded-xl bg-[#0A0D14] text-white text-sm font-semibold hover:bg-slate-800 active:scale-[0.98] transition-all"
          >
            Salvar perfil
          </button>

          <div className="pt-3 border-t border-slate-100 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setOpenLegalDoc('terms')}
              className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-[#0A0D14] active:scale-[0.98] transition-all"
            >
              Termos de Uso
            </button>
            <button
              type="button"
              onClick={() => setOpenLegalDoc('privacy')}
              className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-[#0A0D14] active:scale-[0.98] transition-all"
            >
              Política de Privacidade
            </button>
          </div>
        </form>
      )}

      {/* Driver Cancel Modal */}
      {cancelModalOpen && activeRide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cancelar corrida com justificativa"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-slate-200">
            <h3 className="font-display text-lg font-bold text-[#0A0D14]">
              Justificativa de cancelamento
            </h3>
            <div className="space-y-2">
              {DRIVER_CANCEL_REASONS.map((reason) => (
                <label
                  key={reason}
                  className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 text-sm cursor-pointer hover:bg-slate-50"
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
                className="min-h-[44px] rounded-xl border border-slate-300 text-sm font-semibold text-[#0A0D14]"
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
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5 min-h-16 pt-1 safe-pb"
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
                active ? 'text-[#2563EB]' : 'text-slate-500'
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
