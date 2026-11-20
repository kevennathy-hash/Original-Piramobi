import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Car,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  HelpCircle,
  History,
  Home,
  MapPin,
  Navigation,
  Phone,
  Star,
  User,
  Users,
  XCircle,
} from 'lucide-react';
import { LegalDocumentPage, type LegalDocType } from '../../components/LegalDocumentModal';
import { OpenStreetMapView } from '../../components/OpenStreetMapView';
import { PushNotificationPanel } from '../../components/PushNotificationPanel';
import {
  MARANHAO_DESTINATIONS,
  PASSENGER_CANCEL_REASONS,
  PIRAPEMAS_ORIGIN_POINTS,
  RIDE_STATUS_DESCRIPTIONS,
  RIDE_STATUS_LABELS,
} from '../../constants';
import { useGeolocation } from '../../hooks/useGeolocation';
import { useRoadRoute } from '../../hooks/useRoadRoute';
import {
  findMatchingMaranhaoDestination,
  formatDurationBR,
  formatFullAddressBR,
  geocodeMaranhaoAddress,
  geocodeStructuredMaranhaoAddress,
  normalizeSearchText,
} from '../../services/routingService';
import type {
  AppNotification,
  GeoPointData,
  OnlineDriverPresence,
  PaymentMethod,
  PushTokenRecord,
  Ride,
  TariffSettings,
  UserProfile,
} from '../../types';
import {
  isPickupApproachPhase,
  isWithinSameCity,
} from '../../utils/mapFraming';
import {
  buildGoogleMapsDirectionsUrl,
  buildWazeNavigationUrl,
  calculateEstimatedFare,
  calculateHaversineKm,
  estimateDurationMinutesFromKm,
  formatBRL,
  formatDateTimeBR,
  isActiveRideStatus,
} from '../../utils/rideEngine';

type PassengerTab = 'home' | 'history' | 'notifications' | 'profile';

interface PassengerWorkspaceProps {
  user: UserProfile;
  rides: Ride[];
  notifications: AppNotification[];
  pushTokens: PushTokenRecord[];
  onlineDrivers: OnlineDriverPresence[];
  settings: TariffSettings;
  onRequestRide: (params: {
    origin: GeoPointData;
    destination: GeoPointData;
    distanceKm: number;
    passengerCount?: number;
    estimatedPrice: number;
    paymentMethod: PaymentMethod;
  }) => Promise<void>;
  onCancelRide: (rideId: string, reason: string) => Promise<void>;
  onSubmitRating: (params: {
    rideId: string;
    driverId: string;
    score: number;
    comment: string;
  }) => Promise<void>;
  onMarkNotificationRead: (id: string) => Promise<void>;
  onUpdateProfile: (updates: { name: string; phone: string }) => Promise<void>;
  onRegisterPushToken: () => Promise<void>;
  onRegisterExpoToken: (expoToken: string) => Promise<void>;
  onSendTestPush: () => Promise<{ ok: boolean; message: string }>;
}

export function PassengerWorkspace({
  user,
  rides,
  notifications,
  pushTokens,
  onlineDrivers,
  settings,
  onRequestRide,
  onCancelRide,
  onSubmitRating,
  onMarkNotificationRead,
  onUpdateProfile,
  onRegisterPushToken,
  onRegisterExpoToken,
  onSendTestPush,
}: PassengerWorkspaceProps) {
  const [tab, setTab] = useState<PassengerTab>('home');
  const [openLegalDoc, setOpenLegalDoc] = useState<LegalDocType | null>(null);
  const geo = useGeolocation(false);

  // Origin structured address (Pirapemas - MA) — starts blank for customer input
  const [originStreet, setOriginStreet] = useState('');
  const [originNumber, setOriginNumber] = useState('');
  const [originNeighborhood, setOriginNeighborhood] = useState('');
  const [originCoords, setOriginCoords] = useState({
    lat: PIRAPEMAS_ORIGIN_POINTS[0].lat,
    lng: PIRAPEMAS_ORIGIN_POINTS[0].lng,
  });

  // Destination structured address (any city in Maranhão) — starts blank for customer input
  const [destCity, setDestCity] = useState('');
  const [destStreet, setDestStreet] = useState('');
  const [destNumber, setDestNumber] = useState('');
  const [destNeighborhood, setDestNeighborhood] = useState('');
  const [destCoords, setDestCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [geocodingDest, setGeocodingDest] = useState(false);
  const [passengerCount, setPassengerCount] = useState(1);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('pix');

  const originAddress = useMemo(
    () =>
      formatFullAddressBR({
        street: originStreet,
        number: originNumber,
        neighborhood: originNeighborhood,
        city: 'Pirapemas - MA',
      }),
    [originStreet, originNumber, originNeighborhood]
  );

  const destAddress = useMemo(
    () =>
      formatFullAddressBR({
        street: destStreet,
        number: destNumber,
        neighborhood: destNeighborhood,
        city: destCity,
      }),
    [destStreet, destNumber, destNeighborhood, destCity]
  );

  const filteredMaranhaoCities = useMemo(() => {
    const q = normalizeSearchText(destCity);
    if (!q || q.length < 2) return MARANHAO_DESTINATIONS.slice(0, 8);
    const matches = MARANHAO_DESTINATIONS.filter((c) =>
      normalizeSearchText(c.address).includes(q)
    );
    return (matches.length > 0 ? matches : MARANHAO_DESTINATIONS).slice(0, 8);
  }, [destCity]);

  // Automatically geocode Origin street/number/neighborhood in Pirapemas - MA
  useEffect(() => {
    if (!originStreet.trim() && !originNeighborhood.trim()) return;
    if (originStreet.startsWith('GPS (') || originStreet.startsWith('Minha localização')) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const resolved = await geocodeStructuredMaranhaoAddress(
        {
          street: originStreet,
          number: originNumber,
          neighborhood: originNeighborhood,
          city: 'Pirapemas - MA',
        },
        controller.signal,
        PIRAPEMAS_ORIGIN_POINTS[0]
      );
      if (!controller.signal.aborted && resolved) {
        setOriginCoords({ lat: resolved.lat, lng: resolved.lng });
      }
    }, 700);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [originStreet, originNumber, originNeighborhood]);

  // Automatically resolve Destination coordinates from city + optional street/number/neighborhood
  useEffect(() => {
    const matchedCity = findMatchingMaranhaoDestination(destCity, MARANHAO_DESTINATIONS);
    const hasStreetDetails = Boolean(destStreet.trim() || destNeighborhood.trim());

    if (matchedCity && !hasStreetDetails) {
      setDestCoords({ lat: matchedCity.lat, lng: matchedCity.lng });
      setGeocodingDest(false);
      return;
    }

    if (matchedCity) {
      // Immediately move map to the matched city while refining exact street via Nominatim
      setDestCoords({ lat: matchedCity.lat, lng: matchedCity.lng });
    }

    if (destCity.trim().length < 3 && !hasStreetDetails) {
      if (!destCity.trim()) {
        setDestCoords(null);
      }
      setGeocodingDest(false);
      return;
    }

    const controller = new AbortController();
    setGeocodingDest(true);
    const timer = window.setTimeout(async () => {
      const geoResult = hasStreetDetails
        ? await geocodeStructuredMaranhaoAddress(
            {
              street: destStreet,
              number: destNumber,
              neighborhood: destNeighborhood,
              city: matchedCity ? matchedCity.address : destCity,
            },
            controller.signal,
            matchedCity
          )
        : await geocodeMaranhaoAddress(destCity, controller.signal);

      if (!controller.signal.aborted) {
        if (geoResult) {
          setDestCoords({ lat: geoResult.lat, lng: geoResult.lng });
        }
        setGeocodingDest(false);
      }
    }, 650);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [destCity, destStreet, destNumber, destNeighborhood]);
  const [requesting, setRequesting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Cancel modal state
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState(PASSENGER_CANCEL_REASONS[0]);

  // Rating modal state
  const [ratingRide, setRatingRide] = useState<Ride | null>(null);
  const [ratingScore, setRatingScore] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [submittingRating, setSubmittingRating] = useState(false);

  // Profile edit state
  const [editName, setEditName] = useState(user.name);
  const [editPhone, setEditPhone] = useState(user.phone);
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);

  const activeRide = useMemo(
    () => rides.find((r) => isActiveRideStatus(r.status)) || null,
    [rides]
  );

  const lastCompletedRide = useMemo(
    () => rides.find((r) => r.status === 'completed') || null,
    [rides]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const routeOrigin = activeRide ? activeRide.origin : originCoords;
  const routeDestination = activeRide ? activeRide.destination : destCoords;
  const { route: roadRoute, loading: routeLoading } = useRoadRoute(routeOrigin, routeDestination);

  const shouldFetchApproachRoute = Boolean(
    activeRide?.driverLocation &&
      isPickupApproachPhase(activeRide.status) &&
      isWithinSameCity(activeRide.driverLocation, activeRide.origin)
  );
  const { route: approachRoadRoute } = useRoadRoute(
    shouldFetchApproachRoute ? activeRide?.driverLocation : null,
    shouldFetchApproachRoute ? activeRide?.origin : null
  );

  const estimatedDistanceKm = useMemo(() => {
    if (!destCoords) return null;
    return roadRoute?.distanceKm ?? calculateHaversineKm(originCoords, destCoords);
  }, [roadRoute, originCoords, destCoords]);

  const estimatedDurationMinutes = useMemo(() => {
    if (estimatedDistanceKm === null) return 0;
    return roadRoute?.durationMinutes ?? estimateDurationMinutesFromKm(estimatedDistanceKm);
  }, [roadRoute, estimatedDistanceKm]);

  const estimatedPrice = useMemo(() => {
    if (estimatedDistanceKm === null) return null;
    return calculateEstimatedFare(
      estimatedDistanceKm,
      settings,
      estimatedDurationMinutes,
      passengerCount
    );
  }, [estimatedDistanceKm, estimatedDurationMinutes, passengerCount, settings]);

  const handleUseCurrentGpsAsOrigin = async () => {
    setFormError(null);
    const result = await geo.requestLocation();
    if (!result.ok) {
      if (result.error) setFormError(result.error);
      return;
    }
    setOriginCoords({ lat: result.lat, lng: result.lng });
    setOriginStreet(`Minha localização (${result.lat.toFixed(5)}, ${result.lng.toFixed(5)})`);
    setOriginNumber('');
    setOriginNeighborhood('');
  };

  const handleCreateRide = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!destCity.trim() || !destCoords || estimatedDistanceKm === null || estimatedPrice === null) {
      setFormError('Informe a cidade de destino no Maranhão para calcular a rota e solicitar a corrida.');
      return;
    }
    if (originAddress.trim().length < 3 || destAddress.trim().length < 3) {
      setFormError('Informe o endereço de origem e o endereço de destino.');
      return;
    }
    if (originAddress.trim().toLowerCase() === destAddress.trim().toLowerCase()) {
      setFormError('O destino deve ser diferente da origem.');
      return;
    }
    setRequesting(true);
    try {
      await onRequestRide({
        origin: { address: originAddress.trim(), ...originCoords },
        destination: { address: destAddress.trim(), ...destCoords },
        distanceKm: estimatedDistanceKm,
        passengerCount,
        estimatedPrice,
        paymentMethod,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao solicitar corrida.');
    } finally {
      setRequesting(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!activeRide) return;
    await onCancelRide(activeRide.id, cancelReason);
    setCancelModalOpen(false);
  };

  const handleConfirmRating = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ratingRide || !ratingRide.driverId) return;
    setSubmittingRating(true);
    try {
      await onSubmitRating({
        rideId: ratingRide.id,
        driverId: ratingRide.driverId,
        score: ratingScore,
        comment: ratingComment,
      });
      setRatingRide(null);
      setRatingScore(5);
      setRatingComment('');
    } finally {
      setSubmittingRating(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSavedMsg(null);
    await onUpdateProfile({ name: editName, phone: editPhone });
    setProfileSavedMsg('Informações pessoais atualizadas com sucesso.');
  };

  return (
    <div className="pb-24 lg:pb-10">
      {/* Desktop Sub-Nav Tabs */}
      <div className="hidden lg:flex items-center gap-2 mb-6 border-b border-slate-200 pb-3">
        {[
          { id: 'home' as const, label: 'Início', icon: Home },
          { id: 'history' as const, label: `Histórico (${rides.length})`, icon: History },
          {
            id: 'notifications' as const,
            label: `Notificações${unreadCount > 0 ? ` (${unreadCount})` : ''}`,
            icon: Bell,
          },
          { id: 'profile' as const, label: 'Perfil e Ajuda', icon: User },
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

      {/* TAB: HOME */}
      {tab === 'home' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Map Column */}
          <div className="lg:col-span-7 space-y-4">
            <OpenStreetMapView
              center={{ lat: geo.lat, lng: geo.lng }}
              origin={
                activeRide
                  ? activeRide.origin
                  : originStreet.trim() || originNeighborhood.trim()
                    ? { address: originAddress, ...originCoords }
                    : null
              }
              destination={
                activeRide
                  ? activeRide.destination
                  : destCoords
                    ? { address: destAddress, ...destCoords }
                    : null
              }
              driverLocation={activeRide?.driverLocation || null}
              assignedDriverId={activeRide?.driverId || null}
              onlineDrivers={onlineDrivers}
              rideStatus={activeRide?.status || null}
              routeGeometry={roadRoute?.coordinates || null}
              approachRouteGeometry={approachRoadRoute?.coordinates || null}
              routeSource={roadRoute?.source || 'estimate'}
              onRequestGps={handleUseCurrentGpsAsOrigin}
              gpsSource={geo.source}
            />

            {geo.error && (
              <p className="text-xs text-slate-600 px-1">{geo.error}</p>
            )}

            {/* Last Ride Summary when no active ride */}
            {!activeRide && lastCompletedRide && (
              <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-slate-500">Última corrida concluída</p>
                  <p className="text-sm font-semibold text-[#0A0D14]">
                    {lastCompletedRide.destination.address}
                  </p>
                  <p className="text-xs text-slate-500">
                    {formatDateTimeBR(lastCompletedRide.completedAt || lastCompletedRide.createdAt)} ·{' '}
                    {lastCompletedRide.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'} ·{' '}
                    <span className="font-mono tabular-nums text-[#0A0D14] font-semibold">
                      {formatBRL(lastCompletedRide.finalPrice ?? lastCompletedRide.estimatedPrice)}
                    </span>
                  </p>
                </div>
                {!lastCompletedRide.rated && lastCompletedRide.driverId && (
                  <button
                    type="button"
                    onClick={() => setRatingRide(lastCompletedRide)}
                    className="min-h-[44px] px-4 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] transition-colors whitespace-nowrap"
                  >
                    Avaliar motorista
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Control / Active Ride Column */}
          <div className="lg:col-span-5 space-y-5">
            {activeRide ? (
              <section
                aria-label="Acompanhamento da corrida ativa"
                className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#2563EB]">
                      Corrida #{activeRide.id.slice(-6)}
                    </p>
                    <h2 className="font-display text-xl font-bold text-[#0A0D14] mt-0.5">
                      {RIDE_STATUS_LABELS[activeRide.status]}
                    </h2>
                    <p className="text-sm text-slate-600 mt-1">
                      {RIDE_STATUS_DESCRIPTIONS[activeRide.status]}
                    </p>
                  </div>
                  <span className="font-mono text-base font-bold text-[#0A0D14] tabular-nums whitespace-nowrap">
                    {formatBRL(activeRide.finalPrice ?? activeRide.estimatedPrice)}
                  </span>
                </div>

                {/* Progress Steps */}
                <div className="grid grid-cols-4 gap-1.5" aria-label="Progresso da corrida">
                  {[
                    { key: 'searching_driver', label: 'Busca' },
                    { key: 'accepted', label: 'Aceita' },
                    { key: 'driver_arrived', label: 'No local' },
                    { key: 'in_progress', label: 'Viagem' },
                  ].map((step, idx) => {
                    const order = [
                      'requested',
                      'searching_driver',
                      'accepted',
                      'driver_arriving',
                      'driver_arrived',
                      'in_progress',
                      'completed',
                    ];
                    const currentIdx = order.indexOf(activeRide.status);
                    const stepThresholds = [1, 2, 4, 5];
                    const reached = currentIdx >= stepThresholds[idx];
                    return (
                      <div key={step.key} className="space-y-1">
                        <div
                          className={`h-1.5 rounded-full transition-colors ${
                            reached ? 'bg-[#2563EB]' : 'bg-slate-200'
                          }`}
                        />
                        <p className="text-[11px] font-medium text-slate-600">{step.label}</p>
                      </div>
                    );
                  })}
                </div>

                {/* Driver & Vehicle Info */}
                {activeRide.driverId ? (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-full bg-[#0A0D14] text-white flex items-center justify-center font-display font-bold text-sm">
                          {(activeRide.driverName || 'M').slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <p className="text-sm font-bold text-[#0A0D14]">
                            {activeRide.driverName}
                          </p>
                          {activeRide.vehicleInfo && (
                            <p className="text-xs text-slate-600">
                              {activeRide.vehicleInfo.brand} {activeRide.vehicleInfo.model} ·{' '}
                              {activeRide.vehicleInfo.color}
                            </p>
                          )}
                        </div>
                      </div>
                      {activeRide.vehicleInfo && (
                        <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-[#0A0D14]">
                          {activeRide.vehicleInfo.plate}
                        </span>
                      )}
                    </div>

                    {activeRide.driverPhone && (
                      <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-xs text-slate-700">
                        <span className="flex items-center gap-1.5">
                          <Phone className="w-3.5 h-3.5 text-[#2563EB]" />
                          {activeRide.driverPhone}
                        </span>
                        <span className="text-slate-500">
                          Pagamento: {activeRide.paymentMethod === 'pix' ? 'Pix ao motorista' : 'Dinheiro'}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center gap-3">
                    <Clock className="w-4 h-4 text-[#2563EB] shrink-0" />
                    <span>
                      Notificando motoristas disponíveis. Tempo limite configurado:{' '}
                      <strong className="font-mono tabular-nums">
                        {settings.requestExpirationSeconds}s
                      </strong>
                      .
                    </span>
                  </div>
                )}

                {/* Route Details */}
                <div className="space-y-2.5 text-sm">
                  <div className="flex items-start gap-2.5">
                    <MapPin className="w-4 h-4 text-[#0A0D14] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-[11px] font-semibold text-slate-500">Origem</p>
                      <p className="text-slate-900 font-medium">{activeRide.origin.address}</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <Navigation className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-[11px] font-semibold text-slate-500">Destino</p>
                      <p className="text-slate-900 font-medium">{activeRide.destination.address}</p>
                    </div>
                  </div>
                </div>

                {/* External Navigation Links */}
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <a
                    href={buildGoogleMapsDirectionsUrl(activeRide.origin, activeRide.destination)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-[#0A0D14] flex items-center justify-center gap-1.5 hover:bg-slate-50 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#2563EB]" />
                    Abrir Google Maps
                  </a>
                  <a
                    href={buildWazeNavigationUrl(activeRide.destination)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-[#0A0D14] flex items-center justify-center gap-1.5 hover:bg-slate-50 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#2563EB]" />
                    Abrir Waze
                  </a>
                </div>

                {/* Cancel Button */}
                {activeRide.status !== 'in_progress' && (
                  <button
                    type="button"
                    onClick={() => setCancelModalOpen(true)}
                    className="w-full min-h-[44px] rounded-xl border border-red-200 bg-red-50 text-red-700 text-sm font-semibold hover:bg-red-100 transition-colors flex items-center justify-center gap-2"
                  >
                    <XCircle className="w-4 h-4" />
                    Cancelar corrida
                  </button>
                )}
              </section>
            ) : (
              <form
                onSubmit={handleCreateRide}
                className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5"
              >
                <div>
                  <h2 className="font-display text-xl font-bold text-[#0A0D14]">
                    Para qual cidade do Maranhão?
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Motoristas de Pirapemas - MA para corridas locais e todas as cidades do MA.
                  </p>
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700"
                  >
                    {formError}
                  </div>
                )}

                <div className="space-y-4">
                  {/* ORIGEM: Pirapemas - MA (Rua, Número, Bairro) */}
                  <div className="space-y-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#0A0D14]">
                        Origem · Pirapemas - MA
                      </span>
                      <button
                        type="button"
                        disabled={geo.loading}
                        onClick={handleUseCurrentGpsAsOrigin}
                        className="text-xs font-semibold text-[#2563EB] hover:underline disabled:opacity-60"
                      >
                        {geo.loading ? 'Buscando GPS...' : 'Usar meu GPS'}
                      </button>
                    </div>
                    <div className="grid grid-cols-12 gap-2">
                      <input
                        id="origin-street"
                        aria-label="Rua de origem em Pirapemas"
                        type="text"
                        value={originStreet}
                        onChange={(e) => setOriginStreet(e.target.value)}
                        placeholder="Nome da rua / avenida"
                        className="col-span-8 min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#2563EB]"
                      />
                      <input
                        id="origin-number"
                        aria-label="Número da casa de origem"
                        type="text"
                        value={originNumber}
                        onChange={(e) => setOriginNumber(e.target.value)}
                        placeholder="Nº"
                        className="col-span-4 min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                    <input
                      id="origin-neighborhood"
                      aria-label="Bairro de origem em Pirapemas"
                      type="text"
                      value={originNeighborhood}
                      onChange={(e) => setOriginNeighborhood(e.target.value)}
                      placeholder="Bairro (ex: Centro, Alto da Bela Vista...)"
                      className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>

                  {/* DESTINO: Cidade do Maranhão + Rua, Número, Bairro */}
                  <div className="space-y-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="flex items-center justify-between">
                      <label htmlFor="ride-destination" className="text-xs font-bold text-[#0A0D14]">
                        Destino · Maranhão (MA)
                      </label>
                      {geocodingDest && (
                        <span className="text-[11px] font-medium text-[#2563EB]">
                          Localizando endereço...
                        </span>
                      )}
                    </div>
                    <input
                      id="ride-destination"
                      type="text"
                      value={destCity}
                      onChange={(e) => setDestCity(e.target.value)}
                      placeholder="Cidade do Maranhão (ex: São Luís, Cantanhede, Codó...)"
                      className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#2563EB]"
                    />
                    <div className="grid grid-cols-12 gap-2">
                      <input
                        id="dest-street"
                        aria-label="Rua de destino"
                        type="text"
                        value={destStreet}
                        onChange={(e) => setDestStreet(e.target.value)}
                        placeholder="Nome da rua / avenida (opcional)"
                        className="col-span-8 min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#2563EB]"
                      />
                      <input
                        id="dest-number"
                        aria-label="Número da casa de destino"
                        type="text"
                        value={destNumber}
                        onChange={(e) => setDestNumber(e.target.value)}
                        placeholder="Nº"
                        className="col-span-4 min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                    <input
                      id="dest-neighborhood"
                      aria-label="Bairro de destino"
                      type="text"
                      value={destNeighborhood}
                      onChange={(e) => setDestNeighborhood(e.target.value)}
                      placeholder="Bairro de destino (opcional)"
                      className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>

                  {/* Quick-select Maranhão Cities (filtered live by Destino city) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold text-slate-500">
                        Cidades do Maranhão (MA)
                      </p>
                      <span className="text-[11px] text-slate-400">Atualiza rota automaticamente</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 max-h-32 overflow-y-auto pr-0.5">
                      {filteredMaranhaoCities.map((loc) => (
                        <button
                          key={loc.address}
                          type="button"
                          onClick={() => {
                            setDestCity(loc.address);
                            setDestCoords({ lat: loc.lat, lng: loc.lng });
                          }}
                          className={`text-left px-2.5 py-2 rounded-lg border text-xs truncate transition-colors ${
                            destCity === loc.address
                              ? 'border-[#2563EB] bg-blue-50 text-[#2563EB] font-semibold'
                              : 'border-slate-200 hover:border-[#2563EB] hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          {loc.address}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Passenger Count */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-[#2563EB]" />
                      Quantas pessoas vão na corrida?
                    </p>
                    {(settings.extraPassengerFeePercent ?? 0) > 0 && (
                      <span className="text-[11px] font-medium text-slate-500">
                        +{settings.extraPassengerFeePercent}% por pessoa extra
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {[1, 2, 3, 4].map((count) => (
                      <button
                        key={count}
                        type="button"
                        onClick={() => setPassengerCount(count)}
                        className={`min-h-[42px] px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1 transition-colors ${
                          passengerCount === count
                            ? 'border-[#2563EB] bg-blue-50 text-[#2563EB]'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {count} {count === 1 ? 'pessoa' : 'pessoas'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Payment Method */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-700">
                    Forma de pagamento (direto ao motorista)
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('pix')}
                      className={`min-h-[44px] px-3 rounded-xl border text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                        paymentMethod === 'pix'
                          ? 'border-[#2563EB] bg-blue-50 text-[#2563EB]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <CreditCard className="w-4 h-4" />
                      Pix
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('cash')}
                      className={`min-h-[44px] px-3 rounded-xl border text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                        paymentMethod === 'cash'
                          ? 'border-[#2563EB] bg-blue-50 text-[#2563EB]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Car className="w-4 h-4" />
                      Dinheiro
                    </button>
                  </div>
                </div>

                {/* Fare Estimation Box */}
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs font-semibold text-slate-600">
                      {!destCoords
                        ? 'Aguardando destino'
                        : routeLoading
                          ? 'Calculando rota pelas vias...'
                          : `Valor estimado (${passengerCount} ${passengerCount === 1 ? 'pessoa' : 'pessoas'})`}
                    </span>
                    <span className="font-mono text-2xl font-bold text-[#0A0D14] tabular-nums">
                      {estimatedPrice !== null ? formatBRL(estimatedPrice) : 'R$ —'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 tabular-nums">
                    {!destCoords || estimatedDistanceKm === null ? (
                      <>Digite ou selecione a cidade de destino para calcular a rota pelas vias.</>
                    ) : roadRoute?.source === 'road' ? (
                      <>
                        Rota pelas vias: <strong>{estimatedDistanceKm.toFixed(1)} km</strong>
                        {roadRoute.durationMinutes
                          ? ` · Tempo aprox. ${formatDurationBR(roadRoute.durationMinutes)}`
                          : ''}
                      </>
                    ) : (
                      <>Distância estimada: ~{estimatedDistanceKm.toFixed(1)} km</>
                    )}
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    Base {formatBRL(settings.baseFare)} + {formatBRL(settings.pricePerKm)}/km +{' '}
                    {formatBRL(settings.pricePerMinute ?? 0)}/min (mín.{' '}
                    {formatBRL(settings.minimumFare)})
                    {passengerCount > 1 && (settings.extraPassengerFeePercent ?? 0) > 0
                      ? ` · +${(passengerCount - 1) * (settings.extraPassengerFeePercent ?? 0)}% por ${passengerCount - 1} ${passengerCount - 1 === 1 ? 'pessoa extra' : 'pessoas extras'}`
                      : ' · Valor base para 1 pessoa.'}
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={requesting}
                  className="w-full min-h-[50px] rounded-xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
                >
                  {requesting ? 'Solicitando...' : 'Solicitar corrida'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* TAB: HISTORY */}
      {tab === 'history' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0A0D14]">Histórico de corridas</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Todas as suas viagens particulares registradas no PiraMobi Beta.
            </p>
          </div>

          {rides.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              Você ainda não solicitou nenhuma corrida.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {rides.map((ride) => (
                <div
                  key={ride.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-[#0A0D14]">
                        {RIDE_STATUS_LABELS[ride.status]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDateTimeBR(ride.createdAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{ride.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'}</span>
                    </div>
                    <p className="text-sm font-semibold text-[#0A0D14]">
                      {ride.destination.address}
                    </p>
                    <p className="text-xs text-slate-500">Origem: {ride.origin.address}</p>
                    {ride.driverName && (
                      <p className="text-xs text-slate-600">
                        Motorista: {ride.driverName}
                        {ride.vehicleInfo
                          ? ` · ${ride.vehicleInfo.brand} ${ride.vehicleInfo.model} (${ride.vehicleInfo.plate})`
                          : ''}
                      </p>
                    )}
                    {ride.cancelReason && (
                      <p className="text-xs text-red-600">Motivo: {ride.cancelReason}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono text-base font-bold text-[#0A0D14] tabular-nums">
                      {formatBRL(ride.finalPrice ?? ride.estimatedPrice)}
                    </span>
                    {ride.status === 'completed' && !ride.rated && ride.driverId && (
                      <button
                        type="button"
                        onClick={() => setRatingRide(ride)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] transition-colors"
                      >
                        Avaliar
                      </button>
                    )}
                    {ride.rated && (
                      <span className="text-xs font-medium text-emerald-700 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Avaliada
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB: NOTIFICATIONS */}
      {tab === 'notifications' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0A0D14]">
              Central de notificações
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Atualizações em tempo real sobre aceitação, chegada e conclusão de corridas.
            </p>
          </div>

          <PushNotificationPanel
            pushTokens={pushTokens}
            onRegisterWebPush={onRegisterPushToken}
            onRegisterExpoToken={onRegisterExpoToken}
            onSendTestPush={onSendTestPush}
          />

          {notifications.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              Nenhuma notificação registrada até o momento.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {notifications.map((notif) => (
                <button
                  key={notif.id}
                  type="button"
                  onClick={() => {
                    if (!notif.read) onMarkNotificationRead(notif.id);
                    if (notif.rideId) setTab('home');
                  }}
                  className={`w-full text-left py-4 px-3 rounded-xl transition-colors flex items-start justify-between gap-4 ${
                    notif.read ? 'hover:bg-slate-50' : 'bg-blue-50/50 hover:bg-blue-50'
                  }`}
                >
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[#0A0D14]">{notif.title}</p>
                    <p className="text-xs text-slate-600">{notif.body}</p>
                    <p className="text-[11px] text-slate-500">{formatDateTimeBR(notif.createdAt)}</p>
                  </div>
                  {!notif.read && (
                    <span className="text-[11px] font-semibold text-[#2563EB] whitespace-nowrap">
                      Nova
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB: PROFILE & HELP */}
      {tab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleSaveProfile}
            className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-[#0A0D14]">
              Perfil do passageiro
            </h2>
            {profileSavedMsg && (
              <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                {profileSavedMsg}
              </p>
            )}
            <div>
              <label htmlFor="p-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Nome completo
              </label>
              <input
                id="p-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label htmlFor="p-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                Telefone
              </label>
              <input
                id="p-phone"
                type="tel"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">E-mail</label>
              <input
                type="email"
                value={user.email}
                disabled
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-500"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-[#0A0D14] text-white text-sm font-semibold hover:bg-slate-800 transition-colors"
            >
              Salvar alterações
            </button>
          </form>

          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <HelpCircle className="w-5 h-5 text-[#2563EB]" />
              <h2 className="font-display text-lg font-bold text-[#0A0D14]">Ajuda e suporte</h2>
            </div>
            <div className="space-y-3 text-sm text-slate-600">
              <p>
                <strong>Pagamentos na versão Beta:</strong> realizados diretamente ao motorista em
                Dinheiro ou Pix ao final da corrida. O PiraMobi Beta não armazena dados de cartão.
              </p>
              <p>
                <strong>Privacidade:</strong> seu telefone e histórico são mantidos em sigilo e
                protegidos conforme nossa Política de Privacidade.
              </p>
              <p>
                <strong>Suporte:</strong> suporte@piramobi.app · Atendimento em horário comercial.
              </p>
              <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-2">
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
            </div>
          </section>
        </div>
      )}

      {/* Cancel Ride Modal */}
      {cancelModalOpen && activeRide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cancelar corrida"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-slate-200">
            <h3 className="font-display text-lg font-bold text-[#0A0D14]">
              Deseja cancelar a corrida?
            </h3>
            <div className="space-y-2">
              {PASSENGER_CANCEL_REASONS.map((reason) => (
                <label
                  key={reason}
                  className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 text-sm cursor-pointer hover:bg-slate-50"
                >
                  <input
                    type="radio"
                    name="passenger-cancel-reason"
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

      {/* Rating Modal */}
      {ratingRide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Avaliar motorista"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
        >
          <form
            onSubmit={handleConfirmRating}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-slate-200"
          >
            <div>
              <h3 className="font-display text-lg font-bold text-[#0A0D14]">
                Avaliar motorista
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Como foi sua corrida com {ratingRide.driverName || 'o motorista'}?
              </p>
            </div>

            <div className="flex items-center justify-center gap-2 py-2">
              {[1, 2, 3, 4, 5].map((num) => (
                <button
                  key={num}
                  type="button"
                  aria-label={`Nota ${num} de 5`}
                  onClick={() => setRatingScore(num)}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100"
                >
                  <Star
                    className={`w-7 h-7 ${
                      num <= ratingScore
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-slate-300'
                    }`}
                  />
                </button>
              ))}
            </div>

            <div>
              <label htmlFor="rating-comment" className="block text-xs font-semibold text-slate-700 mb-1">
                Comentário (opcional)
              </label>
              <textarea
                id="rating-comment"
                rows={3}
                value={ratingComment}
                onChange={(e) => setRatingComment(e.target.value)}
                placeholder="Conte brevemente como foi a viagem..."
                className="w-full p-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setRatingRide(null)}
                className="min-h-[44px] rounded-xl border border-slate-300 text-sm font-semibold text-[#0A0D14]"
              >
                Agora não
              </button>
              <button
                type="submit"
                disabled={submittingRating}
                className="min-h-[44px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8]"
              >
                {submittingRating ? 'Enviando...' : 'Enviar avaliação'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        aria-label="Navegação do passageiro"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-4 min-h-16 pt-1 safe-pb"
      >
        {[
          { id: 'home' as const, label: 'Início', icon: Home },
          { id: 'history' as const, label: 'Corridas', icon: History },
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
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold active:scale-95 transition-transform ${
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
