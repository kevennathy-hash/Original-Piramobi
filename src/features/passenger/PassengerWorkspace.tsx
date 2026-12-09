import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bike,
  CalendarClock,
  Car,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Crosshair,
  ExternalLink,
  Flag,
  HelpCircle,
  History,
  Home,
  LogOut,
  MapPin,
  Minimize2,
  Navigation,
  Phone,
  Radar,
  Sparkles,
  Star,
  User,
  Users,
  XCircle,
} from 'lucide-react';
import { LegalDocumentPage, type LegalDocType } from '../../components/LegalDocumentModal';
import { OpenStreetMapView } from '../../components/OpenStreetMapView';
import { PushNotificationPanel } from '../../components/PushNotificationPanel';
import { ReportModal } from '../../components/ReportModal';
import { RideChatPanel } from '../../components/RideChatPanel';
import { PassengerScheduledView } from '../scheduled/PassengerScheduledView';
import { ThemeToggleButton } from '../../components/ThemeToggleButton';
import type { AppTheme } from '../../utils/theme';
import {
  MARANHAO_DESTINATIONS,
  PASSENGER_CANCEL_REASONS,
  PIRAPEMAS_ORIGIN_POINTS,
  RIDE_STATUS_DESCRIPTIONS,
  RIDE_STATUS_LABELS,
  VEHICLE_CATEGORY_LABELS,
} from '../../constants';
import { useGeolocation } from '../../hooks/useGeolocation';
import { useRoadRoute } from '../../hooks/useRoadRoute';
import {
  findMatchingMaranhaoDestination,
  formatDurationBR,
  formatFullAddressBR,
  geocodeMaranhaoAddress,
  geocodeStructuredMaranhaoAddress,
} from '../../services/routingService';
import type {
  AppNotification,
  BoardingModality,
  GeoPointData,
  OnlineDriverPresence,
  PaymentMethod,
  PushTokenRecord,
  RatingRecord,
  ReportCategory,
  Ride,
  RideChatMessage,
  RideLiveTracking,
  RideStatus,
  ScheduledTrip,
  ScheduledTripBooking,
  ScheduledTripChat,
  ScheduledTripMessage,
  ScheduledTripTicket,
  TariffSettings,
  UserProfile,
  UserRatingSummary,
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
  calculateEstimatedFare,
  calculateHaversineKm,
  calculatePerPassengerShare,
  detectPixKeyLabel,
  estimateDurationMinutesFromKm,
  formatBRL,
  formatDateTimeBR,
  isActiveRideStatus,
  matchRegionalIntercityTariff,
} from '../../utils/rideEngine';
import {
  formatCountdownMMSS,
  getRemainingRequestSeconds,
} from '../../utils/rideTimeout';
import {
  calculateDirectDistanceMeters,
  getRemainingCompletionSummarySeconds,
  isCompletionSummaryVisibleOnHome,
} from '../../utils/rideTracking';
import {
  formatPassengerTrackingStatusMessage,
  isTrackingLocationStale,
} from '../../utils/smartRideTracking';
import {
  formatBellBadgeCount,
  getUnreadNotificationCount,
  isImportantNotification,
  sortNotificationsForDisplay,
} from '../../utils/notifications';
import { formatRideActionErrorBR } from '../../utils/rideResponseActions';
import {
  formatRatingErrorBR,
  resolveLiveRatingStats,
} from '../../utils/rideCompletionAndRating';
import { maskPhoneBR, sanitizeSafeImageUrl } from '../../utils/securityPrivacy';

export type PassengerTab = 'home' | 'scheduled' | 'history' | 'notifications' | 'profile';

interface PassengerWorkspaceProps {
  user: UserProfile;
  rides: Ride[];
  liveTracking?: RideLiveTracking | null;
  notifications: AppNotification[];
  pushTokens: PushTokenRecord[];
  onlineDrivers: OnlineDriverPresence[];
  settings: TariffSettings;
  onRequestRide: (params: {
    origin: GeoPointData;
    destination: GeoPointData;
    distanceKm: number;
    passengerCount?: number;
    vehicleType?: VehicleCategory;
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
  onMarkAllNotificationsRead?: (ids: string[]) => Promise<void>;
  onUpdateProfile: (updates: { name: string; phone: string }) => Promise<void>;
  onRegisterPushToken: () => Promise<void>;
  onRegisterExpoToken: (expoToken: string) => Promise<void>;
  onSendTestPush: () => Promise<{ ok: boolean; message: string }>;
  receivedRatings?: RatingRecord[];
  ratingSummary?: UserRatingSummary | null;
  onSubmitReport: (payload: {
    rideId: string;
    reporterId: string;
    reporterName: string;
    reporterRole: 'passenger' | 'driver';
    reportedUserId: string;
    reportedUserName: string;
    reportedUserRole: 'passenger' | 'driver';
    category: ReportCategory;
    description: string;
    evidenceText?: string;
    evidenceDataUrl?: string;
  }) => Promise<void>;
  chatMessages?: RideChatMessage[];
  onSendChatMessage?: (ride: Ride, text: string) => Promise<void>;
  scheduledTrips?: ScheduledTrip[];
  scheduledBookings?: ScheduledTripBooking[];
  scheduledTickets?: ScheduledTripTicket[];
  scheduledChats?: ScheduledTripChat[];
  scheduledMessages?: ScheduledTripMessage[];
  onReserveScheduledSeat?: (params: {
    trip: ScheduledTrip;
    pickupAddress: string;
    pickupReference?: string;
    pickupNotes?: string;
    passengerPhone?: string;
    boardingModality: BoardingModality;
    dropoffLocation?: string;
    seatNumbers: number[];
  }) => Promise<{ bookingId: string; chatId: string; tickets: ScheduledTripTicket[] }>;
  onCancelScheduledBooking?: (params: {
    booking: ScheduledTripBooking;
    reason: string;
  }) => Promise<void>;
  onSendScheduledChatMessage?: (chat: ScheduledTripChat, text: string) => Promise<void>;
  onMarkScheduledChatRead?: (chatId: string) => Promise<void>;
  onScheduledChatTargetChange?: (chatId: string | null) => void;
  scheduledFocusSignal?: {
    tripId?: string;
    bookingId?: string;
    chatId?: string;
    seq: number;
  } | null;
  onConsumeScheduledFocus?: () => void;
  onOpenScheduledNotification?: (notif: AppNotification) => void;
  rideChatFocusSignal?: { rideId: string; seq: number } | null;
  onConsumeRideChatFocus?: () => void;
  theme?: AppTheme;
  onToggleTheme?: () => void;
  onLogout?: () => Promise<void> | void;
  requestedTabSignal?: { tab: PassengerTab; seq: number } | null;
}

function PassengerWaitCountdownCard({
  ride,
  requestExpirationSeconds,
}: {
  ride: Ride;
  requestExpirationSeconds: number;
}) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [ride.id, ride.expiresAt, requestExpirationSeconds]);

  const totalSec = Math.max(10, requestExpirationSeconds || 120);
  const remainingSec = getRemainingRequestSeconds(ride, nowMs, totalSec);
  const progressPct = Math.max(0, Math.min(100, Math.round((remainingSec / totalSec) * 100)));

  return (
    <div
      data-testid="passenger-wait-countdown"
      data-remaining-seconds={remainingSec}
      className="p-4 rounded-xl pm-subcard border text-xs pm-text-muted space-y-2.5"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-[#2563EB] dark:text-blue-400 shrink-0" />
          <span>
            Notificando motoristas disponíveis. Cancelamento automático se ninguém aceitar em:
          </span>
        </span>
        <strong className="font-mono text-sm tabular-nums text-[var(--pm-text)] shrink-0">
          {formatCountdownMMSS(remainingSec)}
        </strong>
      </div>
      <div className="w-full h-1.5 rounded-full bg-slate-500/20 overflow-hidden">
        <div
          className="h-full bg-[#2563EB] transition-all duration-500"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </div>
  );
}

function PassengerCompletionSummaryCard({
  ride,
  copiedPixRideId,
  onCopyPixKey,
  onOpenRating,
  onOpenReport,
}: {
  ride: Ride;
  copiedPixRideId: string | null;
  onCopyPixKey: (rideId: string, pixKey: string) => void;
  onOpenRating: (ride: Ride) => void;
  onOpenReport: (ride: Ride) => void;
}) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [ride.id, ride.completedAt]);

  if (!isCompletionSummaryVisibleOnHome(ride, nowMs)) {
    return null;
  }

  const remainingSec = getRemainingCompletionSummarySeconds(ride, nowMs);

  return (
    <div
      data-testid="passenger-completed-summary"
      data-remaining-seconds={remainingSec}
      className="pm-card border rounded-2xl p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
              Corrida finalizada
            </span>
            <span className="text-[11px] px-2 py-0.5 rounded-md pm-subcard border font-semibold">
              {VEHICLE_CATEGORY_LABELS[ride.vehicleType || 'car']}
            </span>
            <span
              data-testid="passenger-completion-window-badge"
              className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-[#2563EB]/10 text-[#2563EB] dark:text-blue-300 font-semibold"
            >
              Visível por {formatCountdownMMSS(remainingSec)}
            </span>
          </div>
          <p className="text-sm font-semibold">{ride.destination.address}</p>
          <p className="text-xs pm-text-muted">
            {formatDateTimeBR(ride.completedAt || ride.createdAt)} ·{' '}
            {ride.paymentMethod === 'pix' ? 'Pix direto ao motorista' : 'Dinheiro'} ·{' '}
            <span className="font-mono tabular-nums text-[var(--pm-text)] font-semibold">
              {formatBRL(ride.finalPrice ?? ride.estimatedPrice)}
            </span>
          </p>
          <p className="text-[11px] pm-text-muted">
            Após 5 minutos este resumo sai da tela inicial e continua disponível em Histórico por 24 horas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!(ride.rated || ride.passengerRated) && ride.driverId && (
            <button
              type="button"
              data-testid="passenger-summary-rate-driver-btn"
              onClick={() => onOpenRating(ride)}
              className="min-h-[42px] px-4 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] transition-colors whitespace-nowrap"
            >
              Avaliar motorista
            </button>
          )}
          {(ride.rated || ride.passengerRated) && (
            <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Avaliada
            </span>
          )}
          {ride.driverId && (
            <button
              type="button"
              data-testid="passenger-completed-report-btn"
              onClick={() => onOpenReport(ride)}
              className="min-h-[42px] px-3.5 rounded-xl border pm-subcard text-xs font-semibold flex items-center gap-1.5 hover:opacity-90 whitespace-nowrap"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
              Denunciar
            </button>
          )}
        </div>
      </div>

      {ride.paymentMethod === 'pix' && (
        <div
          data-testid="completion-pix-box"
          className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
              Chave Pix do motorista ({ride.driverName || 'Motorista'})
            </p>
            {ride.driverPixKey && (
              <span className="text-[11px] font-medium pm-text-muted shrink-0 whitespace-nowrap">
                {detectPixKeyLabel(ride.driverPixKey)}
              </span>
            )}
          </div>
          {ride.driverPixKey ? (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <code
                data-testid="driver-pix-key-value"
                className="flex-1 px-3 py-2.5 rounded-xl pm-card border font-mono text-xs font-semibold select-all break-all"
              >
                {ride.driverPixKey}
              </code>
              <button
                type="button"
                data-testid="copy-driver-pix-btn"
                onClick={() => onCopyPixKey(ride.id, ride.driverPixKey!)}
                className="min-h-[42px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {copiedPixRideId === ride.id ? (
                  <>
                    <Check className="w-4 h-4" />
                    Chave Pix copiada!
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    Copiar chave Pix
                  </>
                )}
              </button>
            </div>
          ) : (
            <p className="text-xs pm-text-muted">
              Este motorista ainda não cadastrou uma chave Pix no perfil. Combine o pagamento diretamente no desembarque.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function PassengerWorkspace({
  user,
  rides,
  liveTracking = null,
  notifications,
  pushTokens,
  onlineDrivers,
  settings,
  onRequestRide,
  onCancelRide,
  onSubmitRating,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onUpdateProfile,
  onRegisterPushToken,
  onRegisterExpoToken,
  onSendTestPush,
  receivedRatings = [],
  ratingSummary = null,
  onSubmitReport,
  chatMessages = [],
  onSendChatMessage,
  scheduledTrips = [],
  scheduledBookings = [],
  scheduledTickets = [],
  scheduledChats = [],
  scheduledMessages = [],
  onReserveScheduledSeat,
  onCancelScheduledBooking,
  onSendScheduledChatMessage,
  onMarkScheduledChatRead,
  onScheduledChatTargetChange,
  scheduledFocusSignal = null,
  onConsumeScheduledFocus,
  onOpenScheduledNotification,
  rideChatFocusSignal = null,
  onConsumeRideChatFocus,
  theme,
  onToggleTheme,
  onLogout,
  requestedTabSignal = null,
}: PassengerWorkspaceProps) {
  const [tab, setTab] = useState<PassengerTab>('home');
  const [openLegalDoc, setOpenLegalDoc] = useState<LegalDocType | null>(null);
  const [fullScreenMapOpen, setFullScreenMapOpen] = useState(false);
  const geo = useGeolocation(false);

  const scheduledUnreadChatsCount = useMemo(
    () =>
      scheduledChats.reduce(
        (acc, c) => acc + (c.status === 'active' ? c.unreadByPassenger || 0 : 0),
        0
      ),
    [scheduledChats]
  );

  useEffect(() => {
    if (requestedTabSignal) {
      setTab(requestedTabSignal.tab);
    }
  }, [requestedTabSignal]);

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
  const [vehicleType, setVehicleType] = useState<VehicleCategory>('car');
  const [passengerCount, setPassengerCount] = useState(1);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('pix');
  const [copiedPixRideId, setCopiedPixRideId] = useState<string | null>(null);

  const handleSelectVehicleCategory = (nextCategory: VehicleCategory) => {
    setVehicleType(nextCategory);
    if (nextCategory === 'moto') {
      setPassengerCount(1);
    }
  };

  const handleCopyDriverPixKey = async (rideId: string, pixKey: string) => {
    const value = pixKey.trim();
    if (!value) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const el = document.createElement('textarea');
        el.value = value;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopiedPixRideId(rideId);
      window.setTimeout(() => {
        setCopiedPixRideId((prev) => (prev === rideId ? null : prev));
      }, 3000);
    } catch {
      setCopiedPixRideId(rideId);
    }
  };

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
  const [cancellingRide, setCancellingRide] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Rating modal state
  const [ratingRide, setRatingRide] = useState<Ride | null>(null);
  const [ratingScore, setRatingScore] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [submittingRating, setSubmittingRating] = useState(false);
  const [ratingError, setRatingError] = useState<string | null>(null);
  const ratingSubmitLockRef = useRef(false);

  const openRatingModalForRide = useCallback((ride: Ride) => {
    setRatingError(null);
    setRatingScore(5);
    setRatingComment('');
    setRatingRide(ride);
  }, []);

  // Profile edit state
  const [editName, setEditName] = useState(user.name);
  const [editPhone, setEditPhone] = useState(user.phone);
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);

  // Report modal state
  const [reportRide, setReportRide] = useState<Ride | null>(null);
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);

  const [dismissedAutoCancelId, setDismissedAutoCancelId] = useState<string | null>(null);
  const [staleCheckNowMs, setStaleCheckNowMs] = useState<number>(() => Date.now());
  const [showDriverPhone, setShowDriverPhone] = useState(false);

  const activeRide = useMemo(
    () => rides.find((r) => isActiveRideStatus(r.status)) || null,
    [rides]
  );

  useEffect(() => {
    setShowDriverPhone(false);
  }, [activeRide?.id]);

  const lastCompletedRide = useMemo(
    () => rides.find((r) => r.status === 'completed') || null,
    [rides]
  );

  const isTrackedActiveRide = Boolean(
    activeRide &&
      activeRide.driverId &&
      (activeRide.status === 'accepted' ||
        activeRide.status === 'driver_en_route' ||
        activeRide.status === 'driver_arriving' ||
        activeRide.status === 'driver_nearby' ||
        activeRide.status === 'driver_arrived' ||
        activeRide.status === 'in_progress')
  );

  useEffect(() => {
    if (!isTrackedActiveRide) return;
    setStaleCheckNowMs(Date.now());
    const timer = window.setInterval(() => {
      setStaleCheckNowMs(Date.now());
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [isTrackedActiveRide, activeRide?.id]);

  const recentAutoCancelledRide = useMemo(() => {
    if (activeRide || rides.length === 0) return null;
    const latest = rides[0];
    if (
      latest.status === 'cancelled' &&
      latest.cancelledBy === 'system' &&
      latest.id !== dismissedAutoCancelId
    ) {
      return latest;
    }
    return null;
  }, [activeRide, rides, dismissedAutoCancelId]);

  const unreadCount = useMemo(
    () => getUnreadNotificationCount(notifications),
    [notifications]
  );
  const bellBadgeText = formatBellBadgeCount(unreadCount);
  const sortedNotifications = useMemo(
    () => sortNotificationsForDisplay(notifications),
    [notifications]
  );

  const passengerRatingStats = useMemo(
    () =>
      resolveLiveRatingStats({
        summary: ratingSummary,
        receivedRatings,
        fallbackAverage: 5.0,
      }),
    [ratingSummary, receivedRatings]
  );

  const matchedLiveTracking =
    activeRide && liveTracking && liveTracking.rideId === activeRide.id ? liveTracking : null;

  const activeRideLiveLocation = useMemo(() => {
    if (!activeRide) return null;
    if (
      matchedLiveTracking &&
      Number.isFinite(matchedLiveTracking.lat) &&
      Number.isFinite(matchedLiveTracking.lng)
    ) {
      return { lat: matchedLiveTracking.lat, lng: matchedLiveTracking.lng };
    }
    return activeRide.driverLocation || null;
  }, [
    activeRide?.id,
    activeRide?.driverLocation?.lat,
    activeRide?.driverLocation?.lng,
    matchedLiveTracking?.lat,
    matchedLiveTracking?.lng,
  ]);

  const lastGpsUpdatedAtIso = useMemo(() => {
    if (!activeRide) return null;
    return (
      matchedLiveTracking?.updatedAt ||
      activeRide.driverLocationUpdatedAt ||
      activeRide.acceptedAt ||
      null
    );
  }, [activeRide?.driverLocationUpdatedAt, activeRide?.acceptedAt, matchedLiveTracking?.updatedAt]);

  const staleGpsState = useMemo(() => {
    if (!isTrackedActiveRide) {
      return { stale: false, ageSeconds: null, message: null };
    }
    return isTrackingLocationStale(
      lastGpsUpdatedAtIso,
      staleCheckNowMs,
      settings.staleLocationThresholdSeconds
    );
  }, [
    isTrackedActiveRide,
    lastGpsUpdatedAtIso,
    staleCheckNowMs,
    settings.staleLocationThresholdSeconds,
  ]);

  const mapCenter = useMemo(() => ({ lat: geo.lat, lng: geo.lng }), [geo.lat, geo.lng]);
  const hasOriginInput = Boolean(originStreet.trim() || originNeighborhood.trim());
  const mapOrigin = useMemo(() => {
    if (activeRide) return activeRide.origin;
    if (hasOriginInput) return { address: originAddress, lat: originCoords.lat, lng: originCoords.lng };
    return null;
  }, [
    activeRide?.id,
    activeRide?.origin?.address,
    activeRide?.origin?.lat,
    activeRide?.origin?.lng,
    hasOriginInput,
    originAddress,
    originCoords.lat,
    originCoords.lng,
  ]);

  const mapDestination = useMemo(() => {
    if (activeRide) return activeRide.destination;
    if (destCoords) return { address: destAddress, lat: destCoords.lat, lng: destCoords.lng };
    return null;
  }, [
    activeRide?.id,
    activeRide?.destination?.address,
    activeRide?.destination?.lat,
    activeRide?.destination?.lng,
    destCoords?.lat,
    destCoords?.lng,
    destAddress,
  ]);

  const routeOrigin = activeRide ? activeRide.origin : originCoords;
  const routeDestination = activeRide ? activeRide.destination : destCoords;
  const { route: roadRoute, loading: routeLoading } = useRoadRoute(routeOrigin, routeDestination);

  const shouldFetchApproachRoute = Boolean(
    activeRideLiveLocation &&
      activeRide &&
      isPickupApproachPhase(activeRide.status) &&
      isWithinSameCity(activeRideLiveLocation, activeRide.origin)
  );
  const { route: approachRoadRoute, etaAvailable: approachEtaAvailable } = useRoadRoute(
    shouldFetchApproachRoute ? activeRideLiveLocation : null,
    shouldFetchApproachRoute ? activeRide?.origin : null,
    { throttleMovingOrigin: true }
  );

  const shouldFetchInProgressRoute = Boolean(
    activeRideLiveLocation &&
      activeRide &&
      activeRide.status === 'in_progress' &&
      isWithinSameCity(activeRideLiveLocation, activeRide.destination)
  );
  const { route: inProgressRoadRoute, etaAvailable: inProgressEtaAvailable } = useRoadRoute(
    shouldFetchInProgressRoute ? activeRideLiveLocation : null,
    shouldFetchInProgressRoute ? activeRide?.destination : null,
    { throttleMovingOrigin: true }
  );

  const liveApproachDistanceMeters = useMemo(() => {
    if (!activeRide || !activeRideLiveLocation) return null;
    if (isPickupApproachPhase(activeRide.status)) {
      return (
        matchedLiveTracking?.distanceToPickupMeters ??
        calculateDirectDistanceMeters(activeRideLiveLocation, activeRide.origin)
      );
    }
    if (activeRide.status === 'in_progress') {
      return (
        matchedLiveTracking?.distanceToDestMeters ??
        calculateDirectDistanceMeters(activeRideLiveLocation, activeRide.destination)
      );
    }
    return null;
  }, [activeRide, activeRideLiveLocation, matchedLiveTracking]);

  const realTrackingEtaMinutes = useMemo(() => {
    if (!activeRide) return null;
    if (activeRide.status === 'in_progress') {
      if (inProgressEtaAvailable && typeof inProgressRoadRoute?.durationMinutes === 'number') {
        return inProgressRoadRoute.durationMinutes;
      }
      if (!matchedLiveTracking?.etaUnavailable && typeof matchedLiveTracking?.etaMinutes === 'number') {
        return matchedLiveTracking.etaMinutes;
      }
      return null;
    }
    if (approachEtaAvailable && typeof approachRoadRoute?.durationMinutes === 'number') {
      return approachRoadRoute.durationMinutes;
    }
    if (!matchedLiveTracking?.etaUnavailable && typeof matchedLiveTracking?.etaMinutes === 'number') {
      return matchedLiveTracking.etaMinutes;
    }
    return null;
  }, [
    activeRide,
    inProgressEtaAvailable,
    inProgressRoadRoute?.durationMinutes,
    approachEtaAvailable,
    approachRoadRoute?.durationMinutes,
    matchedLiveTracking,
  ]);

  const isLocationUnavailableForRide = Boolean(
    isTrackedActiveRide &&
      staleGpsState.stale &&
      activeRide?.status !== 'driver_arrived'
  );

  const trackingStatusCopy = useMemo(() => {
    if (!activeRide) {
      return { headline: '', detail: '' };
    }
    return formatPassengerTrackingStatusMessage({
      status: activeRide.status,
      etaMinutes: realTrackingEtaMinutes,
      etaAvailable: Boolean(realTrackingEtaMinutes !== null && realTrackingEtaMinutes > 0),
      distanceMeters: liveApproachDistanceMeters,
      isLocationUnavailable: isLocationUnavailableForRide,
    });
  }, [activeRide, realTrackingEtaMinutes, liveApproachDistanceMeters, isLocationUnavailableForRide]);

  const estimatedDistanceKm = useMemo(() => {
    if (!destCoords) return null;
    return roadRoute?.distanceKm ?? calculateHaversineKm(originCoords, destCoords);
  }, [roadRoute, originCoords, destCoords]);

  const estimatedDurationMinutes = useMemo(() => {
    if (estimatedDistanceKm === null) return 0;
    return roadRoute?.durationMinutes ?? estimateDurationMinutesFromKm(estimatedDistanceKm);
  }, [roadRoute, estimatedDistanceKm]);

  const fareRouteContext = useMemo(() => {
    if (!destCoords) return undefined;
    return {
      origin: { ...originCoords, address: originAddress },
      destination: { ...destCoords, address: destAddress },
    };
  }, [originCoords, originAddress, destCoords, destAddress]);

  const matchedRegionalRoute = useMemo(() => {
    if (!fareRouteContext) return null;
    return matchRegionalIntercityTariff(fareRouteContext.origin, fareRouteContext.destination);
  }, [fareRouteContext]);

  const carEstimatedPrice = useMemo(() => {
    if (estimatedDistanceKm === null) return null;
    return calculateEstimatedFare(
      estimatedDistanceKm,
      settings,
      estimatedDurationMinutes,
      passengerCount,
      'car',
      fareRouteContext
    );
  }, [estimatedDistanceKm, estimatedDurationMinutes, passengerCount, settings, fareRouteContext]);

  const motoEstimatedPrice = useMemo(() => {
    if (estimatedDistanceKm === null) return null;
    return calculateEstimatedFare(
      estimatedDistanceKm,
      settings,
      estimatedDurationMinutes,
      1,
      'moto',
      fareRouteContext
    );
  }, [estimatedDistanceKm, estimatedDurationMinutes, settings, fareRouteContext]);

  const estimatedPrice = vehicleType === 'moto' ? motoEstimatedPrice : carEstimatedPrice;

  const perPassengerShare = useMemo(() => {
    if (estimatedPrice === null) return null;
    return calculatePerPassengerShare(estimatedPrice, passengerCount, vehicleType);
  }, [estimatedPrice, passengerCount, vehicleType]);

  const handleUseCurrentGpsAsOrigin = useCallback(async () => {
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
  }, [geo.requestLocation]);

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
        passengerCount: vehicleType === 'moto' ? 1 : passengerCount,
        vehicleType,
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
    if (!activeRide || cancellingRide) return;
    setCancelError(null);
    setCancellingRide(true);
    try {
      await onCancelRide(activeRide.id, cancelReason);
      setCancelModalOpen(false);
    } catch (err) {
      setCancelError(formatRideActionErrorBR(err, 'cancel'));
    } finally {
      setCancellingRide(false);
    }
  };

  const handleConfirmRating = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ratingRide || !ratingRide.driverId || submittingRating || ratingSubmitLockRef.current) {
      return;
    }
    if (ratingRide.status !== 'completed') {
      setRatingError('Somente corridas concluídas podem receber avaliações.');
      return;
    }
    if (ratingRide.rated || ratingRide.passengerRated) {
      setRatingError('Você já avaliou esta corrida.');
      return;
    }
    ratingSubmitLockRef.current = true;
    setRatingError(null);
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
      setRatingError(null);
    } catch (err) {
      setRatingError(formatRatingErrorBR(err));
    } finally {
      ratingSubmitLockRef.current = false;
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
      <div className="hidden lg:flex items-center gap-2 mb-6 border-b border-slate-200 dark:border-slate-800/80 pb-3">
        {[
          { id: 'home' as const, label: 'Início', icon: Home },
          { id: 'scheduled' as const, label: 'Agendamentos', icon: CalendarClock },
          { id: 'history' as const, label: `Corridas (${rides.length})`, icon: History },
          {
            id: 'notifications' as const,
            label: 'Notificações',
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
              data-testid={`passenger-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#1D63FF] text-white shadow-sm shadow-blue-600/25'
                  : 'pm-text-muted hover:text-[var(--pm-text)] bg-transparent hover:bg-slate-200/60 dark:hover:bg-[#111C31]'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <Icon className="w-4 h-4" />
                {item.id === 'notifications' && bellBadgeText && (
                  <span
                    data-testid="passenger-tab-notifications-badge"
                    className="ml-1.5 px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold leading-none tabular-nums"
                  >
                    {bellBadgeText}
                  </span>
                )}
                {item.id === 'scheduled' && scheduledUnreadChatsCount > 0 && (
                  <span
                    data-testid="passenger-tab-scheduled-badge"
                    className="ml-1.5 px-1.5 py-0.5 rounded-full bg-emerald-500 text-white text-[10px] font-bold leading-none tabular-nums"
                  >
                    {scheduledUnreadChatsCount > 99 ? '99+' : scheduledUnreadChatsCount}
                  </span>
                )}
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB: SCHEDULED TRIPS */}
      {tab === 'scheduled' && (
        <PassengerScheduledView
          user={user}
          trips={scheduledTrips}
          bookings={scheduledBookings}
          tickets={scheduledTickets}
          chats={scheduledChats}
          messages={scheduledMessages}
          onReserveSeat={
            onReserveScheduledSeat ||
            (async () => {
              throw new Error('Serviço de reservas indisponível no momento.');
            })
          }
          onCancelBooking={
            onCancelScheduledBooking ||
            (async () => {
              throw new Error('Cancelamento indisponível no momento.');
            })
          }
          onSendChatMessage={
            onSendScheduledChatMessage ||
            (async () => {
              throw new Error('Chat indisponível no momento.');
            })
          }
          onMarkChatRead={onMarkScheduledChatRead}
          onChatTargetChange={onScheduledChatTargetChange}
          focusSignal={scheduledFocusSignal}
          onConsumeFocusSignal={onConsumeScheduledFocus}
        />
      )}

      {/* TAB: HOME */}
      {tab === 'home' && (
        <div
          className={
            activeRide
              ? 'grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start'
              : 'max-w-2xl mx-auto space-y-4'
          }
        >
          {/* Control / Request / Active Ride Column */}
          <div
            className={
              activeRide
                ? 'lg:col-span-5 order-2 lg:order-1 space-y-4'
                : 'space-y-4'
            }
          >
            {/* Hero Highlight Card (when requesting a new ride) */}
            {!activeRide && (
              <section
                aria-label="Solicitar corrida"
                data-testid="passenger-hero-card"
                className="relative overflow-hidden rounded-2xl border border-blue-500/25 bg-gradient-to-r from-[#0B1733] via-[#0F2454] to-[#133172] p-4 sm:p-5 shadow-lg shadow-blue-950/25"
              >
                <div className="flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-xl bg-[#2563EB]/25 border border-blue-400/30 flex items-center justify-center shrink-0">
                    <Car className="w-6 h-6 text-[#60A5FA]" />
                  </div>
                  <div className="min-w-0">
                    <h1 className="font-display text-lg sm:text-xl font-bold text-white tracking-tight text-balance">
                      Para onde você quer ir?
                    </h1>
                    <p className="text-xs sm:text-sm text-blue-100/80 mt-0.5 leading-snug">
                      Solicite uma corrida de forma rápida e segura.
                    </p>
                  </div>
                </div>
              </section>
            )}

            {reportFeedback && (
              <div
                role="status"
                className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2"
              >
                <span>{reportFeedback}</span>
                <button
                  type="button"
                  onClick={() => setReportFeedback(null)}
                  className="font-bold underline"
                >
                  Fechar
                </button>
              </div>
            )}

            {!activeRide && geo.error && (
              <p className="text-xs pm-text-muted px-1">{geo.error}</p>
            )}

            {/* Prominent banner when the last request was automatically cancelled after 2 minutes */}
            {!activeRide && recentAutoCancelledRide && (
              <div
                data-testid="passenger-auto-cancelled-banner"
                className="pm-card border border-amber-500/40 bg-amber-500/10 rounded-2xl p-4 sm:p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-amber-600 dark:text-amber-300">
                        Solicitação cancelada automaticamente
                      </span>
                      <span className="text-[11px] px-2 py-0.5 rounded-md pm-subcard border font-semibold">
                        {VEHICLE_CATEGORY_LABELS[recentAutoCancelledRide.vehicleType || 'car']}
                      </span>
                    </div>
                    <p className="text-sm font-semibold">
                      {recentAutoCancelledRide.destination.address}
                    </p>
                    <p className="text-xs pm-text-muted">
                      {recentAutoCancelledRide.cancelReason ||
                        'Cancelada automaticamente: nenhum motorista aceitou dentro de 2 minutos.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="dismiss-auto-cancel-btn"
                    onClick={() => setDismissedAutoCancelId(recentAutoCancelledRide.id)}
                    className="min-h-[36px] px-3 rounded-xl border pm-subcard text-xs font-semibold hover:opacity-90 whitespace-nowrap"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            )}

            {/* Last Ride Summary & Direct Pix Payment Card — Strictly visible on Home for 5 minutes after completion */}
            {!activeRide && lastCompletedRide && (
              <PassengerCompletionSummaryCard
                ride={lastCompletedRide}
                copiedPixRideId={copiedPixRideId}
                onCopyPixKey={handleCopyDriverPixKey}
                onOpenRating={openRatingModalForRide}
                onOpenReport={setReportRide}
              />
            )}

            {activeRide ? (
              <section
                aria-label="Acompanhamento da corrida ativa"
                className="rounded-2xl border border-slate-200 dark:border-[#192844] bg-[var(--pm-surface)] dark:bg-[#0B1322] p-5 sm:p-6 space-y-5 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#2563EB] dark:text-blue-400">
                      Corrida #{activeRide.id.slice(-6)}
                    </p>
                    <h2 className="font-display text-xl font-bold mt-0.5">
                      {RIDE_STATUS_LABELS[activeRide.status]}
                    </h2>
                    {!isTrackedActiveRide && (
                      <p className="text-sm pm-text-muted mt-1">
                        {RIDE_STATUS_DESCRIPTIONS[activeRide.status]}
                      </p>
                    )}
                  </div>
                  <span className="font-mono text-base font-bold tabular-nums whitespace-nowrap">
                    {formatBRL(activeRide.finalPrice ?? activeRide.estimatedPrice)}
                  </span>
                </div>

                {/* Live Ride Status Banner (Non-Technical Passenger Copy) */}
                <div
                  data-testid="passenger-auto-approach-banner"
                  className="p-3.5 rounded-xl bg-[#2563EB]/10 border border-[#2563EB]/30 space-y-2 text-xs"
                >
                  <div className="flex items-start gap-2.5">
                    <Radar className="w-4 h-4 text-[#2563EB] dark:text-blue-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5 flex-1 min-w-0">
                      <p className="font-bold text-[#2563EB] dark:text-blue-300">
                        {trackingStatusCopy.headline}
                      </p>
                      {!isLocationUnavailableForRide && (
                        <p className="text-[var(--pm-text)] font-medium leading-relaxed">
                          {trackingStatusCopy.detail}
                        </p>
                      )}
                    </div>
                  </div>

                  {isLocationUnavailableForRide && staleGpsState.message && (
                    <div
                      data-testid="passenger-stale-gps-warning"
                      role="status"
                      className="p-2.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-amber-300 flex items-start gap-2 text-[11px] font-medium"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{staleGpsState.message}</span>
                    </div>
                  )}
                </div>

                {/* 6-Stage Ride Lifecycle Progress Steps */}
                <div className="grid grid-cols-6 gap-1" aria-label="Progresso da corrida">
                  {[
                    { key: 'searching_driver', label: 'Busca', threshold: 1 },
                    { key: 'accepted', label: 'Aceita', threshold: 2 },
                    { key: 'driver_en_route', label: 'A caminho', threshold: 3 },
                    { key: 'driver_nearby', label: 'Próximo', threshold: 4 },
                    { key: 'driver_arrived', label: 'No local', threshold: 5 },
                    { key: 'in_progress', label: 'Viagem', threshold: 6 },
                  ].map((step) => {
                    const rankMap: Partial<Record<RideStatus, number>> = {
                      requested: 1,
                      searching_driver: 1,
                      accepted: 2,
                      driver_en_route: 3,
                      driver_arriving: 3,
                      driver_nearby: 4,
                      driver_arrived: 5,
                      in_progress: 6,
                      completed: 6,
                    };
                    const currentRank = rankMap[activeRide.status] ?? 1;
                    const reached = currentRank >= step.threshold;
                    const isCurrent = currentRank === step.threshold;
                    return (
                      <div key={step.key} className="space-y-1">
                        <div
                          className={`h-1.5 rounded-full transition-colors ${
                            reached ? 'bg-[#2563EB]' : 'pm-muted-well'
                          }`}
                        />
                        <p
                          className={`text-[10px] font-semibold truncate ${
                            isCurrent ? 'text-[#2563EB] dark:text-blue-400' : 'pm-text-muted'
                          }`}
                        >
                          {step.label}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {/* Driver & Vehicle Info */}
                {activeRide.driverId ? (
                  <div className="p-4 rounded-xl pm-subcard border space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {(() => {
                          const safePhotoUrl = sanitizeSafeImageUrl(activeRide.driverPhotoURL);
                          return safePhotoUrl ? (
                            <img
                              src={safePhotoUrl}
                              alt={activeRide.driverName || 'Foto do motorista'}
                              referrerPolicy="no-referrer"
                              className="w-11 h-11 rounded-full object-cover border border-[var(--pm-border)] shrink-0"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-full bg-[#2563EB] text-white flex items-center justify-center font-display font-bold text-sm shrink-0">
                              {(activeRide.driverName || 'M').slice(0, 2).toUpperCase()}
                            </div>
                          );
                        })()}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-bold truncate">{activeRide.driverName}</p>
                            {typeof activeRide.driverRating === 'number' && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold shrink-0">
                                <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                                {activeRide.driverRating.toFixed(1)}
                              </span>
                            )}
                          </div>
                          {activeRide.vehicleInfo && (
                            <p className="text-xs pm-text-muted truncate">
                              {
                                VEHICLE_CATEGORY_LABELS[
                                  activeRide.vehicleInfo.vehicleType ||
                                    activeRide.vehicleType ||
                                    'car'
                                ]
                              }{' '}
                              · {activeRide.vehicleInfo.brand} {activeRide.vehicleInfo.model} ·{' '}
                              {activeRide.vehicleInfo.color}
                            </p>
                          )}
                        </div>
                      </div>
                      {activeRide.vehicleInfo && (
                        <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg pm-card border shrink-0">
                          {activeRide.vehicleInfo.plate}
                        </span>
                      )}
                    </div>

                    {activeRide.driverPhone && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t pm-divider text-xs pm-text-muted">
                        <span className="flex items-center gap-1.5">
                          <Phone className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400 shrink-0" />
                          <span data-testid="passenger-driver-phone-value" className="font-mono">
                            {showDriverPhone
                              ? activeRide.driverPhone
                              : maskPhoneBR(activeRide.driverPhone)}
                          </span>
                          <button
                            type="button"
                            data-testid="toggle-driver-phone-btn"
                            onClick={() => setShowDriverPhone((prev) => !prev)}
                            className="px-2 py-0.5 rounded-md border pm-card text-[11px] font-semibold text-[#2563EB] dark:text-blue-400 hover:opacity-90"
                          >
                            {showDriverPhone ? 'Ocultar' : 'Mostrar'}
                          </button>
                        </span>
                        <span>
                          Pagamento: {activeRide.paymentMethod === 'pix' ? 'Pix ao motorista' : 'Dinheiro'}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <PassengerWaitCountdownCard
                    ride={activeRide}
                    requestExpirationSeconds={settings.requestExpirationSeconds}
                  />
                )}

                {/* Temporary In-Ride Chat (only when accepted or in progress) */}
                {onSendChatMessage && (
                  <RideChatPanel
                    ride={activeRide}
                    currentUserId={user.uid}
                    currentUserRole="passenger"
                    messages={chatMessages}
                    onSendMessage={onSendChatMessage}
                    openSignal={rideChatFocusSignal}
                    onConsumeOpenSignal={onConsumeRideChatFocus}
                  />
                )}

                {/* Quick Pix Key Preview while ride is in progress */}
                {activeRide.status === 'in_progress' &&
                  activeRide.paymentMethod === 'pix' &&
                  activeRide.driverPixKey && (
                    <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
                      <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                        Chave Pix do motorista ({detectPixKeyLabel(activeRide.driverPixKey)})
                      </p>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 px-2.5 py-1.5 rounded-lg pm-card border font-mono text-xs select-all truncate">
                          {activeRide.driverPixKey}
                        </code>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyDriverPixKey(activeRide.id, activeRide.driverPixKey!)
                          }
                          className="min-h-[36px] px-3 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 flex items-center gap-1 whitespace-nowrap"
                        >
                          {copiedPixRideId === activeRide.id ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              Copiado!
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Copiar Pix
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                {/* Route Details */}
                <div className="space-y-2.5 text-sm">
                  <div className="flex items-start gap-2.5">
                    <MapPin className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-[11px] font-semibold pm-text-muted">Origem</p>
                      <p className="font-medium">{activeRide.origin.address}</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <Navigation className="w-4 h-4 text-[#2563EB] dark:text-blue-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-[11px] font-semibold pm-text-muted">Destino</p>
                      <p className="font-medium">{activeRide.destination.address}</p>
                    </div>
                  </div>
                </div>

                {/* External Navigation Links */}
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <a
                    href={buildGoogleMapsDirectionsUrl(activeRide.origin, activeRide.destination)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-3 rounded-xl border pm-subcard text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400" />
                    Abrir Google Maps
                  </a>
                  <a
                    href={buildWazeNavigationUrl(activeRide.destination)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-3 rounded-xl border pm-subcard text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400" />
                    Abrir Waze
                  </a>
                </div>

                {/* Cancel & Report Actions */}
                <div className="space-y-2">
                  {activeRide.status !== 'in_progress' && (
                    <button
                      type="button"
                      data-testid="passenger-cancel-ride-btn"
                      onClick={() => {
                        setCancelError(null);
                        setCancelModalOpen(true);
                      }}
                      className="w-full min-h-[44px] rounded-xl border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-300 text-sm font-semibold hover:bg-red-500/15 transition-colors flex items-center justify-center gap-2"
                    >
                      <XCircle className="w-4 h-4" />
                      Cancelar corrida
                    </button>
                  )}
                  {activeRide.driverId && (
                    <button
                      type="button"
                      data-testid="passenger-report-driver-btn"
                      onClick={() => setReportRide(activeRide)}
                      className="w-full min-h-[42px] rounded-xl border pm-subcard text-xs font-semibold hover:opacity-90 transition-opacity flex items-center justify-center gap-1.5"
                    >
                      <AlertTriangle className="w-4 h-4 text-amber-500" />
                      Denunciar motorista
                    </button>
                  )}
                </div>
              </section>
            ) : (
              <form
                onSubmit={handleCreateRide}
                data-testid="passenger-request-form"
                className="rounded-2xl border border-slate-200 dark:border-[#192844] bg-[var(--pm-surface)] dark:bg-[#0B1322] p-4 sm:p-5 space-y-4 shadow-sm"
              >
                {formError && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300"
                  >
                    {formError}
                  </div>
                )}

                {/* Stacked Origin & Destination Address Block */}
                <div className="rounded-xl border border-slate-200 dark:border-[#1B2B49] bg-white/85 dark:bg-[#080E1A] divide-y divide-slate-200 dark:divide-[#17243D]">
                  {/* ORIGEM: Pirapemas - MA (Rua, Número, Bairro) */}
                  <div className="p-3 sm:p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="origin-street"
                        className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap"
                      >
                        Origem · Pirapemas - MA
                      </label>
                      <button
                        type="button"
                        disabled={geo.loading}
                        onClick={handleUseCurrentGpsAsOrigin}
                        className="text-[11px] font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        {geo.loading ? 'Localizando...' : 'Usar localização atual'}
                      </button>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className="w-8 h-8 rounded-full bg-[#2563EB]/12 flex items-center justify-center shrink-0"
                      >
                        <MapPin className="w-4 h-4 text-[#2563EB] dark:text-[#3B82F6]" />
                      </span>
                      <input
                        id="origin-street"
                        aria-label="Rua de origem em Pirapemas"
                        type="text"
                        value={originStreet}
                        onChange={(e) => setOriginStreet(e.target.value)}
                        placeholder="Digite o seu local de partida"
                        className="flex-1 min-w-0 min-h-[42px] px-3 rounded-lg border border-slate-200 dark:border-[#1E2E4D] bg-slate-50 dark:bg-[#0D1729] text-sm text-[var(--pm-text)] placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#2563EB]"
                      />
                      <button
                        type="button"
                        disabled={geo.loading}
                        onClick={handleUseCurrentGpsAsOrigin}
                        aria-label="Usar localização atual pelo GPS"
                        title="Usar localização atual"
                        data-testid="passenger-use-gps-btn"
                        className="min-h-[44px] min-w-[44px] rounded-full border border-slate-200 dark:border-[#233659] bg-slate-100 dark:bg-[#131F36] text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#2563EB]/15 flex items-center justify-center transition-colors shrink-0 disabled:opacity-60"
                      >
                        <Crosshair className={`w-4 h-4 ${geo.loading ? 'animate-spin' : ''}`} />
                      </button>
                    </div>

                    <div className="grid grid-cols-12 gap-2 sm:pl-10.5">
                      <input
                        id="origin-number"
                        aria-label="Número da casa de origem"
                        type="text"
                        value={originNumber}
                        onChange={(e) => setOriginNumber(e.target.value)}
                        placeholder="Nº"
                        className="col-span-3 min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-[#1E2E4D] bg-slate-50 dark:bg-[#0D1729] text-xs sm:text-sm text-[var(--pm-text)] placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#2563EB]"
                      />
                      <input
                        id="origin-neighborhood"
                        aria-label="Bairro de origem em Pirapemas"
                        type="text"
                        value={originNeighborhood}
                        onChange={(e) => setOriginNeighborhood(e.target.value)}
                        placeholder="Bairro (ex: Centro, Alto da Bela Vista)"
                        className="col-span-9 min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-[#1E2E4D] bg-slate-50 dark:bg-[#0D1729] text-xs sm:text-sm text-[var(--pm-text)] placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                  </div>

                  {/* DESTINO: Cidade do Maranhão + Rua, Número, Bairro */}
                  <div className="p-3 sm:p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="ride-destination"
                        className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap"
                      >
                        Destino · Maranhão (MA)
                      </label>
                      {geocodingDest && (
                        <span className="text-[11px] font-medium text-[#2563EB] dark:text-blue-400 whitespace-nowrap">
                          Localizando endereço...
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className="w-8 h-8 rounded-full bg-[#2563EB]/12 flex items-center justify-center shrink-0"
                      >
                        <Flag className="w-4 h-4 text-[#2563EB] dark:text-[#3B82F6]" />
                      </span>
                      <input
                        id="ride-destination"
                        type="text"
                        value={destCity}
                        onChange={(e) => setDestCity(e.target.value)}
                        placeholder="Digite o seu destino (ex: São Luís, Codó...)"
                        className="flex-1 min-w-0 min-h-[42px] px-3 rounded-lg border border-slate-200 dark:border-[#1E2E4D] bg-slate-50 dark:bg-[#0D1729] text-sm text-[var(--pm-text)] placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>

                    <div className="grid grid-cols-12 gap-2 sm:pl-10.5">
                      <input
                        id="dest-street"
                        aria-label="Rua de destino"
                        type="text"
                        value={destStreet}
                        onChange={(e) => setDestStreet(e.target.value)}
                        placeholder="Rua / avenida (opcional)"
                        className="col-span-9 min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-[#1E2E4D] bg-slate-50 dark:bg-[#0D1729] text-xs sm:text-sm text-[var(--pm-text)] placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#2563EB]"
                      />
                      <input
                        id="dest-number"
                        aria-label="Número da casa de destino"
                        type="text"
                        value={destNumber}
                        onChange={(e) => setDestNumber(e.target.value)}
                        placeholder="Nº"
                        className="col-span-3 min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-[#1E2E4D] bg-slate-50 dark:bg-[#0D1729] text-xs sm:text-sm text-[var(--pm-text)] placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#2563EB]"
                      />
                      <input
                        id="dest-neighborhood"
                        aria-label="Bairro de destino"
                        type="text"
                        value={destNeighborhood}
                        onChange={(e) => setDestNeighborhood(e.target.value)}
                        placeholder="Bairro de destino (opcional)"
                        className="col-span-12 min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-[#1E2E4D] bg-slate-50 dark:bg-[#0D1729] text-xs sm:text-sm text-[var(--pm-text)] placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                  </div>
                </div>

                {/* Category Selector: Carro vs Moto (Mototáxi) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold pm-text-muted">Categoria</p>
                    <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      Moto econômica em Pirapemas
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      data-testid="category-car"
                      onClick={() => handleSelectVehicleCategory('car')}
                      className={`p-3 rounded-xl border text-left transition-colors space-y-1 ${
                        vehicleType === 'car'
                          ? 'border-[#2563EB] bg-[#2563EB]/15'
                          : 'border-slate-200 dark:border-[#1B2B49] bg-white/70 dark:bg-[#0D1729] hover:border-[#2563EB]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold flex items-center gap-1.5">
                          <Car className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />
                          Carro
                        </span>
                        <span className="font-mono text-xs font-bold tabular-nums">
                          {carEstimatedPrice !== null
                            ? formatBRL(carEstimatedPrice)
                            : `mín. ${formatBRL(settings.minimumFare)}`}
                        </span>
                      </div>
                      <p className="text-[11px] pm-text-muted">
                        {carEstimatedPrice !== null && passengerCount > 1
                          ? `${passengerCount} pessoas · ${formatBRL(carEstimatedPrice / passengerCount)} / passagem`
                          : 'Até 4 pessoas · Local e viagens'}
                      </p>
                    </button>

                    <button
                      type="button"
                      data-testid="category-moto"
                      onClick={() => handleSelectVehicleCategory('moto')}
                      className={`p-3 rounded-xl border text-left transition-colors space-y-1 ${
                        vehicleType === 'moto'
                          ? 'border-[#2563EB] bg-[#2563EB]/15'
                          : 'border-slate-200 dark:border-[#1B2B49] bg-white/70 dark:bg-[#0D1729] hover:border-[#2563EB]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold flex items-center gap-1.5">
                          <Bike className="w-4 h-4 text-amber-500" />
                          Mototáxi
                        </span>
                        <span className="font-mono text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {motoEstimatedPrice !== null
                            ? formatBRL(motoEstimatedPrice)
                            : `mín. ${formatBRL(settings.motoMinimumFare ?? 8)}`}
                        </span>
                      </div>
                      <p className="text-[11px] pm-text-muted">1 passageiro · Tarifa econômica</p>
                    </button>
                  </div>
                </div>

                {/* Passenger Count */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold pm-text-muted flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                      Passageiros
                    </p>
                    {vehicleType === 'moto' ? (
                      <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                        Moto transporta 1 passageiro
                      </span>
                    ) : (
                      (settings.extraPassengerFeePercent ?? 0) > 0 && (
                        <span className="text-[11px] font-medium pm-text-muted">
                          +{settings.extraPassengerFeePercent}% por pessoa extra
                        </span>
                      )
                    )}
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {[1, 2, 3, 4].map((count) => {
                      const disabledForMoto = vehicleType === 'moto' && count > 1;
                      const selectedCount = vehicleType === 'moto' ? 1 : passengerCount;
                      return (
                        <button
                          key={count}
                          type="button"
                          disabled={disabledForMoto}
                          onClick={() => setPassengerCount(count)}
                          className={`min-h-[42px] px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1 transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                            selectedCount === count
                              ? 'border-[#2563EB] bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-300'
                              : 'border-slate-200 dark:border-[#1B2B49] bg-white/70 dark:bg-[#0D1729] hover:border-[#2563EB]/60'
                          }`}
                        >
                          {count} {count === 1 ? 'pessoa' : 'pessoas'}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Payment Method */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold pm-text-muted">
                    Pagamento direto ao motorista
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('pix')}
                      className={`min-h-[44px] px-3 rounded-xl border text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                        paymentMethod === 'pix'
                          ? 'border-[#2563EB] bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-300'
                          : 'border-slate-200 dark:border-[#1B2B49] bg-white/70 dark:bg-[#0D1729] hover:border-[#2563EB]/60'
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
                          ? 'border-[#2563EB] bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-300'
                          : 'border-slate-200 dark:border-[#1B2B49] bg-white/70 dark:bg-[#0D1729] hover:border-[#2563EB]/60'
                      }`}
                    >
                      <Car className="w-4 h-4" />
                      Dinheiro
                    </button>
                  </div>
                </div>

                {/* Fare Estimation Box */}
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-[#1B2B49] bg-slate-50 dark:bg-[#080E1A] space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold pm-text-muted">
                      {!destCoords
                        ? 'Estimativa da corrida'
                        : routeLoading
                          ? 'Calculando rota pelas vias...'
                          : `${VEHICLE_CATEGORY_LABELS[vehicleType]} (${vehicleType === 'moto' ? 1 : passengerCount} ${(vehicleType === 'moto' ? 1 : passengerCount) === 1 ? 'pessoa' : 'pessoas'})`}
                    </span>
                    <div className="text-right">
                      <span
                        data-testid="estimated-fare-value"
                        className="font-mono text-2xl font-bold tabular-nums block"
                      >
                        {estimatedPrice !== null ? formatBRL(estimatedPrice) : 'R$ —'}
                      </span>
                      {perPassengerShare !== null && (
                        <span
                          data-testid="per-passenger-fare-value"
                          className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums"
                        >
                          {formatBRL(perPassengerShare)} por passagem ({passengerCount} pessoas)
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] pm-text-muted tabular-nums">
                    {!destCoords || estimatedDistanceKm === null ? (
                      <>Informe origem e destino para calcular rota e valor.</>
                    ) : roadRoute?.source === 'road' ? (
                      <>
                        Rota pelas vias: <strong className="text-[var(--pm-text)]">{estimatedDistanceKm.toFixed(1)} km</strong>
                        {roadRoute.durationMinutes
                          ? ` · Tempo aprox. ${formatDurationBR(roadRoute.durationMinutes)}`
                          : ''}
                      </>
                    ) : (
                      <>Distância estimada: ~{estimatedDistanceKm.toFixed(1)} km</>
                    )}
                  </p>
                  <p className="text-[11px] pm-text-muted tabular-nums">
                    {matchedRegionalRoute ? (
                      <>
                        Tabela regional Pirapemas → <strong className="text-[var(--pm-text)]">{matchedRegionalRoute.label}</strong>
                        {vehicleType === 'moto'
                          ? ' · Mototáxi (1 passageiro).'
                          : passengerCount > 1
                            ? ` · ${passengerCount} pessoas no carro.`
                            : ' · Carro (1 pessoa).'}
                      </>
                    ) : vehicleType === 'moto' ? (
                      <>
                        Mototáxi: Base {formatBRL(settings.motoBaseFare ?? 4.5)} +{' '}
                        {formatBRL(settings.motoPricePerKm ?? 1.6)}/km +{' '}
                        {formatBRL(settings.motoPricePerMinute ?? 0.25)}/min (mín.{' '}
                        {formatBRL(settings.motoMinimumFare ?? 8)}) · 1 passageiro.
                      </>
                    ) : (
                      <>
                        Base {formatBRL(settings.baseFare)} + {formatBRL(settings.pricePerKm)}/km +{' '}
                        {formatBRL(settings.pricePerMinute ?? 0)}/min (mín.{' '}
                        {formatBRL(settings.minimumFare)})
                        {passengerCount > 1 && (settings.extraPassengerFeePercent ?? 0) > 0
                          ? ` · +${(passengerCount - 1) * (settings.extraPassengerFeePercent ?? 0)}% por ${passengerCount - 1} ${passengerCount - 1 === 1 ? 'pessoa extra' : 'pessoas extras'}`
                          : ' · Valor base para 1 pessoa.'}
                      </>
                    )}
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={requesting}
                  data-testid="passenger-request-ride-btn"
                  className="w-full min-h-[50px] rounded-xl bg-[#1D63FF] hover:bg-[#1554E0] active:scale-[0.99] text-white text-sm sm:text-base font-bold shadow-lg shadow-blue-600/25 flex items-center justify-center gap-2 transition-all disabled:opacity-60"
                >
                  <Car className="w-4 h-4 shrink-0" />
                  <span>{requesting ? 'Solicitando...' : 'Solicitar corrida'}</span>
                </button>
              </form>
            )}
          </div>

          {/* Map Column — displayed strictly after the client clicks Solicitar corrida (activeRide) */}
          {activeRide && (
            <div
              data-testid="passenger-map-container"
              className="lg:col-span-7 order-1 lg:order-2 lg:sticky lg:top-20 space-y-4"
            >
              <OpenStreetMapView
                center={mapCenter}
                origin={mapOrigin}
                destination={mapDestination}
                driverLocation={activeRideLiveLocation}
                assignedDriverId={activeRide.driverId || null}
                assignedVehicleType={
                  activeRide.vehicleInfo?.vehicleType || activeRide.vehicleType || 'car'
                }
                onlineDrivers={onlineDrivers}
                rideStatus={activeRide.status}
                routeGeometry={roadRoute?.coordinates || null}
                approachRouteGeometry={approachRoadRoute?.coordinates || null}
                routeSource={roadRoute?.source || 'estimate'}
                onRequestGps={handleUseCurrentGpsAsOrigin}
                gpsSource={geo.source}
                onToggleFullScreen={() => setFullScreenMapOpen(true)}
                heightClass="h-[320px] lg:h-[520px]"
              />

              {geo.error && (
                <p className="text-xs pm-text-muted px-1">{geo.error}</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB: HISTORY */}
      {tab === 'history' && (
        <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="font-display text-lg font-bold">Histórico de corridas</h2>
            <p className="text-xs pm-text-muted mt-0.5">
              Corridas finalizadas ou canceladas são apagadas automaticamente após 24 horas para economizar dados.
            </p>
          </div>

          {rides.length === 0 ? (
            <p className="text-sm pm-text-muted py-8 text-center">
              Você ainda não solicitou nenhuma corrida.
            </p>
          ) : (
            <div className="divide-y divide-[var(--pm-border)]">
              {rides.map((ride) => {
                const ttlLabel = formatRemainingHistoryTtlBR(ride);
                return (
                <div
                  key={ride.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs pm-text-muted">
                      <span className="font-semibold text-[var(--pm-text)]">
                        {RIDE_STATUS_LABELS[ride.status]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDateTimeBR(ride.createdAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{ride.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'}</span>
                      {ttlLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            data-testid="ride-history-ttl"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400"
                          >
                            <Clock className="w-3 h-3" />
                            {ttlLabel}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-sm font-semibold">
                      {ride.destination.address}
                    </p>
                    <p className="text-xs pm-text-muted">Origem: {ride.origin.address}</p>
                    {ride.driverName && (
                      <p className="text-xs pm-text-muted">
                        Motorista: {ride.driverName}
                        {ride.vehicleInfo
                          ? ` · ${ride.vehicleInfo.brand} ${ride.vehicleInfo.model} (${ride.vehicleInfo.plate})`
                          : ''}
                      </p>
                    )}
                    {ride.cancelReason && (
                      <p className="text-xs text-red-600 dark:text-red-400">
                        Motivo: {ride.cancelReason}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <span className="font-mono text-base font-bold tabular-nums">
                      {formatBRL(ride.finalPrice ?? ride.estimatedPrice)}
                    </span>
                    {ride.status === 'completed' && !(ride.rated || ride.passengerRated) && ride.driverId && (
                      <button
                        type="button"
                        data-testid={`passenger-history-rate-btn-${ride.id}`}
                        onClick={() => openRatingModalForRide(ride)}
                        className="min-h-[38px] px-3.5 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] transition-colors"
                      >
                        Avaliar
                      </button>
                    )}
                    {(ride.rated || ride.passengerRated) && (
                      <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Avaliada
                      </span>
                    )}
                    {ride.driverId && (
                      <button
                        type="button"
                        onClick={() => setReportRide(ride)}
                        className="min-h-[38px] px-3 rounded-xl border pm-subcard text-xs font-semibold flex items-center gap-1 hover:opacity-90"
                      >
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                        Denunciar
                      </button>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB: NOTIFICATIONS */}
      {tab === 'notifications' && (
        <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold">
                Central de notificações
              </h2>
              <p className="text-xs pm-text-muted mt-0.5">
                Atualizações em tempo real sobre corridas e avisos importantes. Notificações são apagadas automaticamente após 24 horas para economizar dados.
              </p>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                data-testid="passenger-mark-all-notifs-btn"
                onClick={async () => {
                  const ids = notifications.filter((n) => !n.read).map((n) => n.id);
                  if (ids.length === 0) return;
                  if (onMarkAllNotificationsRead) {
                    await onMarkAllNotificationsRead(ids);
                  } else {
                    await Promise.all(ids.map((id) => onMarkNotificationRead(id)));
                  }
                }}
                className="min-h-[38px] px-3.5 rounded-xl border pm-subcard text-xs font-semibold text-[#2563EB] dark:text-blue-400 hover:opacity-90 inline-flex items-center gap-1.5"
              >
                <CheckCheck className="w-4 h-4" />
                <span>Marcar todas como lidas</span>
              </button>
            )}
          </div>

          <PushNotificationPanel
            pushTokens={pushTokens}
            onRegisterWebPush={onRegisterPushToken}
            onRegisterExpoToken={onRegisterExpoToken}
            onSendTestPush={onSendTestPush}
          />

          {sortedNotifications.length === 0 ? (
            <p className="text-sm pm-text-muted py-8 text-center">
              Nenhuma notificação registrada até o momento.
            </p>
          ) : (
            <div className="divide-y divide-[var(--pm-border)]">
              {sortedNotifications.map((notif) => {
                const ttlLabel = formatRemainingNotificationTtlBR(notif);
                const important = isImportantNotification(notif);
                return (
                <button
                  key={notif.id}
                  type="button"
                  onClick={() => {
                    if (!notif.read) onMarkNotificationRead(notif.id);
                    if (
                      notif.scheduledTripId ||
                      notif.scheduledBookingId ||
                      notif.scheduledChatId
                    ) {
                      onOpenScheduledNotification?.(notif);
                      setTab('scheduled');
                    } else if (notif.rideId) {
                      setTab('home');
                    }
                  }}
                  className={`w-full text-left py-4 px-3 rounded-xl transition-colors flex items-start justify-between gap-4 ${
                    notif.read
                      ? 'hover:bg-black/5 dark:hover:bg-white/5'
                      : 'bg-[#2563EB]/10 hover:bg-[#2563EB]/15'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {important && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[10px] font-bold">
                          <Sparkles className="w-2.5 h-2.5" />
                          Importante
                        </span>
                      )}
                      <p className="text-sm font-semibold">{notif.title}</p>
                    </div>
                    <p className="text-xs pm-text-muted">{notif.body}</p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] pm-text-muted">
                      <span>{formatDateTimeBR(notif.createdAt)}</span>
                      {ttlLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            data-testid="passenger-notif-ttl"
                            className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400"
                          >
                            <Clock className="w-3 h-3" />
                            {ttlLabel}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  {!notif.read && (
                    <span className="text-[11px] font-semibold text-[#2563EB] dark:text-blue-400 whitespace-nowrap">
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

      {/* TAB: PROFILE & HELP */}
      {tab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleSaveProfile}
            className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold">
              Perfil do passageiro
            </h2>
            {profileSavedMsg && (
              <p className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3">
                {profileSavedMsg}
              </p>
            )}
            <div>
              <label htmlFor="p-name" className="block text-xs font-semibold pm-text-muted mb-1">
                Nome completo
              </label>
              <input
                id="p-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
              />
            </div>
            <div>
              <label htmlFor="p-phone" className="block text-xs font-semibold pm-text-muted mb-1">
                Telefone
              </label>
              <input
                id="p-phone"
                type="tel"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold pm-text-muted mb-1">E-mail</label>
              <input
                type="email"
                value={user.email}
                disabled
                className="w-full min-h-[44px] px-3.5 rounded-xl border pm-muted-well pm-text-muted text-sm opacity-80"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] transition-colors"
            >
              Salvar alterações
            </button>
          </form>

          <div className="space-y-6">
            {/* Passenger Ratings Summary & History */}
            <section
              data-testid="passenger-rating-history-card"
              className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold">Minha avaliação</h2>
                  <p className="text-xs pm-text-muted mt-0.5">
                    Notas e comentários recebidos dos motoristas nas corridas concluídas.
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-xl font-bold flex items-center justify-end gap-1">
                    <Star className="w-5 h-5 fill-amber-400 text-amber-400" />
                    {passengerRatingStats.average.toFixed(1)}
                  </p>
                  <p className="text-[11px] pm-text-muted">
                    {passengerRatingStats.count}{' '}
                    {passengerRatingStats.count === 1 ? 'avaliação' : 'avaliações'}
                  </p>
                </div>
              </div>

              {receivedRatings.length === 0 ? (
                <p className="text-xs pm-text-muted py-3 text-center pm-subcard border rounded-xl">
                  Você ainda não recebeu avaliações de motoristas.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                  {receivedRatings.map((rat) => (
                    <div key={rat.id} className="p-3 rounded-xl pm-subcard border space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold flex items-center gap-1">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                          {rat.score.toFixed(1)}
                        </span>
                        <span className="pm-text-muted">{formatDateTimeBR(rat.createdAt)}</span>
                      </div>
                      <p className="text-[var(--pm-text)]">
                        {rat.comment || 'Sem comentário adicional.'}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {theme && onToggleTheme && (
              <section className="pm-card border rounded-2xl p-5 flex items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-sm font-bold">Aparência do aplicativo</h2>
                  <p className="text-xs pm-text-muted mt-0.5">
                    {theme === 'dark'
                      ? 'Modo escuro ativo para maior conforto visual.'
                      : 'Modo claro ativo com contraste suave.'}
                  </p>
                </div>
                <ThemeToggleButton theme={theme} onToggle={onToggleTheme} variant="surface" />
              </section>
            )}

            {onLogout && (
              <section className="pm-card border rounded-2xl p-5 flex items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-sm font-bold">Conta e sessão</h2>
                  <p className="text-xs pm-text-muted mt-0.5">
                    Encerre sua sessão neste aparelho com segurança.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="passenger-logout-btn"
                  onClick={onLogout}
                  className="min-h-[40px] px-4 rounded-xl border border-red-500/35 bg-red-500/10 text-red-600 dark:text-red-300 text-xs font-bold hover:bg-red-500/15 active:scale-[0.98] transition-all inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sair da conta</span>
                </button>
              </section>
            )}

            <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2">
                <HelpCircle className="w-5 h-5 text-[#2563EB] dark:text-blue-400" />
                <h2 className="font-display text-lg font-bold">Ajuda e suporte</h2>
              </div>
              <div className="space-y-3 text-sm pm-text-muted">
                <p>
                  <strong className="text-[var(--pm-text)]">Pagamentos na versão Beta:</strong>{' '}
                  realizados diretamente ao motorista em Dinheiro ou Pix ao final da corrida. O
                  PiraMobi Beta não armazena dados de cartão.
                </p>
                <p>
                  <strong className="text-[var(--pm-text)]">Privacidade:</strong> seu telefone e
                  histórico são mantidos em sigilo e protegidos conforme nossa Política de
                  Privacidade.
                </p>
                <p>
                  <strong className="text-[var(--pm-text)]">Suporte:</strong> suporte@piramobi.app
                  · Atendimento em horário comercial.
                </p>
                <div className="pt-2 border-t pm-divider flex flex-wrap gap-2">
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
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Cancel Ride Modal */}
      {cancelModalOpen && activeRide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cancelar corrida"
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
        >
          <div className="pm-card border rounded-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="font-display text-lg font-bold">
              Deseja cancelar a corrida?
            </h3>
            {cancelError && (
              <div
                role="alert"
                data-testid="passenger-cancel-error"
                className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300"
              >
                {cancelError}
              </div>
            )}
            <div className="space-y-2">
              {PASSENGER_CANCEL_REASONS.map((reason) => (
                <label
                  key={reason}
                  className="flex items-center gap-2.5 p-3 rounded-xl border pm-subcard text-sm cursor-pointer hover:opacity-95"
                >
                  <input
                    type="radio"
                    name="passenger-cancel-reason"
                    checked={cancelReason === reason}
                    onChange={() => setCancelReason(reason)}
                    disabled={cancellingRide}
                  />
                  <span>{reason}</span>
                </label>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                disabled={cancellingRide}
                onClick={() => {
                  setCancelError(null);
                  setCancelModalOpen(false);
                }}
                className="min-h-[44px] rounded-xl border pm-subcard text-sm font-semibold disabled:opacity-50"
              >
                Voltar
              </button>
              <button
                type="button"
                data-testid="passenger-confirm-cancel-btn"
                disabled={cancellingRide}
                onClick={handleConfirmCancel}
                className="min-h-[44px] rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-60"
              >
                {cancellingRide ? 'Cancelando...' : 'Confirmar cancelamento'}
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
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
        >
          <form
            onSubmit={handleConfirmRating}
            className="pm-card border rounded-2xl max-w-md w-full p-6 space-y-4"
          >
            <div>
              <h3 className="font-display text-lg font-bold">
                Avaliar motorista
              </h3>
              <p className="text-xs pm-text-muted mt-0.5">
                Como foi sua corrida com {ratingRide.driverName || 'o motorista'}?
              </p>
            </div>

            {ratingError && (
              <div
                role="alert"
                data-testid="passenger-rating-error"
                className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300"
              >
                {ratingError}
              </div>
            )}

            {ratingRide.paymentMethod === 'pix' && ratingRide.driverPixKey && (
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-emerald-700 dark:text-emerald-300">
                    Pagar corrida via Pix ({formatBRL(ratingRide.finalPrice ?? ratingRide.estimatedPrice)})
                  </span>
                  <span className="pm-text-muted">{detectPixKeyLabel(ratingRide.driverPixKey)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-2.5 py-1.5 rounded-lg pm-card border font-mono text-xs select-all truncate">
                    {ratingRide.driverPixKey}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopyDriverPixKey(ratingRide.id, ratingRide.driverPixKey!)}
                    className="min-h-[36px] px-3 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 flex items-center gap-1 whitespace-nowrap"
                  >
                    {copiedPixRideId === ratingRide.id ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Copiado!
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copiar Pix
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-center gap-2 py-2">
              {[1, 2, 3, 4, 5].map((num) => (
                <button
                  key={num}
                  type="button"
                  disabled={submittingRating}
                  aria-label={`Nota ${num} de 5`}
                  onClick={() => setRatingScore(num)}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-50"
                >
                  <Star
                    className={`w-7 h-7 ${
                      num <= ratingScore
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-slate-400 dark:text-slate-600'
                    }`}
                  />
                </button>
              ))}
            </div>

            <div>
              <label htmlFor="rating-comment" className="block text-xs font-semibold pm-text-muted mb-1">
                Comentário (opcional)
              </label>
              <textarea
                id="rating-comment"
                rows={3}
                maxLength={400}
                disabled={submittingRating}
                value={ratingComment}
                onChange={(e) => setRatingComment(e.target.value)}
                placeholder="Conte brevemente como foi a viagem..."
                className="w-full p-3 rounded-xl border pm-input text-sm focus:outline-none focus:border-[#2563EB] disabled:opacity-60"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={submittingRating}
                onClick={() => {
                  setRatingError(null);
                  setRatingRide(null);
                }}
                className="min-h-[44px] rounded-xl border pm-subcard text-sm font-semibold disabled:opacity-50"
              >
                Agora não
              </button>
              <button
                type="submit"
                data-testid="passenger-submit-rating-btn"
                disabled={submittingRating}
                className="min-h-[44px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] disabled:opacity-60"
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
        data-testid="passenger-mobile-bottom-nav"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#070B14]/95 backdrop-blur-md border-t border-slate-800/80 grid grid-cols-4 min-h-16 pt-1 safe-pb"
      >
        {[
          { id: 'home' as const, label: 'Início', icon: Home },
          { id: 'scheduled' as const, label: 'Agendamentos', icon: CalendarClock },
          { id: 'history' as const, label: 'Corridas', icon: History },
          { id: 'profile' as const, label: 'Perfil', icon: User },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`passenger-mobile-tab-${item.id}`}
              aria-label={
                item.id === 'scheduled' && scheduledUnreadChatsCount > 0
                  ? `Agendamentos (${scheduledUnreadChatsCount} mensagens não lidas)`
                  : item.label
              }
              onClick={() => setTab(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold active:scale-95 transition-all ${
                active ? 'text-[#3B82F6]' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <span className="relative inline-flex">
                <Icon className="w-5 h-5" />
                {item.id === 'scheduled' && scheduledUnreadChatsCount > 0 && (
                  <span
                    data-testid="passenger-mobile-scheduled-badge"
                    className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-emerald-500 text-white text-[9px] font-bold flex items-center justify-center leading-none ring-2 ring-[#070B14] tabular-nums"
                  >
                    {scheduledUnreadChatsCount > 99 ? '99+' : scheduledUnreadChatsCount}
                  </span>
                )}
              </span>
              <span className="whitespace-nowrap">{item.label}</span>
              {active && (
                <span
                  aria-hidden="true"
                  className="mt-0.5 w-7 h-[2.5px] rounded-full bg-[#2563EB]"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Fullscreen Map Modal */}
      {fullScreenMapOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mapa do passageiro em tela cheia"
          data-testid="passenger-fullscreen-map"
          className="fixed inset-0 z-50 bg-[var(--pm-bg)] flex flex-col"
        >
          <div className="flex-none px-4 sm:px-6 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-[var(--pm-surface)] dark:bg-[#070B14] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#2563EB] dark:text-[#60A5FA] truncate">
                {activeRide
                  ? RIDE_STATUS_LABELS[activeRide.status]
                  : 'Mapa PiraMobi · Pirapemas - MA'}
              </p>
              <p className="text-xs sm:text-sm font-semibold text-[var(--pm-text)] truncate">
                {destAddress
                  ? `${originAddress} → ${destAddress}`
                  : geo.source === 'gps'
                    ? 'Sua localização atual está ativa no mapa'
                    : 'Selecione origem e destino para visualizar a rota'}
              </p>
            </div>
            <button
              type="button"
              data-testid="passenger-exit-fullscreen-btn"
              onClick={() => setFullScreenMapOpen(false)}
              className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-xs font-bold flex items-center gap-1.5 hover:opacity-90 whitespace-nowrap shrink-0"
            >
              <Minimize2 className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />
              <span>Fechar</span>
            </button>
          </div>
          <OpenStreetMapView
            center={mapCenter}
            origin={mapOrigin}
            destination={mapDestination}
            driverLocation={activeRide ? activeRideLiveLocation : null}
            assignedDriverId={activeRide?.driverId || null}
            assignedVehicleType={
              activeRide
                ? activeRide.vehicleInfo?.vehicleType || activeRide.vehicleType || 'car'
                : vehicleType
            }
            onlineDrivers={onlineDrivers}
            rideStatus={activeRide?.status || null}
            routeGeometry={roadRoute?.coordinates || null}
            approachRouteGeometry={activeRide ? approachRoadRoute?.coordinates || null : null}
            routeSource={roadRoute?.source || 'estimate'}
            onRequestGps={handleUseCurrentGpsAsOrigin}
            gpsSource={geo.source}
            isFullScreen
            onToggleFullScreen={() => setFullScreenMapOpen(false)}
            heightClass="flex-1 min-h-0"
          />
        </div>
      )}

      {/* Report Driver Modal */}
      {reportRide && reportRide.driverId && (
        <ReportModal
          ride={reportRide}
          reporterId={user.uid}
          reporterName={user.name}
          reporterRole="passenger"
          reportedUserId={reportRide.driverId}
          reportedUserName={reportRide.driverName || 'Motorista'}
          reportedUserRole="driver"
          onSubmit={async (payload) => {
            await onSubmitReport(payload);
            setReportFeedback(
              'Denúncia registrada com sucesso e enviada para análise da administração.'
            );
          }}
          onClose={() => setReportRide(null)}
        />
      )}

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
