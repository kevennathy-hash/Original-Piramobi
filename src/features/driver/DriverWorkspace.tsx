import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bike,
  Bus,
  CalendarClock,
  Car,
  CheckCheck,
  CheckCircle2,
  Clock,
  DollarSign,
  ExternalLink,
  History,
  KeyRound,
  LogOut,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Power,
  Radar,
  Sparkles,
  Star,
  User,
  Volume2,
  VolumeX,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { DriverFinancePanel } from '../../components/DriverFinancePanel';
import { LegalDocumentPage, type LegalDocType } from '../../components/LegalDocumentModal';
import { OpenStreetMapView } from '../../components/OpenStreetMapView';
import { PushNotificationPanel } from '../../components/PushNotificationPanel';
import { ReportModal } from '../../components/ReportModal';
import { RideChatPanel } from '../../components/RideChatPanel';
import { DriverScheduledView } from '../scheduled/DriverScheduledView';
import { ThemeToggleButton } from '../../components/ThemeToggleButton';
import type { AppTheme } from '../../utils/theme';
import {
  BETA_COMPLIANCE_NOTICE,
  DRIVER_CANCEL_REASONS,
  RIDE_STATUS_LABELS,
  VEHICLE_CATEGORY_LABELS,
} from '../../constants';
import { useGeolocation } from '../../hooks/useGeolocation';
import { useRoadRoute } from '../../hooks/useRoadRoute';
import {
  getMedianBackgroundGpsStatusNotice,
  syncMedianBackgroundLocation,
} from '../../services/medianBridge';
import type {
  AppNotification,
  DriverCommissionRecord,
  DriverMonthlyStatement,
  DriverProfile,
  OnlineDriverPresence,
  PushTokenRecord,
  RatingRecord,
  ReportCategory,
  Ride,
  RideChatMessage,
  RideLiveTracking,
  RideStatus,
  RideTrackingMetrics,
  ScheduledTrip,
  ScheduledTripBooking,
  ScheduledTripChat,
  ScheduledTripMessage,
  ScheduledTripTicket,
  SeatStatus,
  TariffSettings,
  UserProfile,
  UserRatingSummary,
  Vehicle,
  VehicleCategory,
} from '../../types';
import { isPickupApproachPhase } from '../../utils/mapFraming';
import {
  formatRemainingHistoryTtlBR,
  formatRemainingNotificationTtlBR,
} from '../../utils/rideHistoryRetention';
import {
  formatBRL,
  formatDateTimeBR,
  isActiveRideStatus,
  isValidBrazilianPlate,
  isValidPixKey,
  normalizePlate,
  resolveDriverNavigationTarget,
  sanitizePixKey,
} from '../../utils/rideEngine';
import {
  getActiveAlertRideIds,
  playDriverRideAlertTone,
  unlockRideAlertAudio,
} from '../../utils/rideSoundAlert';
import { formatCountdownMMSS } from '../../utils/rideTimeout';
import { calculateDirectDistanceMeters } from '../../utils/rideTracking';
import {
  BOARDING_CONFIRMATION_WINDOW_MS,
  evaluateAutomatedRideLifecycle,
  evaluateDestinationProximityAlert,
  evaluateLocationSampleGate,
  formatDriverStandbyLocationStatus,
  formatDriverTrackingStatusMessage,
  selectAdaptiveTrackingIntervalMs,
} from '../../utils/smartRideTracking';
import {
  canSwitchVehicleMode,
  getActiveDriverVehicle,
  isVehicleComplete,
} from '../../utils/vehicleSwitch';
import {
  formatBellBadgeCount,
  getUnreadNotificationCount,
  isImportantNotification,
  sortNotificationsForDisplay,
} from '../../utils/notifications';
import {
  filterDriverOpenRides,
  formatRideActionErrorBR,
  isRideUnavailableOrTerminalError,
} from '../../utils/rideResponseActions';
import {
  formatRatingErrorBR,
  formatRideCompletionErrorBR,
  resolveLiveRatingStats,
} from '../../utils/rideCompletionAndRating';
import { formatDisplayFirstNameInitial } from '../../utils/securityPrivacy';

export type DriverTab =
  | 'operation'
  | 'scheduled'
  | 'earnings'
  | 'vehicle'
  | 'notifications'
  | 'profile';

function DriverOpenRideCountdownBadge({ expiresAt }: { expiresAt: number }) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);

  const remainingSec = Math.max(0, Math.ceil((expiresAt - nowMs) / 1000));
  return (
    <p className="font-mono text-[11px] text-amber-600 dark:text-amber-400 tabular-nums flex items-center justify-end gap-1">
      <Clock className="w-3 h-3" />
      {formatCountdownMMSS(remainingSec)}
    </p>
  );
}

interface VehicleDraft {
  brand: string;
  model: string;
  color: string;
  plate: string;
  year: string;
}

function toDraft(vehicle: Vehicle | null): VehicleDraft {
  return {
    brand: vehicle?.brand || '',
    model: vehicle?.model || '',
    color: vehicle?.color || '',
    plate: vehicle?.plate || '',
    year: String(vehicle?.year || 2023),
  };
}

interface DriverWorkspaceProps {
  user: UserProfile;
  driver: DriverProfile;
  vehicles: Vehicle[];
  driverRides: Ride[];
  liveTracking?: RideLiveTracking | null;
  openRides: Ride[];
  notifications: AppNotification[];
  pushTokens: PushTokenRecord[];
  onlineDrivers: OnlineDriverPresence[];
  settings: TariffSettings;
  onToggleOnline: (
    online: boolean,
    location?: { lat: number; lng: number },
    gpsActive?: boolean
  ) => Promise<void>;
  onSyncDriverGps: (location: { lat: number; lng: number }, gpsActive: boolean) => Promise<void>;
  onSyncApproachTracking: (params: {
    ride: Ride;
    driverLocation: { lat: number; lng: number };
    accuracyMeters: number;
    speedMps?: number | null;
    heading?: number | null;
    nextStatus?: 'driver_en_route' | 'driver_arriving' | 'driver_nearby' | 'driver_arrived';
    triggerProximityPush: boolean;
    triggerArrivalPush: boolean;
    triggerDestinationProximityPush?: boolean;
    distanceToPickupMeters?: number;
    distanceToDestMeters?: number;
    etaMinutes?: number | null;
    etaDistanceKm?: number | null;
    etaUnavailable?: boolean;
    etaUpdatedAt?: string;
    updatesCount?: number;
    skippedStaticCount?: number;
    skippedLowAccuracyCount?: number;
    gpsFailuresCount?: number;
    intervalSumMs?: number;
    intervalCount?: number;
    consecutiveArrivalReadings?: number;
    trackingMetrics?: RideTrackingMetrics;
  }) => Promise<void>;
  onAcceptRide: (
    rideId: string,
    location?: { lat: number; lng: number }
  ) => Promise<{ accepted: boolean; reason?: string }>;
  onDeclineRide: (rideId: string) => Promise<void>;
  onAdvanceRideStatus: (
    ride: Ride,
    nextStatus: RideStatus,
    location?: { lat: number; lng: number }
  ) => Promise<void>;
  onCancelRide: (rideId: string, reason: string) => Promise<void>;
  onSaveVehicle: (vehicle: Omit<Vehicle, 'id' | 'driverId'>) => Promise<void>;
  onSwitchVehicleMode: (
    targetType: VehicleCategory,
    hasActiveRide: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
  onUpdateProfile: (updates: { name: string; phone: string }) => Promise<void>;
  onUpdatePixKey?: (pixKey: string) => Promise<void>;
  onMarkNotificationRead: (id: string) => Promise<void>;
  onMarkAllNotificationsRead?: (ids: string[]) => Promise<void>;
  onRegisterPushToken: () => Promise<void>;
  onRegisterExpoToken: (expoToken: string) => Promise<void>;
  onSendTestPush: () => Promise<{ ok: boolean; message: string }>;
  onSubmitPassengerRating: (params: {
    rideId: string;
    passengerId: string;
    score: number;
    comment: string;
  }) => Promise<void>;
  driverRatingSummary?: UserRatingSummary | null;
  receivedRatings?: RatingRecord[];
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
  commissions?: DriverCommissionRecord[];
  monthlyStatements?: DriverMonthlyStatement[];
  onReportCommissionPayment?: (params: {
    commissionIds: string[];
    paymentNote?: string;
  }) => Promise<void>;
  scheduledTrips?: ScheduledTrip[];
  scheduledBookings?: ScheduledTripBooking[];
  scheduledTickets?: ScheduledTripTicket[];
  scheduledChats?: ScheduledTripChat[];
  scheduledMessages?: ScheduledTripMessage[];
  onCreateScheduledTrip?: (params: {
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
  onUpdateScheduledTrip?: (params: {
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
  onStartScheduledTrip?: (trip: ScheduledTrip) => Promise<void>;
  onCompleteScheduledTrip?: (trip: ScheduledTrip) => Promise<void>;
  onCancelScheduledTrip?: (trip: ScheduledTrip, reason: string) => Promise<void>;
  onValidateScheduledTicket?: (params: {
    trip: ScheduledTrip;
    ticketId: string;
  }) => Promise<{ ticket: ScheduledTripTicket; trip: ScheduledTrip }>;
  onToggleScheduledSeatBlock?: (params: {
    trip: ScheduledTrip;
    seatNumber: number;
  }) => Promise<{
    trip: ScheduledTrip;
    seatNumber: number;
    nextStatus: 'available' | 'blocked';
  }>;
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
  requestedTabSignal?: { tab: DriverTab; seq: number } | null;
}

export function DriverWorkspace({
  user,
  driver,
  vehicles,
  driverRides,
  liveTracking = null,
  openRides,
  notifications,
  pushTokens,
  onlineDrivers,
  settings,
  onToggleOnline,
  onSyncDriverGps,
  onSyncApproachTracking,
  onAcceptRide,
  onDeclineRide,
  onAdvanceRideStatus,
  onCancelRide,
  onSaveVehicle,
  onSwitchVehicleMode,
  onUpdateProfile,
  onUpdatePixKey,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onRegisterPushToken,
  onRegisterExpoToken,
  onSendTestPush,
  onSubmitPassengerRating,
  driverRatingSummary = null,
  receivedRatings = [],
  onSubmitReport,
  chatMessages = [],
  onSendChatMessage,
  commissions = [],
  monthlyStatements = [],
  onReportCommissionPayment,
  scheduledTrips = [],
  scheduledBookings = [],
  scheduledTickets = [],
  scheduledChats = [],
  scheduledMessages = [],
  onCreateScheduledTrip,
  onUpdateScheduledTrip,
  onStartScheduledTrip,
  onCompleteScheduledTrip,
  onCancelScheduledTrip,
  onValidateScheduledTicket,
  onToggleScheduledSeatBlock,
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
}: DriverWorkspaceProps) {
  const [tab, setTab] = useState<DriverTab>('operation');
  const [openLegalDoc, setOpenLegalDoc] = useState<LegalDocType | null>(null);
  const [expiryCheckNowMs, setExpiryCheckNowMs] = useState(() => Date.now());

  const scheduledUnreadChatsCount = useMemo(
    () =>
      scheduledChats.reduce(
        (acc, c) => acc + (c.status === 'active' ? c.unreadByDriver || 0 : 0),
        0
      ),
    [scheduledChats]
  );

  useEffect(() => {
    if (requestedTabSignal) {
      setTab(requestedTabSignal.tab);
    }
  }, [requestedTabSignal]);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [busyRideId, setBusyRideId] = useState<string | null>(null);
  const [decliningRideId, setDecliningRideId] = useState<string | null>(null);
  const [optimisticDeclinedIds, setOptimisticDeclinedIds] = useState<string[]>([]);
  const [switchingVehicle, setSwitchingVehicle] = useState(false);
  const [fullScreenNavOpen, setFullScreenNavOpen] = useState(false);

  useEffect(() => {
    setOptimisticDeclinedIds([]);
    setActionMsg(null);
  }, [user.uid]);

  const activeRide = useMemo(
    () => driverRides.find((r) => isActiveRideStatus(r.status)) || null,
    [driverRides]
  );

  const geo = useGeolocation(Boolean(driver.online || activeRide));

  useEffect(() => {
    const shouldTrack = Boolean(driver.online || activeRide);
    syncMedianBackgroundLocation({
      enabled: shouldTrack,
      inActiveRide: Boolean(activeRide),
    });
    return () => {
      syncMedianBackgroundLocation({ enabled: false });
    };
  }, [driver.online, activeRide?.id]);

  // Separate registered vehicles cleanly into Car, Moto and Van
  const {
    activeType: driverVehicleType,
    activeVehicle,
    car: carVehicle,
    moto: motoVehicle,
    van: vanVehicle,
  } = useMemo(() => getActiveDriverVehicle(vehicles, driver), [vehicles, driver]);

  // Continuous incoming ride alert sound state
  const [soundMutedGlobal, setSoundMutedGlobal] = useState(false);
  const [mutedRideIds, setMutedRideIds] = useState<string[]>([]);
  const [soundPulseCount, setSoundPulseCount] = useState(0);

  // Cancel modal
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState(DRIVER_CANCEL_REASONS[0]);
  const [cancellingRide, setCancellingRide] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Passenger rating modal (after ride completion)
  const [ratingRide, setRatingRide] = useState<Ride | null>(null);
  const [ratingScore, setRatingScore] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [submittingRating, setSubmittingRating] = useState(false);
  const [ratingError, setRatingError] = useState<string | null>(null);
  const ratingSubmitLockRef = useRef(false);

  const driverRatingStats = useMemo(
    () =>
      resolveLiveRatingStats({
        summary: driverRatingSummary,
        receivedRatings,
        fallbackAverage: driver.rating,
      }),
    [driverRatingSummary, receivedRatings, driver.rating]
  );

  // Report modal
  const [reportRide, setReportRide] = useState<Ride | null>(null);
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);

  // Independent Car, Moto and Van forms so data never collides or overwrites
  const [carDraft, setCarDraft] = useState<VehicleDraft>(() => toDraft(carVehicle));
  const [motoDraft, setMotoDraft] = useState<VehicleDraft>(() => toDraft(motoVehicle));
  const [vanDraft, setVanDraft] = useState<VehicleDraft>(() => toDraft(vanVehicle));
  const [savingCar, setSavingCar] = useState(false);
  const [savingMoto, setSavingMoto] = useState(false);
  const [savingVan, setSavingVan] = useState(false);
  const [carFeedback, setCarFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [motoFeedback, setMotoFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [vanFeedback, setVanFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Profile & Pix form
  const [editName, setEditName] = useState(user.name);
  const [editPhone, setEditPhone] = useState(user.phone);
  const [editPixKey, setEditPixKey] = useState(driver.pixKey || '');
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const trackingTelemetryRef = useRef<{
    rideId: string;
    lastSentSample: { lat: number; lng: number; timestampMs: number } | null;
    proximitySent: boolean;
    arrivalSent: boolean;
    destinationProximitySent: boolean;
    lastStatus?: RideStatus;
    consecutiveArrivalReadings: number;
    updatesCount: number;
    skippedStaticCount: number;
    skippedLowAccuracyCount: number;
    intervalSumMs: number;
    intervalCount: number;
  } | null>(null);

  const [boardingClockMs, setBoardingClockMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setCarDraft(toDraft(carVehicle));
  }, [
    carVehicle?.id,
    carVehicle?.brand,
    carVehicle?.model,
    carVehicle?.color,
    carVehicle?.plate,
    carVehicle?.year,
  ]);

  useEffect(() => {
    setMotoDraft(toDraft(motoVehicle));
  }, [
    motoVehicle?.id,
    motoVehicle?.brand,
    motoVehicle?.model,
    motoVehicle?.color,
    motoVehicle?.plate,
    motoVehicle?.year,
  ]);

  useEffect(() => {
    setVanDraft(toDraft(vanVehicle));
  }, [
    vanVehicle?.id,
    vanVehicle?.brand,
    vanVehicle?.model,
    vanVehicle?.color,
    vanVehicle?.plate,
    vanVehicle?.year,
  ]);

  useEffect(() => {
    setEditPixKey(driver.pixKey || '');
  }, [driver.pixKey]);

  // Re-evaluate open-ride expiration precisely when the next request expires (no 1s root interval)
  useEffect(() => {
    if (!driver.online || activeRide || openRides.length === 0) return;
    const currentNow = Date.now();
    setExpiryCheckNowMs(currentNow);
    const futureExpiries = openRides
      .map((r) => r.expiresAt)
      .filter((ts): ts is number => typeof ts === 'number' && Number.isFinite(ts) && ts > currentNow);
    if (futureExpiries.length === 0) return;
    const earliestExpiry = Math.min(...futureExpiries);
    const delayMs = Math.max(250, Math.min(earliestExpiry - currentNow + 100, 60_000));
    const timer = window.setTimeout(() => {
      setExpiryCheckNowMs(Date.now());
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [driver.online, activeRide?.id, openRides]);

  const onSyncDriverGpsRef = useRef(onSyncDriverGps);
  onSyncDriverGpsRef.current = onSyncDriverGps;
  const onSyncApproachTrackingRef = useRef(onSyncApproachTracking);
  onSyncApproachTrackingRef.current = onSyncApproachTracking;

  // Sync live GPS coordinates to map presence ONLY when online without an active tracked ride
  // (active rides write exclusively to single-doc rideTracking/{rideId} via adaptive gatekeeper)
  useEffect(() => {
    if (!driver.online || activeRide) return;
    const timer = window.setTimeout(() => {
      onSyncDriverGpsRef.current({ lat: geo.lat, lng: geo.lng }, geo.source === 'gps');
    }, 800);
    return () => window.clearTimeout(timer);
  }, [driver.online, activeRide?.id, geo.lat, geo.lng, geo.source]);

  const driverPoint = useMemo(() => ({ lat: geo.lat, lng: geo.lng }), [geo.lat, geo.lng]);
  const driverGpsActive = geo.source === 'gps';
  const isPickupStop = Boolean(activeRide && isPickupApproachPhase(activeRide.status));
  const approachOriginPoint = useMemo(() => {
    if (driverGpsActive) return driverPoint;
    if (
      activeRide?.driverLocation &&
      Number.isFinite(activeRide.driverLocation.lat) &&
      Number.isFinite(activeRide.driverLocation.lng)
    ) {
      return activeRide.driverLocation;
    }
    return null;
  }, [driverGpsActive, driverPoint, activeRide?.driverLocation]);

  const shouldFetchDriverApproach = Boolean(activeRide && isPickupStop && approachOriginPoint);
  const {
    route: driverApproachRoute,
    etaAvailable: driverApproachEtaAvailable,
    fetchedAtMs: driverApproachEtaFetchedAtMs,
    usingOfflineSavedRoute: usingOfflineApproachRoute,
    recalculating: approachRecalculating,
  } = useRoadRoute(
    shouldFetchDriverApproach ? approachOriginPoint : null,
    shouldFetchDriverApproach ? activeRide?.origin : null,
    {
      throttleMovingOrigin: true,
      rideId: activeRide?.id,
      stopPhase: 'pickup',
      gpsAccuracyMeters: geo.accuracy,
    }
  );

  const shouldFetchInProgressRoute = Boolean(
    activeRide && activeRide.status === 'in_progress' && driverGpsActive
  );
  const {
    route: driverInProgressRoute,
    etaAvailable: driverInProgressEtaAvailable,
    fetchedAtMs: driverInProgressEtaFetchedAtMs,
    usingOfflineSavedRoute: usingOfflineInProgressRoute,
    recalculating: inProgressRecalculating,
  } = useRoadRoute(
    shouldFetchInProgressRoute ? driverPoint : null,
    shouldFetchInProgressRoute ? activeRide?.destination : null,
    {
      throttleMovingOrigin: true,
      rideId: activeRide?.id,
      stopPhase: 'destination',
      gpsAccuracyMeters: geo.accuracy,
    }
  );

  const routeAndSettingsRef = useRef({
    settings,
    driverApproachRoute,
    driverApproachEtaAvailable,
    driverApproachEtaFetchedAtMs,
    driverInProgressRoute,
    driverInProgressEtaAvailable,
    driverInProgressEtaFetchedAtMs,
    liveTracking,
  });
  routeAndSettingsRef.current = {
    settings,
    driverApproachRoute,
    driverApproachEtaAvailable,
    driverApproachEtaFetchedAtMs,
    driverInProgressRoute,
    driverInProgressEtaAvailable,
    driverInProgressEtaFetchedAtMs,
    liveTracking,
  };

  useEffect(() => {
    if (activeRide?.status !== 'in_progress' || !activeRide.startedAt) return;
    const startedMs = new Date(activeRide.startedAt).getTime();
    if (Number.isNaN(startedMs)) return;
    const now = Date.now();
    setBoardingClockMs(now);
    const remainingMs = startedMs + BOARDING_CONFIRMATION_WINDOW_MS - now;
    if (remainingMs <= 0) return;
    const timer = window.setTimeout(() => {
      setBoardingClockMs(Date.now());
    }, remainingMs + 100);
    return () => window.clearTimeout(timer);
  }, [activeRide?.id, activeRide?.status, activeRide?.startedAt]);

  // Adaptive GPS tracking + gatekeeper + automated 6-step lifecycle for active tracked rides
  useEffect(() => {
    if (
      !activeRide ||
      (activeRide.status !== 'accepted' &&
        activeRide.status !== 'driver_en_route' &&
        activeRide.status !== 'driver_arriving' &&
        activeRide.status !== 'driver_nearby' &&
        activeRide.status !== 'driver_arrived' &&
        activeRide.status !== 'in_progress')
    ) {
      trackingTelemetryRef.current = null;
      return;
    }

    const {
      settings: latestSettings,
      driverApproachRoute: latestApproachRoute,
      driverApproachEtaAvailable: latestApproachEtaAvailable,
      driverApproachEtaFetchedAtMs: latestApproachEtaFetchedAtMs,
      driverInProgressRoute: latestInProgressRoute,
      driverInProgressEtaAvailable: latestInProgressEtaAvailable,
      driverInProgressEtaFetchedAtMs: latestInProgressEtaFetchedAtMs,
      liveTracking: latestLiveTracking,
    } = routeAndSettingsRef.current;

    const prevState =
      trackingTelemetryRef.current?.rideId === activeRide.id
        ? trackingTelemetryRef.current
        : {
            rideId: activeRide.id,
            lastSentSample: null,
            proximitySent: Boolean(activeRide.proximityNotifiedAt),
            arrivalSent: Boolean(activeRide.arrivedNotifiedAt),
            destinationProximitySent: false,
            lastStatus: activeRide.status,
            consecutiveArrivalReadings: latestLiveTracking?.consecutiveArrivalReadings ?? 0,
            updatesCount:
              latestLiveTracking?.updatesCount ?? activeRide.trackingMetrics?.updatesCount ?? 0,
            skippedStaticCount:
              latestLiveTracking?.skippedStaticCount ??
              activeRide.trackingMetrics?.skippedStaticCount ??
              0,
            skippedLowAccuracyCount:
              latestLiveTracking?.skippedLowAccuracyCount ??
              activeRide.trackingMetrics?.skippedLowAccuracyCount ??
              0,
            intervalSumMs: latestLiveTracking?.intervalSumMs ?? 0,
            intervalCount: latestLiveTracking?.intervalCount ?? 0,
          };

    trackingTelemetryRef.current = prevState;

    const targetPoint =
      activeRide.status === 'in_progress' ? activeRide.destination : activeRide.origin;
    const distanceToTargetMeters = calculateDirectDistanceMeters(
      { lat: geo.lat, lng: geo.lng },
      targetPoint
    );
    const distanceToPickupMeters = calculateDirectDistanceMeters(
      { lat: geo.lat, lng: geo.lng },
      activeRide.origin
    );
    const distanceToDestMeters = calculateDirectDistanceMeters(
      { lat: geo.lat, lng: geo.lng },
      activeRide.destination
    );

    const networkEffectiveType =
      typeof navigator !== 'undefined'
        ? (navigator as Navigator & { connection?: { effectiveType?: string } }).connection
            ?.effectiveType ?? null
        : null;

    const intervalDecision = selectAdaptiveTrackingIntervalMs({
      status: activeRide.status,
      distanceToTargetMeters,
      rideDistanceKm: activeRide.distanceKm,
      settings: latestSettings,
      isOnline,
      networkEffectiveType,
    });

    if (geo.source !== 'gps' || !isOnline) {
      return;
    }

    const lifecycle = isPickupApproachPhase(activeRide.status)
      ? evaluateAutomatedRideLifecycle({
          ride: activeRide,
          driverLocation: { lat: geo.lat, lng: geo.lng },
          gpsAccuracyMeters: geo.accuracy,
          gpsSource: geo.source,
          previousConsecutiveArrivalReadings: prevState.consecutiveArrivalReadings,
          settings: latestSettings,
        })
      : {
          nextStatus: null,
          nextConsecutiveArrivalReadings: prevState.consecutiveArrivalReadings,
          triggerNearbyPush: false,
          triggerArrivedPush: false,
          distanceToPickupMeters,
        };

    const destAlertEval =
      activeRide.status === 'in_progress'
        ? evaluateDestinationProximityAlert({
            ride: activeRide,
            driverLocation: { lat: geo.lat, lng: geo.lng },
            gpsAccuracyMeters: geo.accuracy,
            gpsSource: geo.source,
            alreadyNotified: prevState.destinationProximitySent,
            settings: latestSettings,
          })
        : { triggerDestinationAlert: false, distanceToDestMeters };

    const nextTransition =
      lifecycle.nextStatus && lifecycle.nextStatus !== prevState.lastStatus
        ? (lifecycle.nextStatus as
            | 'driver_en_route'
            | 'driver_arriving'
            | 'driver_nearby'
            | 'driver_arrived')
        : undefined;
    const triggerProximityPush = lifecycle.triggerNearbyPush && !prevState.proximitySent;
    const triggerArrivalPush = lifecycle.triggerArrivedPush && !prevState.arrivalSent;
    const triggerDestinationProximityPush =
      destAlertEval.triggerDestinationAlert && !prevState.destinationProximitySent;
    const forceMilestoneTransition = Boolean(
      nextTransition ||
        triggerProximityPush ||
        triggerArrivalPush ||
        triggerDestinationProximityPush
    );

    const sampleTimestampMs = geo.timestampMs || Date.now();
    const gate = evaluateLocationSampleGate({
      sample: {
        lat: geo.lat,
        lng: geo.lng,
        accuracyMeters: geo.accuracy,
        speedMps: geo.speed ?? null,
        timestampMs: sampleTimestampMs,
        gpsSource: geo.source,
      },
      lastSentSample: prevState.lastSentSample,
      requiredIntervalMs: intervalDecision.intervalMs,
      forceMilestoneTransition,
      settings: latestSettings,
    });

    if (!gate.acceptForTrackingWrite) {
      if (gate.reason === 'stationary_or_small_move') {
        prevState.skippedStaticCount += 1;
      } else if (gate.reason === 'low_accuracy' || gate.reason === 'implausible_jump') {
        prevState.skippedLowAccuracyCount += 1;
      }
      if (lifecycle.blockedReason === 'low_gps_accuracy') {
        prevState.consecutiveArrivalReadings = 0;
      }
      return;
    }

    prevState.updatesCount += 1;
    if (gate.elapsedMs > 0) {
      prevState.intervalSumMs += gate.elapsedMs;
      prevState.intervalCount += 1;
    }
    prevState.lastSentSample = {
      lat: geo.lat,
      lng: geo.lng,
      timestampMs: sampleTimestampMs,
    };
    prevState.consecutiveArrivalReadings = lifecycle.nextConsecutiveArrivalReadings;
    if (triggerProximityPush) prevState.proximitySent = true;
    if (triggerArrivalPush) prevState.arrivalSent = true;
    if (triggerDestinationProximityPush) prevState.destinationProximitySent = true;
    if (nextTransition) prevState.lastStatus = nextTransition;

    const routeState =
      activeRide.status === 'in_progress'
        ? {
            route: latestInProgressRoute,
            etaAvailable: latestInProgressEtaAvailable,
            fetchedAtMs: latestInProgressEtaFetchedAtMs,
          }
        : {
            route: latestApproachRoute,
            etaAvailable: latestApproachEtaAvailable,
            fetchedAtMs: latestApproachEtaFetchedAtMs,
          };

    const avgIntervalSeconds =
      prevState.intervalCount > 0
        ? Number((prevState.intervalSumMs / prevState.intervalCount / 1000).toFixed(1))
        : 0;
    const notificationsSentCount =
      (latestLiveTracking?.rideId === activeRide.id ? latestLiveTracking.notificationsSentCount : 1) +
      (triggerProximityPush ? 1 : 0) +
      (triggerArrivalPush ? 1 : 0);

    onSyncApproachTrackingRef
      .current({
        ride: activeRide,
        driverLocation: { lat: geo.lat, lng: geo.lng },
        accuracyMeters: geo.accuracy ?? 50,
        speedMps: gate.computedSpeedMps ?? geo.speed ?? null,
        heading: geo.heading ?? null,
        nextStatus: nextTransition,
        triggerProximityPush,
        triggerArrivalPush,
        triggerDestinationProximityPush,
        distanceToPickupMeters,
        distanceToDestMeters,
        etaMinutes: routeState.etaAvailable ? routeState.route?.durationMinutes ?? null : null,
        etaDistanceKm: routeState.etaAvailable ? routeState.route?.distanceKm ?? null : null,
        etaUnavailable: !routeState.etaAvailable,
        etaUpdatedAt: routeState.fetchedAtMs
          ? new Date(routeState.fetchedAtMs).toISOString()
          : undefined,
        updatesCount: prevState.updatesCount,
        skippedStaticCount: prevState.skippedStaticCount,
        skippedLowAccuracyCount: prevState.skippedLowAccuracyCount,
        gpsFailuresCount: geo.failureCount,
        intervalSumMs: prevState.intervalSumMs,
        intervalCount: prevState.intervalCount,
        consecutiveArrivalReadings: prevState.consecutiveArrivalReadings,
        trackingMetrics: {
          updatesCount: prevState.updatesCount,
          skippedCount: prevState.skippedStaticCount + prevState.skippedLowAccuracyCount,
          skippedStaticCount: prevState.skippedStaticCount,
          skippedLowAccuracyCount: prevState.skippedLowAccuracyCount,
          gpsFailuresCount: geo.failureCount,
          notificationsSentCount,
          avgIntervalSeconds,
          estimatedWrites: prevState.updatesCount + notificationsSentCount + 1,
          estimatedReads: prevState.updatesCount + 2,
        },
      })
      .catch(() => {});
  }, [
    activeRide,
    geo.lat,
    geo.lng,
    geo.accuracy,
    geo.speed,
    geo.heading,
    geo.timestampMs,
    geo.failureCount,
    geo.source,
    isOnline,
  ]);

  const eligibleOpenRides = useMemo(
    () =>
      filterDriverOpenRides({
        isDriverOnline: driver.online,
        hasActiveRide: Boolean(activeRide),
        openRides,
        driverUid: user.uid,
        driverVehicleType,
        optimisticDeclinedIds,
        nowMs: expiryCheckNowMs,
      }),
    [
      driver.online,
      activeRide,
      openRides,
      user.uid,
      driverVehicleType,
      optimisticDeclinedIds,
      expiryCheckNowMs,
    ]
  );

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
  const { route: driverRoadRoute, usingOfflineSavedRoute: usingOfflineDisplayRoute } = useRoadRoute(
    displayedRide?.origin || null,
    displayedRide?.destination || null,
    { rideId: displayedRide?.id, stopPhase: 'destination' }
  );

  const completedRides = useMemo(
    () => driverRides.filter((r) => r.status === 'completed'),
    [driverRides]
  );

  const pendingPassengerRatingRide = useMemo(
    () => completedRides.find((r) => !r.driverRated && r.passengerId) || null,
    [completedRides]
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
    () => getUnreadNotificationCount(notifications),
    [notifications]
  );
  const bellBadgeText = formatBellBadgeCount(unreadCount);
  const sortedNotifications = useMemo(
    () => sortNotificationsForDisplay(notifications),
    [notifications]
  );

  const gpsNotice = useMemo(
    () =>
      getMedianBackgroundGpsStatusNotice({
        backgroundTrackingActive: Boolean(driver.online || activeRide),
      }),
    [driver.online, activeRide?.id]
  );

  const navTarget = useMemo(
    () =>
      activeRide
        ? resolveDriverNavigationTarget(activeRide, driverPoint, driverGpsActive)
        : null,
    [activeRide, driverPoint, driverGpsActive]
  );

  const activeRouteResult =
    activeRide?.status === 'in_progress'
      ? driverInProgressRoute || driverRoadRoute
      : isPickupStop
        ? driverApproachRoute || driverRoadRoute
        : driverRoadRoute;
  const isRouteRecalculating = Boolean(
    (isPickupStop && approachRecalculating) ||
      (activeRide?.status === 'in_progress' && inProgressRecalculating)
  );

  const activeMapRouteCoordinates =
    activeRide?.status === 'in_progress'
      ? (driverInProgressRoute?.source === 'road' ? driverInProgressRoute.coordinates : null) ||
        (driverRoadRoute?.source === 'road' ? driverRoadRoute.coordinates : null)
      : driverRoadRoute?.source === 'road'
        ? driverRoadRoute.coordinates
        : null;
  const activeApproachRouteCoordinates =
    driverApproachRoute?.source === 'road' && driverApproachRoute.coordinates.length >= 2
      ? driverApproachRoute.coordinates
      : null;
  const activeMapRouteSource =
    activeRide?.status === 'in_progress'
      ? driverInProgressRoute?.source || driverRoadRoute?.source || 'estimate'
      : isPickupStop && driverApproachRoute?.source === 'road'
        ? 'road'
        : driverRoadRoute?.source || 'estimate';

  const standbyLocationStatus = useMemo(
    () =>
      formatDriverStandbyLocationStatus({
        hasLiveLocation: geo.source === 'gps',
        backgroundHeadline: gpsNotice.headline,
        backgroundMessage: gpsNotice.message,
      }),
    [geo.source, gpsNotice.headline, gpsNotice.message]
  );

  const driverTrackingCopy = useMemo(() => {
    if (!activeRide) return null;
    return formatDriverTrackingStatusMessage({
      status: activeRide.status,
      hasLiveLocation: geo.source === 'gps',
      isOnline,
      startedAtIso: activeRide.startedAt,
      nowMs: boardingClockMs,
    });
  }, [activeRide, geo.source, isOnline, boardingClockMs]);

  const handleModeSwitch = async (targetType: 'car' | 'moto') => {
    setActionMsg(null);
    if (targetType === driverVehicleType && isVehicleComplete(activeVehicle)) {
      return;
    }
    const check = canSwitchVehicleMode({
      targetType,
      carVehicle,
      motoVehicle,
      vanVehicle,
      hasActiveRide: Boolean(activeRide),
    });
    if (!check.allowed) {
      setActionMsg(check.reason || 'Não foi possível alternar modalidade.');
      return;
    }
    setSwitchingVehicle(true);
    try {
      const res = await onSwitchVehicleMode(targetType, Boolean(activeRide));
      if (!res.ok && res.error) {
        setActionMsg(res.error);
      } else {
        setActionMsg(
          `Modalidade ativa alterada para ${VEHICLE_CATEGORY_LABELS[targetType]}.`
        );
      }
    } finally {
      setSwitchingVehicle(false);
    }
  };

  const handleAccept = async (rideId: string) => {
    if (busyRideId || decliningRideId) return;
    setActionMsg(null);
    if (!isVehicleComplete(activeVehicle)) {
      setActionMsg(
        `Cadastre os dados completos do seu veículo (${VEHICLE_CATEGORY_LABELS[driverVehicleType]}) na aba Veículo antes de aceitar corridas.`
      );
      setTab('vehicle');
      return;
    }
    setMutedRideIds((prev) => (prev.includes(rideId) ? prev : [...prev, rideId]));
    setBusyRideId(rideId);
    try {
      const res = await onAcceptRide(
        rideId,
        geo.source === 'gps' ? { lat: geo.lat, lng: geo.lng } : undefined
      );
      if (!res.accepted) {
        setActionMsg(res.reason || 'Não foi possível aceitar esta corrida.');
      }
    } catch (err) {
      setActionMsg(formatRideActionErrorBR(err, 'accept'));
    } finally {
      setBusyRideId(null);
    }
  };

  const handleDecline = async (rideId: string) => {
    if (busyRideId || decliningRideId) return;
    setActionMsg(null);
    setMutedRideIds((prev) => (prev.includes(rideId) ? prev : [...prev, rideId]));
    setOptimisticDeclinedIds((prev) => (prev.includes(rideId) ? prev : [...prev, rideId]));

    if (!isOnline) {
      onDeclineRide(rideId).catch(() => {});
      return;
    }

    setDecliningRideId(rideId);
    try {
      await onDeclineRide(rideId);
    } catch (err) {
      if (isRideUnavailableOrTerminalError(err)) {
        setActionMsg('Esta solicitação já foi aceita por outro motorista ou encerrada.');
      } else {
        setOptimisticDeclinedIds((prev) => prev.filter((id) => id !== rideId));
        setActionMsg(formatRideActionErrorBR(err, 'decline'));
      }
    } finally {
      setDecliningRideId(null);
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

  const handleStartOrFinishRide = async () => {
    if (!activeRide || busyRideId) return;
    const nextStatus: RideStatus | null =
      activeRide.status === 'in_progress'
        ? 'completed'
        : activeRide.status === 'accepted' ||
            activeRide.status === 'driver_en_route' ||
            activeRide.status === 'driver_arriving' ||
            activeRide.status === 'driver_nearby' ||
            activeRide.status === 'driver_arrived'
          ? 'in_progress'
          : null;
    if (!nextStatus) return;

    setActionMsg(null);
    setBusyRideId(activeRide.id);
    try {
      await onAdvanceRideStatus(activeRide, nextStatus, { lat: geo.lat, lng: geo.lng });
      if (nextStatus === 'completed') {
        setFullScreenNavOpen(false);
        if (activeRide.passengerId && !activeRide.driverRated) {
          setRatingError(null);
          setRatingScore(5);
          setRatingComment('');
          setRatingRide({ ...activeRide, status: 'completed' });
        }
      }
    } catch (err) {
      setActionMsg(
        nextStatus === 'completed'
          ? formatRideCompletionErrorBR(err)
          : formatRideActionErrorBR(err, 'accept')
      );
    } finally {
      setBusyRideId(null);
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

  const handleSaveCategoryVehicle = async (
    category: VehicleCategory,
    draft: VehicleDraft,
    setBusy: (v: boolean) => void,
    setFeedback: (v: { ok: boolean; text: string } | null) => void
  ) => {
    setFeedback(null);
    if (!draft.brand.trim() || !draft.model.trim() || !draft.color.trim()) {
      setFeedback({ ok: false, text: 'Preencha marca, modelo e cor do veículo.' });
      return;
    }
    if (!isValidBrazilianPlate(draft.plate)) {
      setFeedback({
        ok: false,
        text: 'Placa inválida. Use o formato Mercosul (ABC1D23) ou antigo (ABC-1234).',
      });
      return;
    }
    const yearNum = Number(draft.year);
    if (!Number.isFinite(yearNum) || yearNum < 1995 || yearNum > 2030) {
      setFeedback({ ok: false, text: 'Informe um ano válido entre 1995 e 2030.' });
      return;
    }

    setBusy(true);
    try {
      await onSaveVehicle({
        vehicleType: category,
        brand: draft.brand.trim(),
        model: draft.model.trim(),
        color: draft.color.trim(),
        plate: normalizePlate(draft.plate),
        year: yearNum,
      });
      setFeedback({
        ok: true,
        text: `Cadastro independente de ${VEHICLE_CATEGORY_LABELS[category]} salvo com sucesso.`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro ao salvar veículo.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSavedMsg(null);
    const cleanedPix = sanitizePixKey(editPixKey);
    if (!isValidPixKey(cleanedPix)) {
      setProfileSavedMsg(
        'Chave Pix inválida. Informe pelo menos 5 caracteres (CPF, telefone, e-mail ou aleatória).'
      );
      return;
    }
    await onUpdateProfile({ name: editName, phone: editPhone });
    if (onUpdatePixKey) {
      await onUpdatePixKey(cleanedPix);
    }
    setEditPixKey(cleanedPix);
    setProfileSavedMsg('Perfil e chave Pix do motorista atualizados.');
  };

  const handleConfirmPassengerRating = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ratingRide || submittingRating || ratingSubmitLockRef.current) return;
    if (ratingRide.status !== 'completed') {
      setRatingError('Somente corridas concluídas podem receber avaliações.');
      return;
    }
    if (ratingRide.driverRated) {
      setRatingError('Você já enviou sua avaliação para este passageiro.');
      return;
    }
    ratingSubmitLockRef.current = true;
    setRatingError(null);
    setSubmittingRating(true);
    try {
      await onSubmitPassengerRating({
        rideId: ratingRide.id,
        passengerId: ratingRide.passengerId,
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

  return (
    <div className="pb-24 lg:pb-10">
      {/* Desktop Sub-Nav Tabs */}
      <div className="hidden lg:flex items-center gap-2 mb-6 border-b pm-divider pb-3">
        {[
          { id: 'operation' as const, label: 'Operação ao Vivo', icon: Navigation },
          { id: 'scheduled' as const, label: 'Agendamentos', icon: CalendarClock },
          {
            id: 'earnings' as const,
            label: `Ganhos e Histórico (${driverRides.length})`,
            icon: DollarSign,
          },
          { id: 'vehicle' as const, label: 'Veículos', icon: Car },
          {
            id: 'notifications' as const,
            label: 'Notificações',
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
              data-testid={`driver-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              className={`min-h-[40px] px-4 rounded-xl text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#2563EB] text-white shadow-xs'
                  : 'pm-text-muted hover:opacity-90 pm-card border border-transparent hover:border-[var(--pm-border)]'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <Icon className="w-4 h-4" />
                {item.id === 'notifications' && bellBadgeText && (
                  <span
                    data-testid="driver-tab-notifications-badge"
                    className="ml-1.5 px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold leading-none tabular-nums"
                  >
                    {bellBadgeText}
                  </span>
                )}
                {item.id === 'scheduled' && scheduledUnreadChatsCount > 0 && (
                  <span
                    data-testid="driver-tab-scheduled-badge"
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
        <DriverScheduledView
          user={user}
          driver={driver}
          activeVehicle={activeVehicle}
          trips={scheduledTrips}
          bookings={scheduledBookings}
          tickets={scheduledTickets}
          chats={scheduledChats}
          messages={scheduledMessages}
          onCreateTrip={
            onCreateScheduledTrip ||
            (async () => {
              throw new Error('Criação de viagens indisponível no momento.');
            })
          }
          onUpdateTrip={
            onUpdateScheduledTrip ||
            (async () => {
              throw new Error('Edição de viagens indisponível no momento.');
            })
          }
          onStartTrip={
            onStartScheduledTrip ||
            (async () => {
              throw new Error('Atualização de viagem indisponível no momento.');
            })
          }
          onCompleteTrip={
            onCompleteScheduledTrip ||
            (async () => {
              throw new Error('Encerramento de viagem indisponível no momento.');
            })
          }
          onCancelTrip={
            onCancelScheduledTrip ||
            (async () => {
              throw new Error('Cancelamento de viagem indisponível no momento.');
            })
          }
          onValidateTicket={
            onValidateScheduledTicket ||
            (async () => {
              throw new Error('Validação de passagem indisponível no momento.');
            })
          }
          onToggleSeatBlock={
            onToggleScheduledSeatBlock ||
            (async () => {
              throw new Error('Gerenciamento de assentos indisponível no momento.');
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
                <p
                  data-testid="driver-live-rating-value"
                  className="font-mono text-base font-bold tabular-nums mt-1 flex items-center gap-1"
                >
                  <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                  <span>{driverRatingStats.average.toFixed(1)}</span>
                  {driverRatingStats.count > 0 && (
                    <span className="text-[11px] font-normal pm-text-muted">
                      ({driverRatingStats.count})
                    </span>
                  )}
                </p>
              </div>
            </div>

            <OpenStreetMapView
              center={driverPoint}
              origin={displayedRide?.origin || null}
              destination={displayedRide?.destination || null}
              driverLocation={
                driverGpsActive && (driver.online || Boolean(activeRide))
                  ? driverPoint
                  : activeRide?.driverLocation || null
              }
              assignedDriverId={user.uid}
              assignedVehicleType={driverVehicleType}
              onlineDrivers={onlineDrivers}
              rideStatus={activeRide?.status || null}
              routeGeometry={activeMapRouteCoordinates}
              approachRouteGeometry={activeApproachRouteCoordinates}
              routeSource={activeMapRouteSource}
              prioritizePickupStop={isPickupStop}
              followDriverCenter
              onRequestGps={geo.requestLocation}
              onToggleFullScreen={() => setFullScreenNavOpen(true)}
              gpsSource={geo.source}
            />

            {(driver.online || activeRide) && (
              <div className="p-3.5 rounded-2xl pm-card border text-xs pm-text-muted flex items-start gap-2.5">
                <Radar className="w-4 h-4 text-[#2563EB] dark:text-blue-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold text-[var(--pm-text)]">
                    {standbyLocationStatus.headline}
                  </p>
                  <p>{standbyLocationStatus.detail}</p>
                  {isRouteRecalculating && (
                    <p
                      data-testid="driver-route-recalculating-notice"
                      className="font-semibold text-[#2563EB] dark:text-blue-400"
                    >
                      Recalculando rota automaticamente...
                    </p>
                  )}
                  {!isRouteRecalculating && activeRouteResult?.startedOnUnpaved && (
                    <p className="font-semibold text-amber-600 dark:text-amber-300">
                      Trecho inicial em estrada de terra · seguindo até via asfaltada
                    </p>
                  )}
                  {!isRouteRecalculating &&
                    activeRouteResult &&
                    !activeRouteResult.startedOnUnpaved &&
                    !activeRouteResult.includesUnpavedSegment &&
                    activeRouteResult.source === 'road' && (
                      <p className="font-medium text-emerald-600 dark:text-emerald-400">
                        Rota priorizando vias pavimentadas
                      </p>
                    )}
                </div>
              </div>
            )}
          </div>

          {/* Right Operation Column */}
          <div className="lg:col-span-5 space-y-5">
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

            {/* Pending Passenger Rating Callout */}
            {!activeRide && pendingPassengerRatingRide && (
              <section
                data-testid="driver-pending-passenger-rating"
                className="pm-card border border-[#2563EB]/35 bg-[#2563EB]/5 rounded-2xl p-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#2563EB] dark:text-blue-400">
                    Corrida finalizada · Avalie o passageiro
                  </p>
                  <p className="text-sm font-semibold truncate">
                    {pendingPassengerRatingRide.passengerName}
                  </p>
                  <p className="text-xs pm-text-muted truncate">
                    {pendingPassengerRatingRide.destination.address}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="driver-open-rate-passenger-btn"
                  onClick={() => {
                    setRatingError(null);
                    setRatingScore(5);
                    setRatingComment('');
                    setRatingRide(pendingPassengerRatingRide);
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-[#2563EB] text-white text-xs font-bold hover:bg-[#1D4ED8] whitespace-nowrap"
                >
                  Avaliar passageiro
                </button>
              </section>
            )}

            {/* Online/Offline & Mode Switcher Control */}
            <section className="pm-card border rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold">
                    {driver.online ? 'Você está online' : 'Você está offline'}
                  </h2>
                  <p className="text-xs pm-text-muted mt-0.5">
                    {VEHICLE_CATEGORY_LABELS[driverVehicleType]} ·{' '}
                    {activeVehicle
                      ? `${activeVehicle.brand} ${activeVehicle.model} · ${activeVehicle.plate}`
                      : 'Nenhum veículo cadastrado nesta modalidade'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(activeRide)}
                  onClick={async () => {
                    setActionMsg(null);
                    unlockRideAlertAudio();
                    try {
                      await onToggleOnline(
                        !driver.online,
                        geo.source === 'gps' ? { lat: geo.lat, lng: geo.lng } : undefined,
                        geo.source === 'gps'
                      );
                    } catch (err) {
                      setActionMsg(formatRideActionErrorBR(err, 'online'));
                    }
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

              {/* Switch Active Work Category (Car vs Moto) */}
              <div className="pt-3 border-t pm-divider space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold pm-text-muted">Modalidade de atendimento</p>
                  {activeRide && (
                    <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                      Bloqueado durante corrida
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="switch-work-car"
                    disabled={switchingVehicle || Boolean(activeRide)}
                    onClick={() => handleModeSwitch('car')}
                    className={`min-h-[42px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-55 ${
                      driverVehicleType === 'car'
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'pm-subcard pm-text-muted hover:opacity-90'
                    }`}
                  >
                    <Car className="w-4 h-4" />
                    Trabalhar com carro
                  </button>
                  <button
                    type="button"
                    data-testid="switch-work-moto"
                    disabled={switchingVehicle || Boolean(activeRide)}
                    onClick={() => handleModeSwitch('moto')}
                    className={`min-h-[42px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-55 ${
                      driverVehicleType === 'moto'
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'pm-subcard pm-text-muted hover:opacity-90'
                    }`}
                  >
                    <Bike className="w-4 h-4" />
                    Trabalhar com moto
                  </button>
                </div>
              </div>

              {actionMsg && activeRide && (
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
                  </div>
                  <span className="font-mono text-lg font-bold tabular-nums">
                    {formatBRL(activeRide.estimatedPrice)}
                  </span>
                </div>

                {/* Clean Active Ride Guidance Banner */}
                {(isPickupApproachPhase(activeRide.status) ||
                  activeRide.status === 'in_progress') &&
                  driverTrackingCopy && (
                    <div
                      data-testid="driver-auto-approach-info"
                      className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                        !isOnline || driverTrackingCopy.isWaitingLocation
                          ? 'bg-amber-500/12 border-amber-500/35'
                          : 'bg-[#2563EB]/10 border-[#2563EB]/30'
                      }`}
                    >
                      <p
                        className={`font-bold flex items-center gap-1.5 ${
                          !isOnline || driverTrackingCopy.isWaitingLocation
                            ? 'text-amber-600 dark:text-amber-300'
                            : 'text-[#2563EB] dark:text-blue-300'
                        }`}
                      >
                        {!isOnline ? (
                          <WifiOff className="w-4 h-4 shrink-0" />
                        ) : (
                          <Radar className="w-4 h-4 shrink-0" />
                        )}
                        <span>{driverTrackingCopy.headline}</span>
                      </p>
                      <p className="pm-text-muted">{driverTrackingCopy.detail}</p>
                    </div>
                  )}

                <div className="p-4 rounded-xl pm-subcard border space-y-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold pm-text-muted">
                      Passageiro:{' '}
                      <span className="text-[var(--pm-text)]">{activeRide.passengerName}</span> ·{' '}
                      {(activeRide.passengerCount ?? 1) === 1
                        ? '1 pessoa'
                        : `${activeRide.passengerCount} pessoas`}{' '}
                      · {activeRide.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'}
                    </p>
                    {typeof activeRide.passengerRatingAverage === 'number' &&
                      (activeRide.passengerRatingCount ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-1 text-xs font-mono font-bold px-2 py-0.5 rounded-lg pm-card border">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                          {activeRide.passengerRatingAverage.toFixed(1)} (
                          {activeRide.passengerRatingCount})
                        </span>
                      )}
                  </div>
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
                    openSignal={rideChatFocusSignal}
                    onConsumeOpenSignal={onConsumeRideChatFocus}
                  />
                )}

                {/* 3 Navigation Choices: In-App Full-Screen Map, Google Maps, Waze */}
                {navTarget && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span
                        data-testid="driver-nav-phase-label"
                        className="font-bold text-emerald-600 dark:text-emerald-400"
                      >
                        {navTarget.phaseLabel}
                      </span>
                      <span className="pm-text-muted truncate max-w-[260px]">
                        {navTarget.stopAddress}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <button
                        type="button"
                        data-testid="driver-nav-in-app-btn"
                        onClick={() => setFullScreenNavOpen(true)}
                        className="min-h-[44px] px-3 rounded-xl border border-[#2563EB]/45 bg-[#2563EB]/12 text-[#2563EB] dark:text-blue-300 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-[#2563EB]/18 transition-colors whitespace-nowrap"
                      >
                        <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Mapa do app</span>
                      </button>

                      <a
                        href={navTarget.googleMapsUrl}
                        data-testid="driver-nav-gmaps-link"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[44px] px-3 rounded-xl border pm-subcard text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400 shrink-0" />
                        <span>Google Maps</span>
                      </a>

                      <a
                        href={navTarget.wazeUrl}
                        data-testid="driver-nav-waze-link"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[44px] px-3 rounded-xl border pm-subcard text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400 shrink-0" />
                        <span>Waze</span>
                      </a>
                    </div>

                    <p className="text-[11px] pm-text-muted">
                      Use o mapa do aplicativo em tela cheia ou navegue pelo Google Maps ou Waze.
                    </p>
                  </div>
                )}

                {/* Primary Start / Complete Trip Button */}
                <button
                  type="button"
                  data-testid="driver-primary-ride-action"
                  disabled={busyRideId === activeRide.id}
                  onClick={handleStartOrFinishRide}
                  className="w-full min-h-[52px] rounded-xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
                >
                  {busyRideId === activeRide.id
                    ? 'Atualizando...'
                    : activeRide.status === 'in_progress'
                      ? 'Finalizar corrida'
                      : activeRide.status === 'driver_arrived'
                        ? 'Iniciar corrida'
                        : 'Confirmar embarque e iniciar corrida'}
                </button>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    data-testid="driver-cancel-ride-btn"
                    onClick={() => {
                      setCancelError(null);
                      setCancelModalOpen(true);
                    }}
                    className="min-h-[44px] rounded-xl border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-300 text-xs font-semibold hover:bg-red-500/15 transition-colors flex items-center justify-center gap-1.5"
                  >
                    <XCircle className="w-4 h-4" />
                    Cancelar
                  </button>
                  <button
                    type="button"
                    data-testid="driver-report-passenger-btn"
                    onClick={() => setReportRide(activeRide)}
                    className="min-h-[44px] rounded-xl border pm-subcard text-xs font-semibold hover:opacity-90 transition-colors flex items-center justify-center gap-1.5"
                  >
                    <AlertTriangle className="w-4 h-4 text-amber-500" />
                    Denunciar passageiro
                  </button>
                </div>
              </section>
            ) : (
              /* Incoming Ride Requests List */
              <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-bold">Solicitações disponíveis</h3>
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

                {actionMsg && (
                  <div
                    role="alert"
                    data-testid="driver-ride-action-feedback"
                    className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300"
                  >
                    {actionMsg}
                  </div>
                )}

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
                    {eligibleOpenRides.map((ride) => (
                      <div key={ride.id} className="p-4 rounded-xl border pm-subcard space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-bold">
                                {formatDisplayFirstNameInitial(ride.passengerName)}
                              </p>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-300">
                                {ride.vehicleType === 'moto' ? 'Mototáxi' : 'Carro'}
                              </span>
                              {typeof ride.passengerRatingAverage === 'number' &&
                                (ride.passengerRatingCount ?? 0) > 0 && (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold px-1.5 py-0.5 rounded-md pm-card border">
                                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                                    {ride.passengerRatingAverage.toFixed(1)} (
                                    {ride.passengerRatingCount})
                                  </span>
                                )}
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
                            {typeof ride.expiresAt === 'number' && (
                              <DriverOpenRideCountdownBadge expiresAt={ride.expiresAt} />
                            )}
                          </div>
                        </div>

                          <div className="space-y-1.5 text-xs pm-text-muted">
                            <p>
                              <strong className="text-[var(--pm-text)]">Origem:</strong>{' '}
                              {ride.origin.address}
                            </p>
                            <p>
                              <strong className="text-[var(--pm-text)]">Destino:</strong>{' '}
                              {ride.destination.address}
                            </p>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5 pt-1">
                            <button
                              type="button"
                              disabled={busyRideId === ride.id || decliningRideId === ride.id}
                              onClick={() => handleDecline(ride.id)}
                              className="min-h-[44px] rounded-xl border pm-card text-xs font-semibold hover:opacity-90 disabled:opacity-60"
                            >
                              {decliningRideId === ride.id ? 'Recusando...' : 'Recusar'}
                            </button>
                            <button
                              type="button"
                              disabled={busyRideId === ride.id || decliningRideId === ride.id}
                              onClick={() => handleAccept(ride.id)}
                              className="min-h-[44px] rounded-xl bg-[#2563EB] text-white text-xs font-bold hover:bg-[#1D4ED8] disabled:opacity-60"
                            >
                              {busyRideId === ride.id ? 'Aceitando...' : 'Aceitar corrida'}
                            </button>
                          </div>
                        </div>
                    ))}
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
          <DriverFinancePanel
            commissions={commissions}
            monthlyStatements={monthlyStatements}
            settings={settings}
            onReportCommissionPayment={async (params) => {
              if (onReportCommissionPayment) {
                await onReportCommissionPayment(params);
                setActionMsg(
                  'Aviso de pagamento Pix enviado! Suas comissões estão com status "Aguardando confirmação".'
                );
              }
            }}
            onCopySuccess={(msg) => setActionMsg(msg)}
          />

          <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold">Corridas recentes (janela 24h)</h2>
                <p className="text-xs pm-text-muted mt-0.5">
                  Acompanhamento de avaliações e denúncias · Os lançamentos financeiros acima permanecem salvos mesmo após a expiração de 24h das corridas.
                </p>
              </div>
              <span className="text-xs font-mono pm-text-muted">
                Nota média:{' '}
                <strong className="text-[var(--pm-text)]">
                  {driverRatingStats.average.toFixed(1)} / 5.0
                </strong>
                {driverRatingStats.count > 0
                  ? ` (${driverRatingStats.count} ${
                      driverRatingStats.count === 1 ? 'avaliação' : 'avaliações'
                    })`
                  : ''}
              </span>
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
                      className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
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
                        <p className="text-xs pm-text-muted">
                          Passageiro: {ride.passengerName}
                          {ride.vehicleInfo
                            ? ` · ${ride.vehicleInfo.brand} ${ride.vehicleInfo.model} (${ride.vehicleInfo.plate})`
                            : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className="font-mono text-base font-bold tabular-nums mr-2">
                          {formatBRL(ride.finalPrice ?? ride.estimatedPrice)}
                        </span>
                        {ride.status === 'completed' && !ride.driverRated && ride.passengerId && (
                          <button
                            type="button"
                            onClick={() => {
                              setRatingError(null);
                              setRatingScore(5);
                              setRatingComment('');
                              setRatingRide(ride);
                            }}
                            className="min-h-[38px] px-3 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8]"
                          >
                            Avaliar passageiro
                          </button>
                        )}
                        {ride.driverRated && (
                          <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Passageiro avaliado
                          </span>
                        )}
                        {ride.passengerId && (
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
        </div>
      )}

      {/* TAB: INDEPENDENT VEHICLES (CAR, VAN & MOTO) */}
      {tab === 'vehicle' && (
        <div className="space-y-6">
          <section className="pm-card border rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-bold">
                Veículos cadastrados de forma independente
              </h2>
              <p className="text-xs pm-text-muted mt-0.5">
                Cadastre Carro e Moto para corridas comuns e Van (exclusiva para Viagens Agendadas de até 15 passageiros) separadamente.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="vehicle-tab-switch-car"
                disabled={switchingVehicle || Boolean(activeRide)}
                onClick={() => handleModeSwitch('car')}
                className={`min-h-[42px] px-4 rounded-xl border text-xs font-bold flex items-center gap-2 disabled:opacity-55 ${
                  driverVehicleType === 'car'
                    ? 'bg-[#2563EB] text-white border-[#2563EB]'
                    : 'pm-subcard pm-text-muted'
                }`}
              >
                <Car className="w-4 h-4" />
                Trabalhar com carro
              </button>
              <button
                type="button"
                data-testid="vehicle-tab-switch-moto"
                disabled={switchingVehicle || Boolean(activeRide)}
                onClick={() => handleModeSwitch('moto')}
                className={`min-h-[42px] px-4 rounded-xl border text-xs font-bold flex items-center gap-2 disabled:opacity-55 ${
                  driverVehicleType === 'moto'
                    ? 'bg-[#2563EB] text-white border-[#2563EB]'
                    : 'pm-subcard pm-text-muted'
                }`}
              >
                <Bike className="w-4 h-4" />
                Trabalhar com moto
              </button>
            </div>
          </section>

          {actionMsg && (
            <div
              role="alert"
              className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300"
            >
              {actionMsg}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Independent Car Card */}
            <form
              data-testid="driver-car-vehicle-form"
              onSubmit={(e) => {
                e.preventDefault();
                handleSaveCategoryVehicle('car', carDraft, setSavingCar, setCarFeedback);
              }}
              className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-400 flex items-center justify-center">
                    <Car className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-base font-bold">Cadastro de Carro</h3>
                    <p className="text-xs pm-text-muted">Corridas locais e intermunicipais até 4 pessoas</p>
                  </div>
                </div>
                {driverVehicleType === 'car' && (
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
                    Modalidade ativa
                  </span>
                )}
              </div>

              {carFeedback && (
                <p
                  className={`text-xs rounded-xl p-3 border flex items-center gap-2 ${
                    carFeedback.ok
                      ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
                      : 'text-red-600 dark:text-red-300 bg-red-500/10 border-red-500/30'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {carFeedback.text}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="car-brand" className="block text-xs font-semibold pm-text-muted mb-1">
                    Marca do carro
                  </label>
                  <input
                    id="car-brand"
                    type="text"
                    required
                    value={carDraft.brand}
                    onChange={(e) => setCarDraft((p) => ({ ...p, brand: e.target.value }))}
                    placeholder="Ex: Chevrolet"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="car-model" className="block text-xs font-semibold pm-text-muted mb-1">
                    Modelo do carro
                  </label>
                  <input
                    id="car-model"
                    type="text"
                    required
                    value={carDraft.model}
                    onChange={(e) => setCarDraft((p) => ({ ...p, model: e.target.value }))}
                    placeholder="Ex: Onix Plus"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="car-color" className="block text-xs font-semibold pm-text-muted mb-1">
                    Cor
                  </label>
                  <input
                    id="car-color"
                    type="text"
                    required
                    value={carDraft.color}
                    onChange={(e) => setCarDraft((p) => ({ ...p, color: e.target.value }))}
                    placeholder="Ex: Preto"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="car-plate" className="block text-xs font-semibold pm-text-muted mb-1">
                    Placa
                  </label>
                  <input
                    id="car-plate"
                    type="text"
                    required
                    value={carDraft.plate}
                    onChange={(e) =>
                      setCarDraft((p) => ({ ...p, plate: normalizePlate(e.target.value) }))
                    }
                    placeholder="PIR2B45"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label htmlFor="car-year" className="block text-xs font-semibold pm-text-muted mb-1">
                    Ano
                  </label>
                  <input
                    id="car-year"
                    type="number"
                    required
                    min={1995}
                    max={2030}
                    value={carDraft.year}
                    onChange={(e) => setCarDraft((p) => ({ ...p, year: e.target.value }))}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingCar}
                className="w-full min-h-[46px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
              >
                {savingCar ? 'Salvando carro...' : 'Salvar cadastro do carro'}
              </button>
            </form>

            {/* Independent Moto Card */}
            <form
              data-testid="driver-moto-vehicle-form"
              onSubmit={(e) => {
                e.preventDefault();
                handleSaveCategoryVehicle('moto', motoDraft, setSavingMoto, setMotoFeedback);
              }}
              className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center">
                    <Bike className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-base font-bold">Cadastro de Moto (Mototáxi)</h3>
                    <p className="text-xs pm-text-muted">Corridas rápidas locais (1 passageiro)</p>
                  </div>
                </div>
                {driverVehicleType === 'moto' && (
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
                    Modalidade ativa
                  </span>
                )}
              </div>

              {motoFeedback && (
                <p
                  className={`text-xs rounded-xl p-3 border flex items-center gap-2 ${
                    motoFeedback.ok
                      ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
                      : 'text-red-600 dark:text-red-300 bg-red-500/10 border-red-500/30'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {motoFeedback.text}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="moto-brand" className="block text-xs font-semibold pm-text-muted mb-1">
                    Marca da moto
                  </label>
                  <input
                    id="moto-brand"
                    type="text"
                    required
                    value={motoDraft.brand}
                    onChange={(e) => setMotoDraft((p) => ({ ...p, brand: e.target.value }))}
                    placeholder="Ex: Honda"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="moto-model" className="block text-xs font-semibold pm-text-muted mb-1">
                    Modelo da moto
                  </label>
                  <input
                    id="moto-model"
                    type="text"
                    required
                    value={motoDraft.model}
                    onChange={(e) => setMotoDraft((p) => ({ ...p, model: e.target.value }))}
                    placeholder="Ex: Biz 125 / CG 160"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="moto-color" className="block text-xs font-semibold pm-text-muted mb-1">
                    Cor
                  </label>
                  <input
                    id="moto-color"
                    type="text"
                    required
                    value={motoDraft.color}
                    onChange={(e) => setMotoDraft((p) => ({ ...p, color: e.target.value }))}
                    placeholder="Ex: Branca"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="moto-plate" className="block text-xs font-semibold pm-text-muted mb-1">
                    Placa
                  </label>
                  <input
                    id="moto-plate"
                    type="text"
                    required
                    value={motoDraft.plate}
                    onChange={(e) =>
                      setMotoDraft((p) => ({ ...p, plate: normalizePlate(e.target.value) }))
                    }
                    placeholder="PIM7D21"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label htmlFor="moto-year" className="block text-xs font-semibold pm-text-muted mb-1">
                    Ano
                  </label>
                  <input
                    id="moto-year"
                    type="number"
                    required
                    min={1995}
                    max={2030}
                    value={motoDraft.year}
                    onChange={(e) => setMotoDraft((p) => ({ ...p, year: e.target.value }))}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingMoto}
                className="w-full min-h-[46px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
              >
                {savingMoto ? 'Salvando moto...' : 'Salvar cadastro da moto'}
              </button>
            </form>

            {/* Independent Van Card */}
            <form
              data-testid="driver-van-vehicle-form"
              onSubmit={(e) => {
                e.preventDefault();
                handleSaveCategoryVehicle('van', vanDraft, setSavingVan, setVanFeedback);
              }}
              className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
                    <Bus className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-base font-bold">Cadastro de Van</h3>
                    <p className="text-xs pm-text-muted">Exclusiva para Viagens Agendadas (até 15 passageiros)</p>
                  </div>
                </div>
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-[#2563EB]/12 text-[#2563EB] dark:text-blue-300">
                  Exclusiva p/ Agendadas
                </span>
              </div>

              {vanFeedback && (
                <p
                  data-testid="driver-van-feedback"
                  className={`text-xs rounded-xl p-3 border flex items-center gap-2 ${
                    vanFeedback.ok
                      ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
                      : 'text-red-600 dark:text-red-300 bg-red-500/10 border-red-500/30'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {vanFeedback.text}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="van-brand" className="block text-xs font-semibold pm-text-muted mb-1">
                    Marca da van
                  </label>
                  <input
                    id="van-brand"
                    data-testid="van-brand-input"
                    type="text"
                    required
                    value={vanDraft.brand}
                    onChange={(e) => setVanDraft((p) => ({ ...p, brand: e.target.value }))}
                    placeholder="Ex: Renault"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="van-model" className="block text-xs font-semibold pm-text-muted mb-1">
                    Modelo da van
                  </label>
                  <input
                    id="van-model"
                    data-testid="van-model-input"
                    type="text"
                    required
                    value={vanDraft.model}
                    onChange={(e) => setVanDraft((p) => ({ ...p, model: e.target.value }))}
                    placeholder="Ex: Master Executiva"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="van-color" className="block text-xs font-semibold pm-text-muted mb-1">
                    Cor
                  </label>
                  <input
                    id="van-color"
                    data-testid="van-color-input"
                    type="text"
                    required
                    value={vanDraft.color}
                    onChange={(e) => setVanDraft((p) => ({ ...p, color: e.target.value }))}
                    placeholder="Ex: Prata"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="van-plate" className="block text-xs font-semibold pm-text-muted mb-1">
                    Placa
                  </label>
                  <input
                    id="van-plate"
                    data-testid="van-plate-input"
                    type="text"
                    required
                    value={vanDraft.plate}
                    onChange={(e) =>
                      setVanDraft((p) => ({ ...p, plate: normalizePlate(e.target.value) }))
                    }
                    placeholder="PVN4E15"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label htmlFor="van-year" className="block text-xs font-semibold pm-text-muted mb-1">
                    Ano
                  </label>
                  <input
                    id="van-year"
                    data-testid="van-year-input"
                    type="number"
                    required
                    min={1995}
                    max={2030}
                    value={vanDraft.year}
                    onChange={(e) => setVanDraft((p) => ({ ...p, year: e.target.value }))}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingVan}
                data-testid="save-van-btn"
                className="w-full min-h-[46px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
              >
                {savingVan ? 'Salvando van...' : 'Salvar cadastro da van'}
              </button>
            </form>
          </div>

          <p className="text-xs pm-text-muted pm-subcard border rounded-2xl p-4 leading-relaxed">
            {BETA_COMPLIANCE_NOTICE}
          </p>
        </div>
      )}

      {/* TAB: NOTIFICATIONS */}
      {tab === 'notifications' && (
        <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold">Notificações do motorista</h2>
              <p className="text-xs pm-text-muted mt-0.5">
                Novas solicitações, aprovação, repasses e avisos importantes. Notificações são apagadas automaticamente após 24 horas para economizar dados.
              </p>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                data-testid="driver-mark-all-notifs-btn"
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
            <p className="text-sm pm-text-muted py-8 text-center">Sem notificações no momento.</p>
          ) : (
            <div className="divide-y divide-[var(--pm-border)]">
              {sortedNotifications.map((n) => {
                const ttlLabel = formatRemainingNotificationTtlBR(n);
                const important = isImportantNotification(n);
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      if (!n.read) onMarkNotificationRead(n.id);
                      if (
                        n.scheduledTripId ||
                        n.scheduledBookingId ||
                        n.scheduledChatId
                      ) {
                        onOpenScheduledNotification?.(n);
                        setTab('scheduled');
                      } else {
                        setTab('operation');
                      }
                    }}
                    className={`w-full text-left py-4 px-3 rounded-xl flex items-start justify-between gap-4 ${
                      n.read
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
                        <p className="text-sm font-semibold">{n.title}</p>
                      </div>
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

          <div className="space-y-6 self-start">
            <section className="pm-card border rounded-2xl p-5 flex items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-sm font-bold flex items-center gap-2">
                  <Car className="w-4 h-4 text-[#2563EB] dark:text-blue-400" />
                  <span>Veículos cadastrados (Carro, Van e Moto)</span>
                </h2>
                <p className="text-xs pm-text-muted mt-0.5">
                  {activeVehicle
                    ? `${VEHICLE_CATEGORY_LABELS[activeVehicle.vehicleType || 'car']} ativo: ${activeVehicle.brand} ${activeVehicle.model} · ${activeVehicle.plate}`
                    : 'Cadastre ou atualize os dados do seu carro, van ou moto.'}
                </p>
              </div>
              <button
                type="button"
                data-testid="driver-profile-manage-vehicles-btn"
                onClick={() => setTab('vehicle')}
                className="min-h-[40px] px-4 rounded-xl bg-[#2563EB] text-white text-xs font-bold hover:bg-[#1D4ED8] active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
              >
                Gerenciar Veículos
              </button>
            </section>

            {theme && onToggleTheme && (
              <section className="pm-card border rounded-2xl p-5 flex items-center justify-between gap-4">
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
                  data-testid="driver-logout-btn"
                  onClick={onLogout}
                  className="min-h-[40px] px-4 rounded-xl border border-red-500/35 bg-red-500/10 text-red-600 dark:text-red-300 text-xs font-bold hover:bg-red-500/15 active:scale-[0.98] transition-all inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sair da conta</span>
                </button>
              </section>
            )}
          </div>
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
            <h3 className="font-display text-lg font-bold">Justificativa de cancelamento</h3>
            {cancelError && (
              <div
                role="alert"
                data-testid="driver-cancel-error"
                className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300"
              >
                {cancelError}
              </div>
            )}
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
                data-testid="driver-confirm-cancel-btn"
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

      {/* Rate Passenger Modal */}
      {ratingRide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Avaliar passageiro"
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
        >
          <form
            onSubmit={handleConfirmPassengerRating}
            className="pm-card border rounded-2xl max-w-md w-full p-6 space-y-4"
          >
            <div>
              <h3 className="font-display text-lg font-bold">Avaliar passageiro</h3>
              <p className="text-xs pm-text-muted mt-0.5">
                Como foi a corrida com {ratingRide.passengerName}?
              </p>
            </div>

            {ratingError && (
              <div
                role="alert"
                data-testid="driver-rating-error"
                className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300"
              >
                {ratingError}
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
              <label
                htmlFor="driver-passenger-rating-comment"
                className="block text-xs font-semibold pm-text-muted mb-1"
              >
                Comentário (opcional)
              </label>
              <textarea
                id="driver-passenger-rating-comment"
                rows={3}
                maxLength={400}
                disabled={submittingRating}
                value={ratingComment}
                onChange={(e) => setRatingComment(e.target.value)}
                placeholder="Ex: passageiro pontual e educado no embarque..."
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
                data-testid="driver-submit-passenger-rating-btn"
                disabled={submittingRating}
                className="min-h-[44px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] disabled:opacity-60"
              >
                {submittingRating ? 'Enviando...' : 'Enviar avaliação'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Report Passenger Modal */}
      {reportRide && (
        <ReportModal
          ride={reportRide}
          reporterId={user.uid}
          reporterName={user.name}
          reporterRole="driver"
          reportedUserId={reportRide.passengerId}
          reportedUserName={reportRide.passengerName}
          reportedUserRole="passenger"
          onSubmit={async (payload) => {
            await onSubmitReport(payload);
            setReportFeedback(
              'Denúncia registrada com sucesso e enviada para análise da administração.'
            );
          }}
          onClose={() => setReportRide(null)}
        />
      )}

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        aria-label="Navegação do motorista"
        data-testid="driver-mobile-bottom-nav"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0F172A]/95 dark:bg-[#0B111C]/95 backdrop-blur-md border-t border-slate-800 grid grid-cols-4 min-h-16 pt-1 safe-pb"
      >
        {[
          { id: 'operation' as const, label: 'Início', icon: Navigation },
          { id: 'scheduled' as const, label: 'Agendamentos', icon: CalendarClock },
          { id: 'earnings' as const, label: 'Corridas', icon: History },
          { id: 'profile' as const, label: 'Perfil', icon: User },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`driver-mobile-tab-${item.id}`}
              aria-label={
                item.id === 'scheduled' && scheduledUnreadChatsCount > 0
                  ? `Agendamentos (${scheduledUnreadChatsCount} mensagens não lidas)`
                  : item.label
              }
              onClick={() => setTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold active:scale-95 transition-transform ${
                active ? 'text-blue-400' : 'text-slate-400'
              }`}
            >
              <span className="relative inline-flex">
                <Icon className="w-5 h-5" />
                {item.id === 'scheduled' && scheduledUnreadChatsCount > 0 && (
                  <span
                    data-testid="driver-mobile-scheduled-badge"
                    className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-emerald-500 text-white text-[9px] font-bold flex items-center justify-center leading-none ring-2 ring-[#0F172A] tabular-nums"
                  >
                    {scheduledUnreadChatsCount > 99 ? '99+' : scheduledUnreadChatsCount}
                  </span>
                )}
              </span>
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

      {fullScreenNavOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mapa do app em tela cheia"
          data-testid="driver-fullscreen-nav"
          className="fixed inset-0 z-50 bg-[var(--pm-bg)] flex flex-col"
        >
          {/* Compact Top Navigation Header */}
          <div className="flex-none px-3 sm:px-5 py-2.5 border-b pm-divider pm-card flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                <Navigation className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {navTarget
                    ? navTarget.phaseLabel
                    : driver.online
                      ? 'Online · Aguardando corrida'
                      : 'Mapa de navegação'}
                </span>
              </p>
              <p className="text-xs sm:text-sm font-semibold text-[var(--pm-text)] truncate mt-0.5">
                {navTarget
                  ? navTarget.stopAddress
                  : geo.source === 'gps'
                    ? 'Pirapemas - MA · Acompanhamento em tempo real'
                    : 'Aguardando atualização da localização.'}
              </p>
              {navTarget?.secondaryStop && (
                <p className="text-[11px] pm-text-muted truncate">
                  2ª parada: {navTarget.secondaryStop.address}
                </p>
              )}
              {isRouteRecalculating && (
                <p
                  data-testid="driver-fullscreen-recalculating-badge"
                  className="text-[11px] font-semibold text-[#2563EB] dark:text-blue-400 mt-0.5"
                >
                  Recalculando rota automaticamente...
                </p>
              )}
              {!isRouteRecalculating && activeRouteResult?.startedOnUnpaved && (
                <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-300 mt-0.5">
                  Trecho inicial em estrada de terra · seguindo até via asfaltada
                </p>
              )}
              {(!isOnline ||
                usingOfflineApproachRoute ||
                usingOfflineInProgressRoute ||
                usingOfflineDisplayRoute) && (
                <p
                  data-testid="driver-fullscreen-offline-badge"
                  className="text-[11px] font-semibold text-amber-600 dark:text-amber-300 flex items-center gap-1 mt-0.5"
                >
                  <WifiOff className="w-3 h-3 shrink-0" />
                  <span>Modo offline · rota salva disponível na tela</span>
                </p>
              )}
            </div>

            <button
              type="button"
              data-testid="driver-exit-fullscreen-btn"
              onClick={() => setFullScreenNavOpen(false)}
              className="min-h-[44px] px-3.5 rounded-xl border pm-subcard text-xs font-bold flex items-center gap-1.5 hover:opacity-90 whitespace-nowrap shrink-0"
            >
              <Minimize2 className="w-4 h-4 text-[#2563EB] dark:text-blue-400" />
              <span>Fechar</span>
            </button>
          </div>

          {/* Full-Screen Vector Map Canvas */}
          <div className="flex-1 min-h-0 relative">
            <OpenStreetMapView
              center={driverPoint}
              origin={displayedRide?.origin || null}
              destination={displayedRide?.destination || null}
              driverLocation={
                driverGpsActive && (driver.online || Boolean(activeRide))
                  ? driverPoint
                  : activeRide?.driverLocation || null
              }
              assignedDriverId={user.uid}
              assignedVehicleType={driverVehicleType}
              onlineDrivers={onlineDrivers}
              rideStatus={activeRide?.status || null}
              routeGeometry={activeMapRouteCoordinates}
              approachRouteGeometry={activeApproachRouteCoordinates}
              routeSource={activeMapRouteSource}
              prioritizePickupStop={isPickupStop}
              followDriverCenter
              isFullScreen
              heightClass="h-full"
              onRequestGps={geo.requestLocation}
              gpsSource={geo.source}
            />
          </div>

          {/* Thumb-Zone Bottom Control Bar (Active Ride) */}
          {activeRide && navTarget && (
            <div className="flex-none px-3 sm:px-5 py-3 border-t pm-divider pm-card safe-pb flex flex-col gap-2.5">
              {actionMsg && (
                <div
                  role="alert"
                  className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300"
                >
                  {actionMsg}
                </div>
              )}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <button
                  type="button"
                  disabled={busyRideId === activeRide.id}
                  onClick={handleStartOrFinishRide}
                  className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  {busyRideId === activeRide.id
                    ? 'Atualizando...'
                    : activeRide.status === 'in_progress'
                      ? 'Finalizar corrida'
                      : activeRide.status === 'driver_arrived'
                        ? 'Iniciar corrida'
                        : 'Confirmar embarque e iniciar corrida'}
                </button>

              <div className="grid grid-cols-2 gap-2 sm:w-auto">
                <a
                  href={navTarget.googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-3.5 rounded-xl border pm-subcard text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400 shrink-0" />
                  <span>Google Maps</span>
                </a>
                <a
                  href={navTarget.wazeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-3.5 rounded-xl border pm-subcard text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400 shrink-0" />
                  <span>Waze</span>
                </a>
              </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
