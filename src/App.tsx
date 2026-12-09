import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { BellRing, LogOut, RotateCcw, X } from 'lucide-react';
import { AccountRestrictedScreen } from './components/AccountRestrictedScreen';
import { AuthOnboarding } from './components/AuthOnboarding';
import { CompleteProfileModal } from './components/CompleteProfileModal';
import { DriverPendingApprovalScreen } from './components/DriverPendingApprovalScreen';
import { HeaderNotificationsBell } from './components/HeaderNotificationsBell';
import { LegalDocumentPage } from './components/LegalDocumentModal';
import { MaintenanceScreen } from './components/MaintenanceScreen';
import { NetworkAndPwaBar } from './components/NetworkAndPwaBar';
import { PushActivationModal } from './components/PushActivationModal';
import { PushOptInBanner } from './components/PushOptInBanner';
import { ThemeToggleButton } from './components/ThemeToggleButton';
import {
  ADMIN_EMAIL,
  BRAND_ASSETS,
  DEFAULT_TARIFF_SETTINGS,
  RIDE_STATUS_LABELS,
} from './constants';
import { AdminWorkspace } from './features/admin/AdminWorkspace';
import { DriverWorkspace, type DriverTab } from './features/driver/DriverWorkspace';
import { PassengerWorkspace, type PassengerTab } from './features/passenger/PassengerWorkspace';
import { auth, testFirestoreConnection, waitForAuthSettlement } from './firebase/config';
import {
  acceptRideAtomic,
  advanceRideStatus,
  applyUserModerationPenalty,
  cancelRideRequest,
  clearActiveDriverPresence,
  completeRideWithFinanceAtomic,
  confirmCommissionPaymentAdmin,
  createBatchAdminNotifications,
  createNotificationRecord,
  createRideRequest,
  createUserProfileDoc,
  declineRideRequest,
  deleteExpiredNotificationRecord,
  deleteExpiredRideRecord,
  deleteRideChatMessages,
  fetchDriverProfile,
  fetchUserProfile,
  fetchUserRatingSummary,
  logoutFirebase,
  markAllNotificationsRead,
  markNotificationRead,
  recordRideCompletionFinance,
  registerDevicePushToken,
  reportDriverCommissionPayment,
  resubmitDriverForApproval,
  reviewDriverApproval,
  saveDriverAndVehicle,
  saveTariffSettings,
  sendRideChatMessage,
  setDriverOnlineStatus,
  submitBidirectionalRating,
  submitReport,
  subscribeAdminAllCollections,
  subscribeAdminFinanceCollections,
  subscribeDriverCommissions,
  subscribeDriverMonthlyStatements,
  subscribeDriverProfile,
  subscribeDriverRides,
  subscribeDriverVehicles,
  subscribeOnlineDrivers,
  subscribeOpenRides,
  subscribePassengerRides,
  subscribeRideChatMessages,
  subscribeRideLiveTracking,
  subscribeTariffSettings,
  subscribeUserNotifications,
  subscribeUserPushTokens,
  subscribeUserRatingSummary,
  subscribeUserReceivedRatings,
  switchDriverActiveVehicle,
  syncActiveDriverPresence,
  syncDriverMonthlyStatementsInFirestore,
  toggleUserActiveAdmin,
  updateDriverApproachTracking,
  updateDriverPixKey,
  updateMaintenanceSettings,
  updateReportReview,
  updateUserProfileDoc,
  upsertRideLiveTracking,
} from './services/firestoreService';
import {
  loadSandboxState,
  purgeExpiredSandboxData,
  resetSandboxState,
  saveSandboxState,
  type SandboxState,
} from './services/sandboxStore';
import {
  autoStartDueScheduledTripAtomic,
  bookScheduledTripSeatAtomic,
  cancelScheduledTrip,
  cancelScheduledTripBookingAtomic,
  completeScheduledTrip,
  createScheduledTrip,
  expirePastScheduledTrip,
  markScheduledChatRead,
  markScheduledTripAutoStartPushSent,
  purgeExpiredScheduledTripsForAdmin,
  purgeExpiredScheduledTripsForDriver,
  sendScheduledChatMessage,
  startScheduledTrip,
  subscribeDriverScheduledBookings,
  subscribeDriverScheduledTickets,
  subscribePassengerScheduledBookings,
  subscribePassengerScheduledTickets,
  subscribeScheduledChatMessages,
  subscribeScheduledTrips,
  subscribeUserScheduledChats,
  triggerServerScheduledReconcile,
  updateScheduledTrip,
  updateScheduledTripSeatAvailabilityAtomic,
  validateScheduledTicketAtomic,
} from './services/scheduledTripService';
import type {
  AdminAuditLog,
  AppEnvironmentMode,
  AppNotification,
  BoardingModality,
  DriverApprovalStatus,
  DriverCommissionRecord,
  DriverMonthlyStatement,
  DriverProfile,
  GeoPointData,
  ModerationPenaltyType,
  OnlineDriverPresence,
  PaymentMethod,
  PushTokenRecord,
  RatingRecord,
  ReportCategory,
  ReportRecord,
  ReportStatus,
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
  UserRole,
  Vehicle,
  VehicleCategory,
} from './types';
import {
  isPermissionDeniedError,
  isRideUnavailableOrTerminalError,
  sanitizeDriverCoordinates,
  sanitizeTrackingMetrics,
} from './utils/rideResponseActions';
import {
  resolveLiveRatingStats,
  validateBidirectionalRatingInput,
} from './utils/rideCompletionAndRating';
import { showBrowserPushNotification } from './services/expoPush';
import { clearRoutingInMemoryCaches } from './services/routingService';
import {
  configureMedianStatusBar,
  isMedianApp,
  registerMedianPushOpenHandlers,
  setMedianKeepScreenOn,
  stopMedianBackgroundLocation,
  syncMedianBackgroundLocation,
} from './services/medianBridge';
import {
  clearOneSignalUser,
  dispatchOneSignalPush,
  registerOneSignalPushClickListener,
  requestOneSignalPushPermission,
  syncOneSignalUser,
  updateDriverOnlinePushTag,
  type PushTargetAudience,
} from './services/oneSignalService';
import { DEFAULT_PRODUCTION_APP_URL } from './services/oneSignalTargeting';
import {
  buildPushDeepLinkFromNotification,
  clearPendingDeepLink,
  evaluateDeepLinkAccessAndTarget,
  parseDeepLinkFromSearchString,
  parsePushDeepLinkFromEvent,
  persistPendingDeepLink,
  readPendingDeepLink,
  stripPushDeepLinkSearchParams,
  type PushNavigationPayload,
} from './utils/pushDeepLink';
import {
  canDriverOperate,
  DRIVER_APPROVED_PUSH_BODY,
  DRIVER_APPROVED_PUSH_TITLE,
  getApprovalPushPayload,
} from './utils/driverApproval';
import {
  buildCommissionRecordFromRide,
  buildDriverMonthlyStatementsFromRecords,
  DEFAULT_COMMISSION_PERCENT,
} from './utils/driverFinance';
import { isUserCurrentlyRestricted, mapPenaltyToUserModeration } from './utils/moderation';
import {
  evaluatePushProtectionState,
  isPushLockedInStorage,
  lockPushInStorage,
  type BrowserPushPermission,
} from './utils/pushLock';
import { isRideChatAvailable, validateChatMessageText } from './utils/rideChat';
import {
  canTransitionRideStatus,
  doesRideMatchDriverVehicle,
  generateSafeId,
  sanitizePixKey,
} from './utils/rideEngine';
import {
  computeNotificationExpiresAtIso,
  computeRideHistoryExpiresAtIso,
  partitionNotificationsByRetention,
  partitionRidesByRetention,
} from './utils/rideHistoryRetention';
import {
  findTimedOutUnacceptedRides,
  formatNoDriverTimeoutReason,
  getNextTimeoutDelayMs,
} from './utils/rideTimeout';
import {
  ARRIVED_PUSH_BODY,
  ARRIVED_PUSH_TITLE,
  calculateDirectDistanceMeters,
  PROXIMITY_PUSH_BODY,
  PROXIMITY_PUSH_TITLE,
} from './utils/rideTracking';
import {
  applyThemeToDocument,
  getNextTheme,
  getStoredTheme,
  type AppTheme,
} from './utils/theme';
import { resolveAppBootstrapGate } from './utils/appBootstrapGate';
import {
  canSwitchAppModes,
  resolveEffectiveActiveRole,
  resolveInitialSandboxBootstrap,
  shouldShowMaintenanceScreen,
} from './utils/appAccessMode';
import {
  canSwitchVehicleMode,
  formatVehicleSummary,
  getActiveDriverVehicle,
} from './utils/vehicleSwitch';
import {
  clearSensitiveLocalCaches,
  shouldExposeDriverPixKeyOnRide,
} from './utils/securityPrivacy';
import {
  appendSeatHistory,
  applySeatsBookingToSeatStatuses,
  createConfiguredSeatStatuses,
  generateScheduledQrToken,
  generateScheduledTicketNumber,
  getScheduledTicketId,
  markSeatValidatedInStatuses,
  normalizeScheduledVehicleType,
  releaseSeatsFromSeatStatuses,
  resolveTripSeatStatuses,
  summarizeSeatStatuses,
  toggleDriverSeatBlockStatus,
} from './utils/scheduledSeats';
import {
  canPassengerCancelBooking,
  computeTripExpirationHistoryMs,
  computeTripStateAfterSeatDelta,
  deriveScheduledTripStatusFromSeats,
  getScheduledBookingId,
  getScheduledChatId,
  isScheduledTripDepartureReached,
  isScheduledTripHistoryStaleRepairNeeded,
  partitionScheduledDataFor24hCleanup,
  SCHEDULED_HISTORY_RETENTION_MS,
  validateBookingEligibility,
  validateScheduledTripInput,
} from './utils/scheduledTrips';

export default function App() {
  const [initialSandboxBootstrap] = useState(() =>
    resolveInitialSandboxBootstrap(typeof window !== 'undefined' ? window.location.search : '')
  );

  // Environment mode: null (Auth screen) | 'firebase' | 'sandbox'
  const [envMode, setEnvMode] = useState<AppEnvironmentMode | null>(() =>
    initialSandboxBootstrap.autostart ? 'sandbox' : null
  );

  const [sandboxRole, setSandboxRole] = useState<UserRole>(initialSandboxBootstrap.initialRole);
  const [sandboxAdminSession, setSandboxAdminSession] = useState<boolean>(
    initialSandboxBootstrap.isAdminSession
  );
  const [adminViewMode, setAdminViewMode] = useState<UserRole>('admin');
  const [sandboxDriverUid, setSandboxDriverUid] = useState<
    'sandbox_driver_1' | 'sandbox_driver_pending'
  >('sandbox_driver_1');
  const [sandbox, setSandbox] = useState<SandboxState>(() => loadSandboxState());

  // Firebase production state
  const [firebaseReady, setFirebaseReady] = useState(false);
  const [authSettled, setAuthSettled] = useState(false);
  const [firebaseConnected, setFirebaseConnected] = useState(false);
  const [fbAuthUser, setFbAuthUser] = useState<FirebaseUser | null>(null);
  const [fbProfile, setFbProfile] = useState<UserProfile | null>(null);
  const [fbProfileChecked, setFbProfileChecked] = useState(false);
  const [fbProfileFetchError, setFbProfileFetchError] = useState(false);
  const [fbDriverProfileChecked, setFbDriverProfileChecked] = useState(false);

  const [fbSettings, setFbSettings] = useState<TariffSettings>(DEFAULT_TARIFF_SETTINGS);
  const [fbPassengerRides, setFbPassengerRides] = useState<Ride[]>([]);
  const [fbDriverRides, setFbDriverRides] = useState<Ride[]>([]);
  const [fbOpenRides, setFbOpenRides] = useState<Ride[]>([]);
  const [fbDriverProfile, setFbDriverProfile] = useState<DriverProfile | null>(null);
  const [fbDriverVehicles, setFbDriverVehicles] = useState<Vehicle[]>([]);
  const [fbNotifications, setFbNotifications] = useState<AppNotification[]>([]);
  const [fbPushTokens, setFbPushTokens] = useState<PushTokenRecord[]>([]);
  const [fbOnlineDrivers, setFbOnlineDrivers] = useState<OnlineDriverPresence[]>([]);
  const [fbRideChatMessages, setFbRideChatMessages] = useState<RideChatMessage[]>([]);
  const [fbPassengerRatingSummary, setFbPassengerRatingSummary] =
    useState<UserRatingSummary | null>(null);
  const [fbPassengerReceivedRatings, setFbPassengerReceivedRatings] = useState<
    RatingRecord[]
  >([]);
  const [fbDriverRatingSummary, setFbDriverRatingSummary] =
    useState<UserRatingSummary | null>(null);
  const [fbDriverReceivedRatings, setFbDriverReceivedRatings] = useState<
    RatingRecord[]
  >([]);

  // Admin collections (Firebase mode)
  const [fbAdminUsers, setFbAdminUsers] = useState<UserProfile[]>([]);
  const [fbAdminDrivers, setFbAdminDrivers] = useState<DriverProfile[]>([]);
  const [fbAdminVehicles, setFbAdminVehicles] = useState<Vehicle[]>([]);
  const [fbAdminRides, setFbAdminRides] = useState<Ride[]>([]);
  const [fbAdminRatings, setFbAdminRatings] = useState<RatingRecord[]>([]);
  const [fbAdminReports, setFbAdminReports] = useState<ReportRecord[]>([]);
  const [fbAdminAuditLogs, setFbAdminAuditLogs] = useState<AdminAuditLog[]>([]);
  const [fbAdminLiveTrackings, setFbAdminLiveTrackings] = useState<RideLiveTracking[]>([]);
  const [fbDriverCommissions, setFbDriverCommissions] = useState<DriverCommissionRecord[]>([]);
  const [fbDriverCommissionsLoaded, setFbDriverCommissionsLoaded] = useState(false);
  const [fbDriverStatements, setFbDriverStatements] = useState<DriverMonthlyStatement[]>([]);
  const [fbAdminCommissions, setFbAdminCommissions] = useState<DriverCommissionRecord[]>([]);
  const [fbAdminStatements, setFbAdminStatements] = useState<DriverMonthlyStatement[]>([]);
  const [fbLiveTracking, setFbLiveTracking] = useState<RideLiveTracking | null>(null);
  const [fbScheduledTrips, setFbScheduledTrips] = useState<ScheduledTrip[]>([]);
  const [fbPassengerScheduledBookings, setFbPassengerScheduledBookings] = useState<
    ScheduledTripBooking[]
  >([]);
  const [fbDriverScheduledBookings, setFbDriverScheduledBookings] = useState<
    ScheduledTripBooking[]
  >([]);
  const [fbPassengerScheduledTickets, setFbPassengerScheduledTickets] = useState<
    ScheduledTripTicket[]
  >([]);
  const [fbDriverScheduledTickets, setFbDriverScheduledTickets] = useState<
    ScheduledTripTicket[]
  >([]);
  const [fbScheduledChats, setFbScheduledChats] = useState<ScheduledTripChat[]>([]);
  const [fbScheduledChatMessages, setFbScheduledChatMessages] = useState<
    ScheduledTripMessage[]
  >([]);
  const [activeScheduledChatId, setActiveScheduledChatId] = useState<string | null>(null);

  // Initial Firestore snapshot hydration flags (prevents false "not found" during cold start)
  const [fbPassengerRidesLoaded, setFbPassengerRidesLoaded] = useState(false);
  const [fbDriverRidesLoaded, setFbDriverRidesLoaded] = useState(false);
  const [fbOpenRidesLoaded, setFbOpenRidesLoaded] = useState(false);
  const [fbAdminRidesLoaded, setFbAdminRidesLoaded] = useState(false);
  const [fbScheduledTripsLoaded, setFbScheduledTripsLoaded] = useState(false);
  const [fbPassengerScheduledBookingsLoaded, setFbPassengerScheduledBookingsLoaded] =
    useState(false);
  const [fbDriverScheduledBookingsLoaded, setFbDriverScheduledBookingsLoaded] = useState(false);
  const [fbScheduledChatsLoaded, setFbScheduledChatsLoaded] = useState(false);

  // Theme (Dark default, Light optional) & first-entry Push prompt state
  const [theme, setTheme] = useState<AppTheme>(() => getStoredTheme());
  const [pushPromptDismissed, setPushPromptDismissed] = useState(false);
  const [passengerTabSignal, setPassengerTabSignal] = useState<{
    tab: PassengerTab;
    seq: number;
  } | null>(null);
  const [driverTabSignal, setDriverTabSignal] = useState<{
    tab: DriverTab;
    seq: number;
  } | null>(null);
  const [passengerScheduledFocus, setPassengerScheduledFocus] = useState<{
    tripId?: string;
    bookingId?: string;
    chatId?: string;
    seq: number;
  } | null>(null);
  const [driverScheduledFocus, setDriverScheduledFocus] = useState<{
    tripId?: string;
    bookingId?: string;
    chatId?: string;
    seq: number;
  } | null>(null);
  const [passengerRideChatFocus, setPassengerRideChatFocus] = useState<{
    rideId: string;
    seq: number;
  } | null>(null);
  const [driverRideChatFocus, setDriverRideChatFocus] = useState<{
    rideId: string;
    seq: number;
  } | null>(null);
  const [pendingDeepLink, setPendingDeepLink] = useState<PushNavigationPayload | null>(() => {
    if (typeof window === 'undefined') return null;
    const fromUrl = parseDeepLinkFromSearchString(window.location.search);
    if (fromUrl) {
      persistPendingDeepLink(fromUrl);
      try {
        const cleaned = stripPushDeepLinkSearchParams(window.location.search);
        window.history.replaceState({}, '', cleaned);
      } catch {
        // ignore history error
      }
      return fromUrl;
    }
    return readPendingDeepLink();
  });

  // Live in-app Push Toast alert & timers
  const [pushToast, setPushToast] = useState<{
    title: string;
    body: string;
    deepLink?: PushNavigationPayload;
  } | null>(null);
  const seenNotifIdsRef = useRef<Set<string> | null>(null);
  const registrationInProgressRef = useRef(false);
  const [retentionNowMs, setRetentionNowMs] = useState<number>(() => Date.now());
  const [timeoutCheckTick, setTimeoutCheckTick] = useState(0);
  const purgedRideIdsRef = useRef<Set<string>>(new Set());
  const purgedNotifIdsRef = useRef<Set<string>>(new Set());
  const purgedScheduledTripIdsRef = useRef<Set<string>>(new Set());
  const autoCancelledRideIdsRef = useRef<Set<string>>(new Set());
  const expiredScheduledTripIdsRef = useRef<Set<string>>(new Set());
  const autoStartedScheduledTripIdsRef = useRef<Set<string>>(new Set());
  const lastServerReconcileAtRef = useRef<number>(0);
  const sentApproachEventsRef = useRef<Set<string>>(new Set());
  const sentApprovalNotifRef = useRef<Set<string>>(new Set());
  const syncedFinanceSigRef = useRef<string>('');
  const recoveredFinanceRideIdsRef = useRef<Set<string>>(new Set());
  const hydratedUidRef = useRef<string | null>(null);
  const driverOnlineRef = useRef<boolean>(false);
  driverOnlineRef.current = Boolean(fbDriverProfile?.online);
  const lastDriverPresenceRef = useRef<{
    lat: number;
    lng: number;
    gpsActive: boolean;
    atMs: number;
  } | null>(null);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => getNextTheme(prev));
  }, []);

  const enqueueIncomingPushDeepLink = useCallback((raw: unknown) => {
    if (typeof window === 'undefined') return;
    const parsed = parsePushDeepLinkFromEvent(raw, [
      window.location.origin,
      DEFAULT_PRODUCTION_APP_URL,
    ]);
    if (!parsed) return;
    persistPendingDeepLink(parsed);
    setPendingDeepLink(parsed);
  }, []);

  // Register native Median APK & OneSignal Web SDK push-open/click bridges
  useEffect(() => {
    const unregisterMedian = registerMedianPushOpenHandlers(enqueueIncomingPushDeepLink);
    const unregisterOneSignal = registerOneSignalPushClickListener(
      enqueueIncomingPushDeepLink
    );
    return () => {
      unregisterMedian();
      unregisterOneSignal();
    };
  }, [enqueueIncomingPushDeepLink]);

  // Auto-dismiss live push toast
  useEffect(() => {
    if (!pushToast) return;
    const timer = window.setTimeout(() => setPushToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [pushToast]);

  // Persist sandbox changes
  useEffect(() => {
    saveSandboxState(sandbox);
  }, [sandbox]);

  // Periodically advance clock so due scheduled trips transition cleanly and expired rides get purged
  useEffect(() => {
    const interval = window.setInterval(() => {
      setRetentionNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(interval);
  }, []);

  // Scroll cleanly to top when switching views or roles
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [envMode, sandboxRole, sandboxDriverUid, adminViewMode]);

  // Sync HTML dark class, theme-color meta, localStorage, and Median status bar
  useEffect(() => {
    applyThemeToDocument(theme);
    configureMedianStatusBar({
      style: 'light',
      color: theme === 'dark' ? '#070B12' : '#0F172A',
      overlay: false,
    });
  }, [theme]);

  // Boot Firebase connection check + auth listener (awaiting authStateReady first)
  useEffect(() => {
    let cancelled = false;
    testFirestoreConnection().then(setFirebaseConnected);

    const resetFirebaseAccountData = () => {
      setFbPassengerRides([]);
      setFbDriverRides([]);
      setFbOpenRides([]);
      setFbDriverVehicles([]);
      setFbNotifications([]);
      setFbPushTokens([]);
      setFbOnlineDrivers([]);
      setFbRideChatMessages([]);
      setFbPassengerRatingSummary(null);
      setFbPassengerReceivedRatings([]);
      setFbDriverRatingSummary(null);
      setFbDriverReceivedRatings([]);
      setFbDriverCommissions([]);
      setFbDriverCommissionsLoaded(false);
      setFbDriverStatements([]);
      setFbAdminUsers([]);
      setFbAdminDrivers([]);
      setFbAdminVehicles([]);
      setFbAdminRides([]);
      setFbAdminRatings([]);
      setFbAdminReports([]);
      setFbAdminAuditLogs([]);
      setFbAdminLiveTrackings([]);
      setFbAdminCommissions([]);
      setFbAdminStatements([]);
      setFbLiveTracking(null);
      setFbScheduledTrips([]);
      setFbPassengerScheduledBookings([]);
      setFbDriverScheduledBookings([]);
      setFbPassengerScheduledTickets([]);
      setFbDriverScheduledTickets([]);
      setFbScheduledChats([]);
      setFbScheduledChatMessages([]);
      setActiveScheduledChatId(null);
      setFbPassengerRidesLoaded(false);
      setFbDriverRidesLoaded(false);
      setFbOpenRidesLoaded(false);
      setFbAdminRidesLoaded(false);
      setFbScheduledTripsLoaded(false);
      setFbPassengerScheduledBookingsLoaded(false);
      setFbDriverScheduledBookingsLoaded(false);
      setFbScheduledChatsLoaded(false);
      expiredScheduledTripIdsRef.current.clear();
      autoStartedScheduledTripIdsRef.current.clear();
      lastServerReconcileAtRef.current = 0;
      syncedFinanceSigRef.current = '';
      recoveredFinanceRideIdsRef.current.clear();
      seenNotifIdsRef.current = null;
    };

    const hydrateSessionUser = async (user: FirebaseUser | null) => {
      if (cancelled) return;
      setFbAuthUser(user);
      setFirebaseReady(true);
      setAuthSettled(true);

      if (!user) {
        hydratedUidRef.current = null;
        setFbProfile(null);
        setFbProfileChecked(false);
        setFbDriverProfile(null);
        setFbDriverProfileChecked(false);
        setFbProfileFetchError(false);
        setAdminViewMode('admin');
        resetFirebaseAccountData();
        setEnvMode((prev) => (prev === 'firebase' ? null : prev));
        return;
      }

      setEnvMode((prev) => (prev === 'firebase' ? prev : 'firebase'));
      if (registrationInProgressRef.current) {
        return;
      }

      const isSameHydratedUser = hydratedUidRef.current === user.uid;
      if (!isSameHydratedUser) {
        setFbProfileChecked(false);
        setFbDriverProfileChecked(false);
        resetFirebaseAccountData();
      }
      setFbProfileFetchError(false);

      let prof: UserProfile | null = null;
      try {
        prof = await fetchUserProfile(user.uid);
      } catch {
        await new Promise((r) => window.setTimeout(r, 600));
        if (cancelled) return;
        try {
          prof = await fetchUserProfile(user.uid);
        } catch {
          if (!cancelled) {
            setFbProfile(null);
            setFbProfileFetchError(true);
            setFbProfileChecked(true);
          }
          return;
        }
      }

      if (cancelled) return;
      setFbProfile(prof);

      if (prof?.role === 'driver') {
        try {
          const driverProf = await fetchDriverProfile(user.uid);
          if (!cancelled) {
            setFbDriverProfile(driverProf);
          }
        } catch {
          await new Promise((r) => window.setTimeout(r, 600));
          if (!cancelled) {
            try {
              const retryDriver = await fetchDriverProfile(user.uid);
              if (!cancelled) setFbDriverProfile(retryDriver);
            } catch {
              if (!cancelled) setFbDriverProfile(null);
            }
          }
        } finally {
          if (!cancelled) setFbDriverProfileChecked(true);
        }
      } else {
        setFbDriverProfile(null);
        setFbDriverProfileChecked(true);
      }

      if (!cancelled) {
        hydratedUidRef.current = user.uid;
        setFbProfileChecked(true);
      }
    };

    let unsub = () => {};
    waitForAuthSettlement()
      .then(() => {
        if (cancelled) return;
        unsub = onAuthStateChanged(auth, (user) => {
          void hydrateSessionUser(user);
        });
      })
      .catch(() => {
        if (cancelled) return;
        setAuthSettled(true);
        setFirebaseReady(true);
        unsub = onAuthStateChanged(auth, (user) => {
          void hydrateSessionUser(user);
        });
      });

    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  // Attach Firestore real-time listeners only when authenticated and profile exists
  useEffect(() => {
    if (envMode !== 'firebase' || !fbAuthUser || !fbProfile) return;

    const unsubs: (() => void)[] = [];
    unsubs.push(subscribeTariffSettings(setFbSettings));
    unsubs.push(subscribeUserNotifications(fbProfile.uid, setFbNotifications));
    unsubs.push(subscribeUserPushTokens(fbProfile.uid, setFbPushTokens));
    unsubs.push(subscribeOnlineDrivers(setFbOnlineDrivers));
    unsubs.push(
      subscribeScheduledTrips((items) => {
        setFbScheduledTrips(items);
        setFbScheduledTripsLoaded(true);
      })
    );

    if (fbProfile.role === 'passenger') {
      unsubs.push(
        subscribePassengerRides(fbProfile.uid, (items) => {
          setFbPassengerRides(items);
          setFbPassengerRidesLoaded(true);
        })
      );
      unsubs.push(
        subscribePassengerScheduledBookings(fbProfile.uid, (items) => {
          setFbPassengerScheduledBookings(items);
          setFbPassengerScheduledBookingsLoaded(true);
        })
      );
      unsubs.push(subscribePassengerScheduledTickets(fbProfile.uid, setFbPassengerScheduledTickets));
      unsubs.push(subscribeUserRatingSummary(fbProfile.uid, setFbPassengerRatingSummary));
      unsubs.push(
        subscribeUserReceivedRatings({
          uid: fbProfile.uid,
          role: 'passenger',
          cb: (items) => {
            setFbPassengerReceivedRatings(items);
          },
        })
      );
    } else if (fbProfile.role === 'driver') {
      setFbDriverCommissionsLoaded(false);
      unsubs.push(
        subscribeDriverProfile(fbProfile.uid, (driverDoc) => {
          setFbDriverProfile(driverDoc);
          setFbDriverProfileChecked(true);
        })
      );
      unsubs.push(subscribeDriverVehicles(fbProfile.uid, setFbDriverVehicles));
      unsubs.push(
        subscribeDriverRides(fbProfile.uid, (items) => {
          setFbDriverRides(items);
          setFbDriverRidesLoaded(true);
        })
      );
      unsubs.push(
        subscribeDriverScheduledBookings(fbProfile.uid, (items) => {
          setFbDriverScheduledBookings(items);
          setFbDriverScheduledBookingsLoaded(true);
        })
      );
      unsubs.push(subscribeDriverScheduledTickets(fbProfile.uid, setFbDriverScheduledTickets));
      unsubs.push(
        subscribeDriverCommissions(fbProfile.uid, (items) => {
          setFbDriverCommissions(items);
          setFbDriverCommissionsLoaded(true);
        })
      );
      unsubs.push(subscribeDriverMonthlyStatements(fbProfile.uid, setFbDriverStatements));
      unsubs.push(subscribeUserRatingSummary(fbProfile.uid, setFbDriverRatingSummary));
      unsubs.push(
        subscribeUserReceivedRatings({
          uid: fbProfile.uid,
          role: 'driver',
          cb: (items) => {
            setFbDriverReceivedRatings(items);
          },
        })
      );
    } else if (
      (fbProfile.role === 'admin' || fbProfile.email === ADMIN_EMAIL) &&
      fbAuthUser.emailVerified
    ) {
      unsubs.push(
        subscribePassengerScheduledBookings(fbProfile.uid, (items) => {
          setFbPassengerScheduledBookings(items);
          setFbPassengerScheduledBookingsLoaded(true);
        })
      );
      unsubs.push(subscribePassengerScheduledTickets(fbProfile.uid, setFbPassengerScheduledTickets));
      unsubs.push(
        subscribeDriverScheduledBookings(fbProfile.uid, (items) => {
          setFbDriverScheduledBookings(items);
          setFbDriverScheduledBookingsLoaded(true);
        })
      );
      unsubs.push(subscribeDriverScheduledTickets(fbProfile.uid, setFbDriverScheduledTickets));
      unsubs.push(
        subscribeAdminAllCollections({
          onUsers: setFbAdminUsers,
          onDrivers: setFbAdminDrivers,
          onVehicles: setFbAdminVehicles,
          onRides: (items) => {
            setFbAdminRides(items);
            setFbAdminRidesLoaded(true);
          },
          onRatings: setFbAdminRatings,
          onReports: setFbAdminReports,
          onAuditLogs: setFbAdminAuditLogs,
          onLiveTrackings: setFbAdminLiveTrackings,
        })
      );
      unsubs.push(
        subscribeAdminFinanceCollections({
          onCommissions: setFbAdminCommissions,
          onStatements: setFbAdminStatements,
        })
      );
    } else if (fbProfile.role === 'admin' || fbProfile.email === ADMIN_EMAIL) {
      unsubs.push(
        subscribePassengerRides(fbProfile.uid, (items) => {
          setFbPassengerRides(items);
          setFbPassengerRidesLoaded(true);
        })
      );
      unsubs.push(
        subscribeDriverRides(fbProfile.uid, (items) => {
          setFbDriverRides(items);
          setFbDriverRidesLoaded(true);
        })
      );
      unsubs.push(
        subscribePassengerScheduledBookings(fbProfile.uid, (items) => {
          setFbPassengerScheduledBookings(items);
          setFbPassengerScheduledBookingsLoaded(true);
        })
      );
      unsubs.push(subscribePassengerScheduledTickets(fbProfile.uid, setFbPassengerScheduledTickets));
      unsubs.push(
        subscribeDriverScheduledBookings(fbProfile.uid, (items) => {
          setFbDriverScheduledBookings(items);
          setFbDriverScheduledBookingsLoaded(true);
        })
      );
      unsubs.push(subscribeDriverScheduledTickets(fbProfile.uid, setFbDriverScheduledTickets));
    }

    // Sync authenticated user with OneSignal (Median native SDK or Web/PWA SDK v16)
    syncOneSignalUser({
      uid: fbProfile.uid,
      role: fbProfile.role,
      online: fbProfile.role === 'driver' ? driverOnlineRef.current : false,
    })
      .then((res) => {
        if (res.subscriptionId) {
          registerDevicePushToken(
            fbProfile.uid,
            res.subscriptionId,
            res.channel === 'median_native' ? 'android' : 'web'
          ).catch(() => {});
        }
      })
      .catch(() => {});

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [
    envMode,
    fbAuthUser?.uid,
    fbAuthUser?.emailVerified,
    fbProfile?.uid,
    fbProfile?.role,
    fbProfile?.email,
  ]);

  // Subscribe open rides ONLY when driver is approved & unrestricted (or admin)
  useEffect(() => {
    if (envMode !== 'firebase' || !fbAuthUser || !fbProfile) {
      setFbOpenRides([]);
      return;
    }
    const isAdminUser =
      (fbProfile.role === 'admin' || fbProfile.email === ADMIN_EMAIL) &&
      Boolean(fbAuthUser.emailVerified);
    const isAccountBlocked =
      fbProfile.active === false ||
      fbProfile.moderationStatus === 'banned' ||
      fbProfile.moderationStatus === 'suspended' ||
      fbProfile.moderationStatus === 'temporarily_blocked';
    const isApprovedDriver =
      fbProfile.role === 'driver' &&
      fbDriverProfileChecked &&
      fbDriverProfile?.approvalStatus === 'approved' &&
      !isAccountBlocked;

    if (!isAdminUser && !isApprovedDriver) {
      setFbOpenRides([]);
      setFbOpenRidesLoaded(true);
      return;
    }

    return subscribeOpenRides((items) => {
      setFbOpenRides(items);
      setFbOpenRidesLoaded(true);
    });
  }, [
    envMode,
    fbAuthUser?.uid,
    fbAuthUser?.emailVerified,
    fbProfile?.uid,
    fbProfile?.role,
    fbProfile?.email,
    fbProfile?.active,
    fbProfile?.moderationStatus,
    fbDriverProfileChecked,
    fbDriverProfile?.approvalStatus,
  ]);

  // Automatic monthly statement reconciliation for authenticated driver (closes past months cleanly)
  useEffect(() => {
    if (envMode !== 'firebase' || !fbProfile || fbProfile.role !== 'driver') return;
    if (fbDriverCommissions.length === 0) return;

    const currentMonthKey = new Date().toISOString().slice(0, 7);
    const sig = `${fbProfile.uid}|${currentMonthKey}|${fbDriverCommissions
      .map((c) => `${c.id}:${c.status}:${c.commissionAmount}`)
      .join(',')}|${fbDriverStatements
      .map((s) => `${s.id}:${s.closed}:${s.commissionTotal}:${s.paidCommissionTotal}`)
      .join(',')}`;

    if (syncedFinanceSigRef.current === sig) return;
    syncedFinanceSigRef.current = sig;

    syncDriverMonthlyStatementsInFirestore({
      driverId: fbProfile.uid,
      driverName: fbProfile.name,
      records: fbDriverCommissions,
      existingStatements: fbDriverStatements,
      commissionRateDefault: fbSettings.commissionPercent ?? DEFAULT_COMMISSION_PERCENT,
    }).catch(() => {});
  }, [
    envMode,
    fbProfile,
    fbDriverCommissions,
    fbDriverStatements,
    fbSettings.commissionPercent,
  ]);

  // Self-healing financial recovery if any completed driver ride lacks its commission ledger record
  useEffect(() => {
    if (
      envMode !== 'firebase' ||
      !fbProfile ||
      fbProfile.role !== 'driver' ||
      !fbDriverCommissionsLoaded ||
      fbDriverRides.length === 0
    ) {
      return;
    }

    const commissionIds = new Set(fbDriverCommissions.map((c) => c.id));
    const orphanedCompleted = fbDriverRides.filter(
      (r) =>
        r.status === 'completed' &&
        r.driverId === fbProfile.uid &&
        !commissionIds.has(`comm_${r.id}`) &&
        !recoveredFinanceRideIdsRef.current.has(r.id)
    );

    orphanedCompleted.forEach((ride) => {
      recoveredFinanceRideIdsRef.current.add(ride.id);
      recordRideCompletionFinance({
        ride,
        commissionRate: fbSettings.commissionPercent ?? DEFAULT_COMMISSION_PERCENT,
      }).catch((err) => {
        if (!isPermissionDeniedError(err) && !isRideUnavailableOrTerminalError(err)) {
          recoveredFinanceRideIdsRef.current.delete(ride.id);
        }
      });
    });
  }, [
    envMode,
    fbProfile?.uid,
    fbProfile?.role,
    fbDriverCommissionsLoaded,
    fbDriverRides,
    fbDriverCommissions,
    fbSettings.commissionPercent,
  ]);

  // Active ride eligible for temporary chat in Firebase mode
  const fbActiveChatRide = useMemo(() => {
    if (!fbProfile) return null;
    const pool =
      fbProfile.role === 'admin'
        ? fbAdminRides
        : fbProfile.role === 'driver'
          ? fbDriverRides
          : fbPassengerRides;
    return pool.find((r) => isRideChatAvailable(r)) || null;
  }, [fbProfile, fbAdminRides, fbDriverRides, fbPassengerRides]);

  // Active ride requiring single-doc live GPS listener in Firebase mode
  const fbActiveTrackedRide = useMemo(() => {
    if (!fbProfile) return null;
    const pool =
      fbProfile.role === 'admin'
        ? fbAdminRides
        : fbProfile.role === 'driver'
          ? fbDriverRides
          : fbPassengerRides;
    return (
      pool.find(
        (r) =>
          r.status === 'accepted' ||
          r.status === 'driver_en_route' ||
          r.status === 'driver_arriving' ||
          r.status === 'driver_nearby' ||
          r.status === 'driver_arrived' ||
          r.status === 'in_progress'
      ) || null
    );
  }, [fbProfile, fbAdminRides, fbDriverRides, fbPassengerRides]);

  // Attach single-doc rideTracking listener ONLY while an active tracked ride is running
  useEffect(() => {
    if (envMode !== 'firebase' || !fbProfile || !fbActiveTrackedRide) {
      setFbLiveTracking(null);
      return;
    }
    const unsub = subscribeRideLiveTracking(fbActiveTrackedRide.id, setFbLiveTracking);
    return () => {
      unsub();
      setFbLiveTracking(null);
    };
  }, [envMode, fbProfile?.uid, fbActiveTrackedRide?.id]);

  // Subscribe to temporary chat messages only while the ride is accepted or in progress
  useEffect(() => {
    if (envMode !== 'firebase' || !fbProfile || !fbActiveChatRide) {
      setFbRideChatMessages([]);
      return;
    }
    const role: 'passenger' | 'driver' =
      fbProfile.uid === fbActiveChatRide.driverId ? 'driver' : 'passenger';
    const unsub = subscribeRideChatMessages({
      rideId: fbActiveChatRide.id,
      role,
      uid: fbProfile.uid,
      cb: setFbRideChatMessages,
    });
    return () => unsub();
  }, [envMode, fbProfile?.uid, fbActiveChatRide?.id, fbActiveChatRide?.status]);

  // --- Derived Active User / Data ---
  const isFirebaseAdmin = Boolean(
    envMode === 'firebase' &&
      fbProfile &&
      fbAuthUser?.emailVerified &&
      (fbProfile.role === 'admin' ||
        fbAuthUser?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase())
  );

  const canSwitchMode = canSwitchAppModes({
    envMode,
    userRole: envMode === 'sandbox' ? sandboxRole : fbProfile?.role,
    userEmail: envMode === 'firebase' ? fbAuthUser?.email || fbProfile?.email : undefined,
    adminEmail: ADMIN_EMAIL,
    sandboxAdminSession,
  });

  const actualAccountRole: UserRole =
    envMode === 'sandbox' ? sandboxRole : fbProfile?.role || 'passenger';

  const activeRole: UserRole = resolveEffectiveActiveRole({
    isAdminSession: canSwitchMode,
    actualRole: actualAccountRole,
    requestedViewRole: envMode === 'sandbox' ? sandboxRole : adminViewMode,
  });

  // Subscribe to private 1-on-1 scheduled trip chats for current Firebase role
  useEffect(() => {
    if (envMode !== 'firebase' || !fbProfile || activeRole === 'admin') {
      setFbScheduledChats([]);
      setFbScheduledChatsLoaded(activeRole === 'admin');
      return;
    }
    setFbScheduledChatsLoaded(false);
    const role: 'passenger' | 'driver' = activeRole === 'driver' ? 'driver' : 'passenger';
    return subscribeUserScheduledChats(fbProfile.uid, role, (items) => {
      setFbScheduledChats(items);
      setFbScheduledChatsLoaded(true);
    });
  }, [envMode, fbProfile?.uid, activeRole]);

  // Subscribe to messages of the currently opened scheduled trip chat
  useEffect(() => {
    if (envMode !== 'firebase' || !fbProfile || !activeScheduledChatId) {
      setFbScheduledChatMessages([]);
      return;
    }
    const chat = fbScheduledChats.find((c) => c.id === activeScheduledChatId);
    if (!chat) {
      setFbScheduledChatMessages([]);
      return;
    }
    const role: 'passenger' | 'driver' = fbProfile.uid === chat.driverId ? 'driver' : 'passenger';
    return subscribeScheduledChatMessages({
      chatId: chat.id,
      role,
      uid: fbProfile.uid,
      cb: setFbScheduledChatMessages,
    });
  }, [envMode, fbProfile?.uid, activeScheduledChatId, fbScheduledChats]);

  const currentUser: UserProfile | null = useMemo(() => {
    if (envMode === 'sandbox') {
      if (sandboxRole === 'driver') {
        return (
          sandbox.users.find((u) => u.uid === sandboxDriverUid) ||
          sandbox.users.find((u) => u.role === 'driver') ||
          sandbox.users[0]
        );
      }
      return sandbox.users.find((u) => u.role === sandboxRole) || sandbox.users[0];
    }
    return fbProfile;
  }, [envMode, sandbox.users, sandboxRole, sandboxDriverUid, fbProfile]);

  const currentDriver: DriverProfile = useMemo(() => {
    if (envMode === 'sandbox') {
      return (
        sandbox.drivers.find(
          (d) => d.uid === (sandboxRole === 'driver' ? sandboxDriverUid : 'sandbox_driver_1')
        ) || sandbox.drivers[0]
      );
    }
    if (isFirebaseAdmin) {
      const matchedAdminDriver =
        fbAdminDrivers.find((d) => d.uid === fbProfile?.uid) || fbDriverProfile;
      if (matchedAdminDriver) return matchedAdminDriver;
      return {
        uid: fbProfile?.uid || '',
        name: fbProfile?.name || 'Administrador',
        online: false,
        available: false,
        approvalStatus: 'approved',
        rating: 5,
        totalRides: 0,
        totalEarnings: 0,
        updatedAt: new Date().toISOString(),
      };
    }
    return (
      fbDriverProfile || {
        uid: fbProfile?.uid || '',
        name: fbProfile?.name || 'Motorista',
        online: false,
        available: false,
        approvalStatus: 'pending_approval',
        rating: 5,
        totalRides: 0,
        totalEarnings: 0,
        updatedAt: new Date().toISOString(),
      }
    );
  }, [
    envMode,
    sandbox.drivers,
    sandboxRole,
    sandboxDriverUid,
    isFirebaseAdmin,
    fbAdminDrivers,
    fbDriverProfile,
    fbProfile,
  ]);

  const currentDriverVehicles: Vehicle[] = useMemo(() => {
    if (envMode === 'sandbox') {
      return sandbox.vehicles.filter((v) => v.driverId === currentDriver.uid);
    }
    if (isFirebaseAdmin && fbDriverVehicles.length === 0) {
      return fbAdminVehicles.filter((v) => v.driverId === currentDriver.uid);
    }
    return fbDriverVehicles;
  }, [
    envMode,
    sandbox.vehicles,
    currentDriver.uid,
    isFirebaseAdmin,
    fbDriverVehicles,
    fbAdminVehicles,
  ]);

  const activeVehicleResolution = useMemo(
    () => getActiveDriverVehicle(currentDriverVehicles, currentDriver),
    [currentDriverVehicles, currentDriver]
  );

  const currentVehicle: Vehicle | null = activeVehicleResolution.activeVehicle;
  const currentSettings = envMode === 'sandbox' ? sandbox.settings : fbSettings;

  // Reset seen notification baseline and retention purge cache when switching user/role
  useEffect(() => {
    seenNotifIdsRef.current = null;
    purgedRideIdsRef.current.clear();
    purgedNotifIdsRef.current.clear();
    purgedScheduledTripIdsRef.current.clear();
    autoCancelledRideIdsRef.current.clear();
    autoStartedScheduledTripIdsRef.current.clear();
  }, [envMode, currentUser?.uid]);

  // Automatically purge rides, notifications, and 24h expired/cancelled scheduled trips
  useEffect(() => {
    if (envMode === 'sandbox') {
      const { expired: expiredRides } = partitionRidesByRetention(
        sandbox.rides,
        retentionNowMs
      );
      const { expired: expiredNotifs } = partitionNotificationsByRetention(
        sandbox.notifications,
        retentionNowMs
      );
      const scheduledCleanup = partitionScheduledDataFor24hCleanup({
        trips: sandbox.scheduledTrips,
        bookings: sandbox.scheduledTripBookings,
        chats: sandbox.scheduledTripChats,
        messages: sandbox.scheduledTripMessages,
        nowMs: retentionNowMs,
      });
      const hasExpiredScheduled =
        scheduledCleanup.tripsToDelete.length > 0 ||
        scheduledCleanup.bookingsToDelete.length > 0 ||
        scheduledCleanup.chatsToDelete.length > 0 ||
        scheduledCleanup.messagesToDelete.length > 0;
      if (expiredRides.length > 0 || expiredNotifs.length > 0 || hasExpiredScheduled) {
        setSandbox((prev) => purgeExpiredSandboxData(prev, retentionNowMs));
      }
      return;
    }

    if (envMode === 'firebase' && currentUser) {
      const pool = [...fbPassengerRides, ...fbDriverRides];
      const { expired: expiredRides } = partitionRidesByRetention(pool, retentionNowMs);
      expiredRides.forEach((ride) => {
        if (purgedRideIdsRef.current.has(ride.id)) return;
        purgedRideIdsRef.current.add(ride.id);
        deleteExpiredRideRecord({
          rideId: ride.id,
          role: ride.driverId === currentUser.uid ? 'driver' : 'passenger',
          uid: currentUser.uid,
        }).catch(() => {});
      });

      const { expired: expiredNotifs } = partitionNotificationsByRetention(
        fbNotifications,
        retentionNowMs
      );
      expiredNotifs.forEach((notif) => {
        if (purgedNotifIdsRef.current.has(notif.id)) return;
        purgedNotifIdsRef.current.add(notif.id);
        deleteExpiredNotificationRecord(notif.id).catch(() => {});
      });

      const driverScheduledTrips = fbScheduledTrips.filter(
        (t) => t.driverId === currentUser.uid && !purgedScheduledTripIdsRef.current.has(t.id)
      );
      if (driverScheduledTrips.length > 0) {
        const scheduledPartition = partitionScheduledDataFor24hCleanup({
          trips: driverScheduledTrips,
          bookings: fbDriverScheduledBookings,
          chats: fbScheduledChats,
          messages: [],
          nowMs: retentionNowMs,
        });
        if (scheduledPartition.tripsToDelete.length > 0) {
          scheduledPartition.tripsToDelete.forEach((t) =>
            purgedScheduledTripIdsRef.current.add(t.id)
          );
          purgeExpiredScheduledTripsForDriver({
            driverId: currentUser.uid,
            trips: driverScheduledTrips,
            bookings: fbDriverScheduledBookings,
            chats: fbScheduledChats,
            nowMs: retentionNowMs,
          })
            .then((deletedIds) => {
              const deletedSet = new Set(deletedIds);
              scheduledPartition.tripsToDelete.forEach((t) => {
                if (!deletedSet.has(t.id)) {
                  purgedScheduledTripIdsRef.current.delete(t.id);
                }
              });
            })
            .catch(() => {
              scheduledPartition.tripsToDelete.forEach((t) =>
                purgedScheduledTripIdsRef.current.delete(t.id)
              );
            });
        }
      }

      if (isFirebaseAdmin) {
        const adminScheduledTrips = fbScheduledTrips.filter(
          (t) => t.driverId !== currentUser.uid && !purgedScheduledTripIdsRef.current.has(t.id)
        );
        if (adminScheduledTrips.length > 0) {
          const adminPartition = partitionScheduledDataFor24hCleanup({
            trips: adminScheduledTrips,
            bookings: [],
            chats: [],
            messages: [],
            nowMs: retentionNowMs,
          });
          if (adminPartition.tripsToDelete.length > 0) {
            adminPartition.tripsToDelete.forEach((t) =>
              purgedScheduledTripIdsRef.current.add(t.id)
            );
            purgeExpiredScheduledTripsForAdmin({
              trips: adminScheduledTrips,
              nowMs: retentionNowMs,
            })
              .then((deletedIds) => {
                const deletedSet = new Set(deletedIds);
                adminPartition.tripsToDelete.forEach((t) => {
                  if (!deletedSet.has(t.id)) {
                    purgedScheduledTripIdsRef.current.delete(t.id);
                  }
                });
              })
              .catch(() => {
                adminPartition.tripsToDelete.forEach((t) =>
                  purgedScheduledTripIdsRef.current.delete(t.id)
                );
              });
          }
        }
      }
    }
  }, [
    envMode,
    currentUser,
    isFirebaseAdmin,
    sandbox.rides,
    sandbox.notifications,
    sandbox.scheduledTrips,
    sandbox.scheduledTripBookings,
    sandbox.scheduledTripChats,
    sandbox.scheduledTripMessages,
    fbPassengerRides,
    fbDriverRides,
    fbNotifications,
    fbScheduledTrips,
    fbDriverScheduledBookings,
    fbScheduledChats,
    retentionNowMs,
  ]);

  // Automatically close reservations and transition due scheduled trips to `in_progress`
  // at departure time (America/Fortaleza), preserving confirmed bookings and digital tickets.
  // Also repairs any legacy `expired` trips' historyExpiresAt values cleanly.
  useEffect(() => {
    const nowMs = Date.now();
    if (envMode === 'sandbox') {
      const dueTripIds = new Set<string>();
      const legacyRepairExpiryMap = new Map<string, string>();

      sandbox.scheduledTrips.forEach((t) => {
        if (t.status !== 'in_progress' && isScheduledTripDepartureReached(t, nowMs)) {
          dueTripIds.add(t.id);
        }
        if (isScheduledTripHistoryStaleRepairNeeded(t)) {
          legacyRepairExpiryMap.set(
            t.id,
            new Date(computeTripExpirationHistoryMs(t.departureTimestamp, nowMs)).toISOString()
          );
        }
      });

      if (dueTripIds.size > 0 || legacyRepairExpiryMap.size > 0) {
        const nowIso = new Date(nowMs).toISOString();
        setSandbox((prev) => {
          const existingNotifIds = new Set(prev.notifications.map((n) => n.id));
          const newNotifs: AppNotification[] = [];

          const nextTrips = prev.scheduledTrips.map((t) => {
            if (dueTripIds.has(t.id) && t.status !== 'in_progress') {
              const shouldEmitNotifs = !t.autoStartPushSentAt;
              if (shouldEmitNotifs) {
                const drvNotifId = `notif_autostart_${t.id}_${t.driverId}`;
                if (!existingNotifIds.has(drvNotifId)) {
                  existingNotifIds.add(drvNotifId);
                  newNotifs.push({
                    id: drvNotifId,
                    userId: t.driverId,
                    title: 'Viagem agendada em andamento',
                    body: `${t.originCity} → ${t.destinationCity} (${t.departureTime}) atingiu o horário de saída. Reservas encerradas automaticamente.`,
                    type: 'scheduled_trip_started',
                    scheduledTripId: t.id,
                    read: false,
                    createdAt: nowIso,
                    expiresAt: computeNotificationExpiresAtIso(),
                  });
                }

                prev.scheduledTripBookings
                  .filter((b) => b.tripId === t.id && b.status === 'confirmed')
                  .forEach((b) => {
                    const paxNotifId = `notif_autostart_${t.id}_${b.passengerId}`;
                    if (!existingNotifIds.has(paxNotifId)) {
                      existingNotifIds.add(paxNotifId);
                      newNotifs.push({
                        id: paxNotifId,
                        userId: b.passengerId,
                        title: 'Viagem agendada entrou em andamento',
                        body: `${t.originCity} → ${t.destinationCity} (${t.departureTime}) entrou em andamento. Sua passagem digital continua disponível.`,
                        type: 'scheduled_trip_started',
                        scheduledTripId: t.id,
                        scheduledBookingId: b.id,
                        read: false,
                        createdAt: nowIso,
                        expiresAt: computeNotificationExpiresAtIso(),
                      });
                    }
                  });
              }

              return {
                ...t,
                status: 'in_progress' as const,
                reservationsClosed: true,
                bookingsClosedAt: t.bookingsClosedAt || nowIso,
                autoStartedAt: t.autoStartedAt || nowIso,
                startedAt: t.startedAt || nowIso,
                autoStartPushSentAt: t.autoStartPushSentAt || nowIso,
                ttlDeleteAt: undefined,
                updatedAt: nowIso,
              };
            }

            const repairIso = legacyRepairExpiryMap.get(t.id);
            if (repairIso) {
              return {
                ...t,
                historyExpiresAt: repairIso,
                ttlDeleteAt: repairIso,
                updatedAt: nowIso,
              };
            }

            return t;
          });

          return {
            ...prev,
            scheduledTrips: nextTrips,
            notifications:
              newNotifs.length > 0 ? [...newNotifs, ...prev.notifications] : prev.notifications,
          };
        });
      }
      return;
    }

    if (envMode === 'firebase' && currentUser) {
      if (nowMs - lastServerReconcileAtRef.current >= 60_000) {
        lastServerReconcileAtRef.current = nowMs;
        void triggerServerScheduledReconcile();
      }

      fbScheduledTrips
        .filter((t) => {
          if (autoStartedScheduledTripIdsRef.current.has(t.id)) return false;
          if (t.status === 'in_progress') return false;
          if (!isScheduledTripDepartureReached(t, nowMs)) return false;
          const isOwnerOrAdmin = t.driverId === currentUser.uid || isFirebaseAdmin;
          const isBookedPassenger = fbPassengerScheduledBookings.some(
            (b) => b.tripId === t.id && b.status === 'confirmed'
          );
          return isOwnerOrAdmin || isBookedPassenger;
        })
        .forEach((trip) => {
          autoStartedScheduledTripIdsRef.current.add(trip.id);
          autoStartDueScheduledTripAtomic({ tripId: trip.id, nowMs })
            .then((res) => {
              if (!res.transitioned) {
                if (res.trip?.status !== 'in_progress') {
                  autoStartedScheduledTripIdsRef.current.delete(trip.id);
                }
                return;
              }
              if (
                !trip.autoStartPushSentAt &&
                (trip.driverId === currentUser.uid || isFirebaseAdmin)
              ) {
                const drvTitle = 'Viagem agendada em andamento';
                const drvBody = `${trip.originCity} → ${trip.destinationCity} (${trip.departureTime}) atingiu o horário de saída. Reservas encerradas automaticamente.`;
                createNotificationRecord({
                  userId: trip.driverId,
                  title: drvTitle,
                  body: drvBody,
                  type: 'scheduled_trip_started',
                  scheduledTripId: trip.id,
                }).catch(() => {});
                dispatchOneSignalPush({
                  eventType: 'scheduled_trip_started',
                  title: drvTitle,
                  body: drvBody,
                  externalUserIds: [trip.driverId],
                  tripId: trip.id,
                  userRole: 'driver',
                  idempotencyKey: `sch_autostart_${trip.id}_${trip.driverId}`,
                }).catch(() => {});

                const confirmed = fbDriverScheduledBookings.filter(
                  (b) => b.tripId === trip.id && b.status === 'confirmed'
                );
                confirmed.forEach((b) => {
                  const paxTitle = 'Viagem agendada entrou em andamento';
                  const paxBody = `${trip.originCity} → ${trip.destinationCity} (${trip.departureTime}) entrou em andamento. Sua passagem digital continua disponível.`;
                  createNotificationRecord({
                    userId: b.passengerId,
                    title: paxTitle,
                    body: paxBody,
                    type: 'scheduled_trip_started',
                    scheduledTripId: trip.id,
                    scheduledBookingId: b.id,
                  }).catch(() => {});
                  dispatchOneSignalPush({
                    eventType: 'scheduled_trip_started',
                    title: paxTitle,
                    body: paxBody,
                    externalUserIds: [b.passengerId],
                    tripId: trip.id,
                    bookingId: b.id,
                    userRole: 'passenger',
                    idempotencyKey: `sch_autostart_${trip.id}_${b.passengerId}`,
                  }).catch(() => {});
                });

                void markScheduledTripAutoStartPushSent(trip.id);
              }
            })
            .catch(() => {
              autoStartedScheduledTripIdsRef.current.delete(trip.id);
            });
        });

      // Legacy expired trips historyExpiresAt repair only
      fbScheduledTrips
        .filter((t) => {
          if (expiredScheduledTripIdsRef.current.has(t.id)) return false;
          const isOwnerOrAdmin = t.driverId === currentUser.uid || isFirebaseAdmin;
          return isOwnerOrAdmin && isScheduledTripHistoryStaleRepairNeeded(t);
        })
        .forEach((trip) => {
          expiredScheduledTripIdsRef.current.add(trip.id);
          expirePastScheduledTrip(trip, { isAdmin: isFirebaseAdmin })
            .then((ok) => {
              if (!ok) {
                expiredScheduledTripIdsRef.current.delete(trip.id);
              }
            })
            .catch(() => {
              expiredScheduledTripIdsRef.current.delete(trip.id);
            });
        });
    }
  }, [
    envMode,
    currentUser?.uid,
    isFirebaseAdmin,
    sandbox.scheduledTrips,
    fbScheduledTrips,
    fbPassengerScheduledBookings,
    fbDriverScheduledBookings,
    retentionNowMs,
  ]);

  // Automatically cancel unaccepted ride requests after 2 minutes (or configured timeout)
  useEffect(() => {
    const nowMs = Date.now();
    const timeoutSec = currentSettings.requestExpirationSeconds;
    const reason = formatNoDriverTimeoutReason(timeoutSec);
    const notifBodySuffix =
      timeoutSec === 120
        ? 'dentro de 2 minutos'
        : timeoutSec % 60 === 0
          ? `dentro de ${timeoutSec / 60} ${timeoutSec / 60 === 1 ? 'minuto' : 'minutos'}`
          : `dentro de ${timeoutSec} segundos`;

    if (envMode === 'sandbox') {
      const timedOutRides = findTimedOutUnacceptedRides(sandbox.rides, nowMs, timeoutSec);
      if (timedOutRides.length > 0) {
        const timedOutIds = new Set(timedOutRides.map((r) => r.id));
        const nowIso = new Date(nowMs).toISOString();
        setSandbox((prev) => {
          const stillOpen = prev.rides.filter(
            (r) =>
              timedOutIds.has(r.id) &&
              (r.status === 'requested' || r.status === 'searching_driver') &&
              !r.driverId
          );
          if (stillOpen.length === 0) return prev;
          const openIdSet = new Set(stillOpen.map((r) => r.id));
          const cancelNotifs: AppNotification[] = stillOpen.map((ride) => ({
            id: generateSafeId('notif'),
            userId: ride.passengerId,
            title: 'Solicitação cancelada automaticamente',
            body: `Nenhum motorista aceitou sua corrida para ${ride.destination.address} ${notifBodySuffix}.`,
            type: 'ride_cancelled',
            rideId: ride.id,
            read: false,
            createdAt: nowIso,
            expiresAt: computeNotificationExpiresAtIso(nowMs),
          }));
          return {
            ...prev,
            rides: prev.rides.map((r) =>
              openIdSet.has(r.id)
                ? {
                    ...r,
                    status: 'cancelled' as RideStatus,
                    cancelledBy: 'system' as const,
                    cancelReason: reason,
                    cancelledAt: nowIso,
                    historyExpiresAt: computeRideHistoryExpiresAtIso(nowMs),
                  }
                : r
            ),
            rideMessages: prev.rideMessages.filter((m) => !openIdSet.has(m.rideId)),
            notifications: [...cancelNotifs, ...prev.notifications],
          };
        });
      }

      const timedOutIds = new Set(timedOutRides.map((r) => r.id));
      const nextDelayMs = getNextTimeoutDelayMs(
        sandbox.rides.filter((r) => !timedOutIds.has(r.id)),
        nowMs,
        timeoutSec
      );
      if (nextDelayMs !== null) {
        const timer = window.setTimeout(() => {
          setTimeoutCheckTick((t) => t + 1);
        }, Math.max(50, nextDelayMs + 50));
        return () => window.clearTimeout(timer);
      }
      return;
    }

    if (envMode === 'firebase' && currentUser) {
      const canGlobalAutoCancel = Boolean(
        (fbProfile?.role === 'admin' || fbAuthUser?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()) &&
          fbAuthUser?.emailVerified
      );
      const rawPool = canGlobalAutoCancel
        ? fbAdminRides
        : fbPassengerRides.filter((r) => r.passengerId === currentUser.uid);
      const pool = rawPool.filter((r) => !autoCancelledRideIdsRef.current.has(r.id));
      const timedOutRides = findTimedOutUnacceptedRides(pool, nowMs, timeoutSec);

      timedOutRides.forEach((ride) => {
        if (autoCancelledRideIdsRef.current.has(ride.id)) return;
        autoCancelledRideIdsRef.current.add(ride.id);
        cancelRideRequest({
          rideId: ride.id,
          cancelledBy: 'system',
          reason,
        })
          .then(() => {
            const notifTitle = 'Solicitação cancelada automaticamente';
            const notifBody = `Nenhum motorista aceitou sua corrida para ${ride.destination.address} ${notifBodySuffix}.`;
            createNotificationRecord({
              userId: ride.passengerId,
              title: notifTitle,
              body: notifBody,
              type: 'ride_cancelled',
              rideId: ride.id,
            }).catch(() => {});
            dispatchOneSignalPush({
              eventType: 'ride_cancelled',
              title: notifTitle,
              body: notifBody,
              externalUserIds: [ride.passengerId],
              rideId: ride.id,
              userRole: 'passenger',
            }).catch(() => {});
          })
          .catch((err) => {
            if (!isPermissionDeniedError(err) && !isRideUnavailableOrTerminalError(err)) {
              autoCancelledRideIdsRef.current.delete(ride.id);
            }
          });
      });

      const timedOutIds = new Set(timedOutRides.map((r) => r.id));
      const nextDelayMs = getNextTimeoutDelayMs(
        pool.filter((r) => !timedOutIds.has(r.id)),
        nowMs,
        timeoutSec
      );
      if (nextDelayMs !== null) {
        const timer = window.setTimeout(() => {
          setTimeoutCheckTick((t) => t + 1);
        }, Math.max(50, nextDelayMs + 50));
        return () => window.clearTimeout(timer);
      }
    }
  }, [
    envMode,
    currentUser?.uid,
    fbProfile?.role,
    fbAuthUser?.email,
    fbAuthUser?.emailVerified,
    sandbox.rides,
    fbPassengerRides,
    fbAdminRides,
    currentSettings.requestExpirationSeconds,
    timeoutCheckTick,
  ]);

  // Show real-time browser notification + in-app Push toast whenever a new unread notification arrives
  const activeUserNotifications = useMemo(() => {
    if (!currentUser) return [];
    const rawList =
      envMode === 'sandbox'
        ? sandbox.notifications.filter((n) => n.userId === currentUser.uid)
        : fbNotifications;
    return partitionNotificationsByRetention(rawList, retentionNowMs).kept;
  }, [envMode, currentUser, sandbox.notifications, fbNotifications, retentionNowMs]);

  useEffect(() => {
    if (!currentUser) return;
    if (seenNotifIdsRef.current === null) {
      seenNotifIdsRef.current = new Set(activeUserNotifications.map((n) => n.id));
      return;
    }
    const newlyArrived = activeUserNotifications.find(
      (n) => !n.read && !seenNotifIdsRef.current!.has(n.id)
    );
    activeUserNotifications.forEach((n) => seenNotifIdsRef.current!.add(n.id));
    if (newlyArrived) {
      const notifDeepLink = buildPushDeepLinkFromNotification(newlyArrived, activeRole);
      setPushToast({
        title: newlyArrived.title,
        body: newlyArrived.body,
        deepLink: notifDeepLink,
      });
      showBrowserPushNotification(newlyArrived.title, newlyArrived.body);
      const timer = window.setTimeout(() => setPushToast(null), 5500);
      return () => window.clearTimeout(timer);
    }
  }, [currentUser, activeUserNotifications, activeRole]);

  // --- Unified Action Handlers (Firebase Production vs. Isolated Sandbox) ---
  const handleEnterSandbox = (role: UserRole) => {
    setSandboxRole(role);
    setSandboxAdminSession(role === 'admin');
    setEnvMode('sandbox');
  };

  const handleAdminSwitchMode = (nextRole: UserRole) => {
    if (!canSwitchMode) return;
    if (envMode === 'sandbox') {
      setSandboxRole(nextRole);
    } else {
      setAdminViewMode(nextRole);
    }
  };

  const handleLogout = async () => {
    clearOneSignalUser();
    setMedianKeepScreenOn(false);
    stopMedianBackgroundLocation();
    if (envMode === 'firebase' && currentUser?.uid && currentUser.role === 'driver') {
      await clearActiveDriverPresence(currentUser.uid).catch(() => {});
    }
    clearSensitiveLocalCaches();
    clearRoutingInMemoryCaches();
    hydratedUidRef.current = null;
    seenNotifIdsRef.current = null;
    syncedFinanceSigRef.current = '';
    recoveredFinanceRideIdsRef.current.clear();
    setFbPassengerRides([]);
    setFbDriverRides([]);
    setFbOpenRides([]);
    setFbDriverVehicles([]);
    setFbNotifications([]);
    setFbPushTokens([]);
    setFbOnlineDrivers([]);
    setFbRideChatMessages([]);
    setFbPassengerRatingSummary(null);
    setFbPassengerReceivedRatings([]);
    setFbDriverRatingSummary(null);
    setFbDriverReceivedRatings([]);
    setFbDriverCommissions([]);
    setFbDriverCommissionsLoaded(false);
    setFbDriverStatements([]);
    setFbAdminUsers([]);
    setFbAdminDrivers([]);
    setFbAdminVehicles([]);
    setFbAdminRides([]);
    setFbAdminRatings([]);
    setFbAdminReports([]);
    setFbAdminAuditLogs([]);
    setFbAdminLiveTrackings([]);
    setFbAdminCommissions([]);
    setFbAdminStatements([]);
    setFbLiveTracking(null);
    setFbScheduledTrips([]);
    setFbPassengerScheduledBookings([]);
    setFbDriverScheduledBookings([]);
    setFbScheduledChats([]);
    setFbScheduledChatMessages([]);
    setActiveScheduledChatId(null);
    setFbPassengerRidesLoaded(false);
    setFbDriverRidesLoaded(false);
    setFbOpenRidesLoaded(false);
    setFbAdminRidesLoaded(false);
    setFbScheduledTripsLoaded(false);
    setFbPassengerScheduledBookingsLoaded(false);
    setFbDriverScheduledBookingsLoaded(false);
    setFbScheduledChatsLoaded(false);
    clearPendingDeepLink();
    setPendingDeepLink(null);
    expiredScheduledTripIdsRef.current.clear();
    setAdminViewMode('admin');
    setSandboxAdminSession(false);
    if (envMode === 'firebase') {
      await logoutFirebase();
    }
    setEnvMode(null);
  };

  const handleCompleteProfile = async (data: {
    name: string;
    phone: string;
    role: 'passenger' | 'driver';
    vehicle?: Omit<Vehicle, 'id' | 'driverId'>;
  }) => {
    if (!fbAuthUser) return;
    await createUserProfileDoc({
      uid: fbAuthUser.uid,
      name: data.name,
      email: fbAuthUser.email || '',
      phone: data.phone,
      role: data.role,
      photoURL: fbAuthUser.photoURL || '',
    });
    if (data.role === 'driver' && data.vehicle) {
      await saveDriverAndVehicle({
        uid: fbAuthUser.uid,
        name: data.name,
        photoURL: fbAuthUser.photoURL || '',
        vehicle: data.vehicle,
      });
    }
    const fresh = await fetchUserProfile(fbAuthUser.uid);
    if (data.role === 'driver') {
      const freshDriver = await fetchDriverProfile(fbAuthUser.uid).catch(() => null);
      setFbDriverProfile(freshDriver);
      setFbDriverProfileChecked(true);
    } else {
      setFbDriverProfile(null);
      setFbDriverProfileChecked(true);
    }
    setFbProfile(fresh);
    setFbProfileChecked(true);
  };

  const handleRequestRide = async (params: {
    origin: GeoPointData;
    destination: GeoPointData;
    distanceKm: number;
    passengerCount?: number;
    vehicleType?: VehicleCategory;
    estimatedPrice: number;
    paymentMethod: PaymentMethod;
  }) => {
    if (!currentUser || isUserCurrentlyRestricted(currentUser)) return;
    const vehicleType: VehicleCategory = params.vehicleType === 'moto' ? 'moto' : 'car';
    const safePassengerCount =
      vehicleType === 'moto'
        ? 1
        : Math.max(1, Math.min(6, Math.round(params.passengerCount ?? 1)));
    const categoryLabel = vehicleType === 'moto' ? 'Moto' : 'Carro';
    const paxLabel =
      safePassengerCount > 1
        ? ` (${categoryLabel} · ${safePassengerCount} pessoas)`
        : ` (${categoryLabel})`;

    if (envMode === 'sandbox') {
      const rideId = generateSafeId('ride');
      const nowIso = new Date().toISOString();
      const passengerSummary = sandbox.userRatings.find((u) => u.uid === currentUser.uid);
      const newRide: Ride = {
        id: rideId,
        passengerId: currentUser.uid,
        passengerName: currentUser.name,
        passengerRatingAverage: passengerSummary?.averageRating,
        passengerRatingCount: passengerSummary?.totalRatings,
        vehicleType,
        origin: params.origin,
        destination: params.destination,
        distanceKm: params.distanceKm,
        passengerCount: safePassengerCount,
        estimatedPrice: params.estimatedPrice,
        paymentMethod: params.paymentMethod,
        paymentStatus: 'pending',
        status: 'searching_driver',
        declinedBy: [],
        expiresAt: Date.now() + sandbox.settings.requestExpirationSeconds * 1000,
        rated: false,
        passengerRated: false,
        driverRated: false,
        createdAt: nowIso,
      };
      const approvedOnlineDriverIds = sandbox.drivers
        .filter((d) => d.approvalStatus === 'approved' && d.online)
        .map((d) => d.uid);
      const notifTargets =
        approvedOnlineDriverIds.length > 0
          ? approvedOnlineDriverIds
          : [sandbox.drivers[0].uid];
      const driverNotifs: AppNotification[] = notifTargets.map((uid) => ({
        id: generateSafeId('notif'),
        userId: uid,
        title: `Nova solicitação de ${categoryLabel}`,
        body: `${currentUser.name} solicitou corrida${paxLabel} para ${params.destination.address}.`,
        type: 'ride_requested',
        rideId,
        read: false,
        createdAt: nowIso,
        expiresAt: computeNotificationExpiresAtIso(),
      }));
      setSandbox((prev) => ({
        ...prev,
        rides: [newRide, ...prev.rides],
        notifications: [...driverNotifs, ...prev.notifications],
      }));
      return;
    }

    const summary =
      fbPassengerRatingSummary || (await fetchUserRatingSummary(currentUser.uid));

    const newRideId = await createRideRequest({
      passengerId: currentUser.uid,
      passengerName: currentUser.name,
      passengerRatingAverage: summary?.averageRating,
      passengerRatingCount: summary?.totalRatings,
      origin: params.origin,
      destination: params.destination,
      distanceKm: params.distanceKm,
      passengerCount: safePassengerCount,
      vehicleType,
      estimatedPrice: params.estimatedPrice,
      paymentMethod: params.paymentMethod,
      expirationSeconds: fbSettings.requestExpirationSeconds,
    });
    const matchingOnlineDriverIds = fbOnlineDrivers
      .filter((d) => d.online && d.available && (d.vehicleType || 'car') === vehicleType)
      .map((d) => d.uid);

    dispatchOneSignalPush({
      eventType: 'ride_requested',
      title: `Nova solicitação de ${categoryLabel}`,
      body: `${currentUser.name} pediu corrida${paxLabel} para ${params.destination.address}.`,
      ...(matchingOnlineDriverIds.length > 0
        ? { externalUserIds: matchingOnlineDriverIds }
        : { targetAudience: 'online_drivers' as const }),
      rideId: newRideId,
      userRole: 'driver',
    }).catch(() => {});
  };

  const handleAcceptRide = async (
    rideId: string,
    location?: { lat: number; lng: number }
  ): Promise<{ accepted: boolean; reason?: string }> => {
    if (!currentUser || !currentVehicle) {
      return { accepted: false, reason: 'Veículo não cadastrado.' };
    }
    if (!canDriverOperate(currentDriver, currentUser)) {
      return {
        accepted: false,
        reason: 'Seu cadastro de motorista ainda não foi aprovado ou está restrito.',
      };
    }

    const driverPixKey = sanitizePixKey(currentDriver.pixKey || '');
    const vehicleType: VehicleCategory =
      currentVehicle.vehicleType === 'moto' ? 'moto' : 'car';
    const safeLocation = sanitizeDriverCoordinates(location);

    if (envMode === 'sandbox') {
      const target = sandbox.rides.find((r) => r.id === rideId);
      if (
        !target ||
        (target.status !== 'searching_driver' && target.status !== 'requested') ||
        target.driverId
      ) {
        return {
          accepted: false,
          reason: 'Esta corrida já foi aceita por outro motorista ou não está mais disponível.',
        };
      }
      if (!doesRideMatchDriverVehicle(target.vehicleType, currentVehicle.vehicleType)) {
        return {
          accepted: false,
          reason: 'Esta corrida pertence a outra modalidade de veículo.',
        };
      }
      if (target.expiresAt && Date.now() >= target.expiresAt) {
        const nowIso = new Date().toISOString();
        setSandbox((prev) => ({
          ...prev,
          rides: prev.rides.map((r) =>
            r.id === rideId && (r.status === 'searching_driver' || r.status === 'requested') && !r.driverId
              ? {
                  ...r,
                  status: 'cancelled' as RideStatus,
                  cancelledBy: 'system' as const,
                  cancelReason: formatNoDriverTimeoutReason(
                    prev.settings.requestExpirationSeconds
                  ),
                  cancelledAt: nowIso,
                  historyExpiresAt: computeRideHistoryExpiresAtIso(),
                }
              : r
          ),
        }));
        return {
          accepted: false,
          reason: 'Solicitação cancelada automaticamente por falta de motorista dentro do tempo limite.',
        };
      }

      const nowIso = new Date().toISOString();
      setSandbox((prev) => {
        const currentTarget = prev.rides.find((r) => r.id === rideId);
        if (
          !currentTarget ||
          (currentTarget.status !== 'searching_driver' && currentTarget.status !== 'requested') ||
          currentTarget.driverId
        ) {
          return prev;
        }
        const updatedRides = prev.rides.map((r) =>
          r.id === rideId
            ? {
                ...r,
                driverId: currentUser.uid,
                driverName: currentUser.name,
                driverPhone: currentUser.phone,
                driverPixKey: shouldExposeDriverPixKeyOnRide(r.paymentMethod)
                  ? driverPixKey
                  : undefined,
                driverRating: resolvedDriverAcceptRating,
                vehicleInfo: {
                  vehicleType,
                  brand: currentVehicle.brand,
                  model: currentVehicle.model,
                  color: currentVehicle.color,
                  plate: currentVehicle.plate,
                  year: currentVehicle.year,
                },
                driverLocation: safeLocation || { lat: r.origin.lat, lng: r.origin.lng },
                status: 'accepted' as RideStatus,
                acceptedAt: nowIso,
              }
            : r
        );
        const passengerNotif: AppNotification = {
          id: generateSafeId('notif'),
          userId: currentTarget.passengerId,
          title: 'Motorista aceitou a corrida',
          body: `${currentUser.name} (${currentVehicle.brand} ${currentVehicle.model} · ${currentVehicle.plate}) aceitou sua corrida.`,
          type: 'ride_accepted',
          rideId,
          read: false,
          createdAt: nowIso,
          expiresAt: computeNotificationExpiresAtIso(),
        };
        return {
          ...prev,
          rides: updatedRides,
          notifications: [passengerNotif, ...prev.notifications],
        };
      });
      return { accepted: true };
    }

    const fbTarget =
      fbOpenRides.find((r) => r.id === rideId) ||
      fbAdminRides.find((r) => r.id === rideId);

    const res = await acceptRideAtomic({
      rideId,
      driverId: currentUser.uid,
      driverName: currentUser.name,
      driverPhone: currentUser.phone,
      driverPhotoURL: currentUser.photoURL,
      driverPixKey:
        fbTarget && !shouldExposeDriverPixKeyOnRide(fbTarget.paymentMethod)
          ? ''
          : driverPixKey,
      driverRating: resolvedDriverAcceptRating,
      vehicle: currentVehicle,
      driverLocation: safeLocation,
    });
    if (res.accepted) {
      const target =
        fbOpenRides.find((r) => r.id === rideId) ||
        fbAdminRides.find((r) => r.id === rideId);
      if (target) {
        createNotificationRecord({
          userId: target.passengerId,
          title: 'Motorista aceitou a corrida',
          body: `${currentUser.name} aceitou sua solicitação.`,
          type: 'ride_accepted',
          rideId,
        }).catch(() => {});
        dispatchOneSignalPush({
          eventType: 'ride_accepted',
          title: 'Motorista aceitou a corrida',
          body: `${currentUser.name} (${currentVehicle.brand} ${currentVehicle.model} · ${currentVehicle.plate}) está indo até você.`,
          externalUserIds: [target.passengerId],
          rideId,
          userRole: 'passenger',
        }).catch(() => {});
      }
    }
    return res;
  };

  const handleDeclineRide = async (rideId: string) => {
    if (!currentUser) return;
    if (envMode === 'sandbox') {
      setSandbox((prev) => ({
        ...prev,
        rides: prev.rides.map((r) =>
          r.id === rideId
            ? {
                ...r,
                declinedBy: r.declinedBy?.includes(currentUser.uid)
                  ? r.declinedBy
                  : [...(r.declinedBy || []), currentUser.uid],
              }
            : r
        ),
      }));
      return;
    }
    await declineRideRequest(rideId, currentUser.uid);
  };

  const handleSyncApproachTracking = async (params: {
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
  }) => {
    const {
      ride,
      driverLocation,
      accuracyMeters,
      speedMps = null,
      heading = null,
      nextStatus,
      triggerProximityPush,
      triggerArrivalPush,
      triggerDestinationProximityPush = false,
      distanceToPickupMeters,
      distanceToDestMeters,
      etaMinutes = null,
      etaDistanceKm = null,
      etaUnavailable = false,
      etaUpdatedAt,
      updatesCount = 1,
      skippedStaticCount = 0,
      skippedLowAccuracyCount = 0,
      gpsFailuresCount = 0,
      intervalSumMs = 0,
      intervalCount = 0,
      consecutiveArrivalReadings = 0,
      trackingMetrics,
    } = params;

    const proxEventKey = `prox_${ride.id}`;
    const arrEventKey = `arr_${ride.id}`;
    const destProxEventKey = `dest_prox_${ride.id}`;

    const shouldNotifyProximity =
      triggerProximityPush &&
      !ride.proximityNotifiedAt &&
      !sentApproachEventsRef.current.has(proxEventKey);
    const shouldNotifyArrived =
      triggerArrivalPush &&
      !ride.arrivedNotifiedAt &&
      !sentApproachEventsRef.current.has(arrEventKey);
    const shouldNotifyDestinationProximity =
      triggerDestinationProximityPush &&
      ride.status === 'in_progress' &&
      !sentApproachEventsRef.current.has(destProxEventKey);

    if (shouldNotifyProximity) sentApproachEventsRef.current.add(proxEventKey);
    if (shouldNotifyArrived) sentApproachEventsRef.current.add(arrEventKey);
    if (shouldNotifyDestinationProximity) sentApproachEventsRef.current.add(destProxEventKey);

    const effectiveStatus = nextStatus || ride.status;
    const isMilestoneRideWrite = Boolean(
      nextStatus || shouldNotifyProximity || shouldNotifyArrived || !ride.driverLocation
    );

    if (envMode === 'sandbox') {
      const nowIso = new Date().toISOString();
      setSandbox((prev) => {
        const prevLt = prev.liveTrackings[ride.id];
        const prevSentCount = prevLt?.notificationsSentCount ?? (ride.acceptedAt ? 1 : 0);
        const notificationsSentCount =
          prevSentCount +
          (shouldNotifyProximity ? 1 : 0) +
          (shouldNotifyArrived ? 1 : 0) +
          (shouldNotifyDestinationProximity ? 1 : 0);

        const nextLiveTracking: RideLiveTracking = {
          rideId: ride.id,
          passengerId: ride.passengerId,
          driverId: ride.driverId || currentUser?.uid || '',
          lat: driverLocation.lat,
          lng: driverLocation.lng,
          accuracyMeters: Math.max(0, Math.round(accuracyMeters)),
          speedMps,
          heading,
          status: effectiveStatus,
          trackingActive: true,
          distanceToPickupMeters,
          distanceToDestMeters,
          etaMinutes,
          etaDistanceKm,
          etaUnavailable,
          etaUpdatedAt,
          updatesCount,
          skippedStaticCount,
          skippedLowAccuracyCount,
          gpsFailuresCount,
          intervalSumMs,
          intervalCount,
          notificationsSentCount,
          consecutiveArrivalReadings,
          updatedAt: nowIso,
          expiresAt: computeRideHistoryExpiresAtIso(),
        };

        const extraNotifs: AppNotification[] = [];
        if (shouldNotifyProximity) {
          extraNotifs.push({
            id: generateSafeId('notif'),
            userId: ride.passengerId,
            title: PROXIMITY_PUSH_TITLE,
            body: PROXIMITY_PUSH_BODY,
            type: 'driver_nearby',
            rideId: ride.id,
            read: false,
            createdAt: nowIso,
            expiresAt: computeNotificationExpiresAtIso(),
          });
        }
        if (shouldNotifyArrived) {
          extraNotifs.push({
            id: generateSafeId('notif'),
            userId: ride.passengerId,
            title: ARRIVED_PUSH_TITLE,
            body: ARRIVED_PUSH_BODY,
            type: 'driver_arrived',
            rideId: ride.id,
            read: false,
            createdAt: nowIso,
            expiresAt: computeNotificationExpiresAtIso(),
          });
        }
        if (shouldNotifyDestinationProximity) {
          extraNotifs.push({
            id: generateSafeId('notif'),
            userId: ride.passengerId,
            title: 'Chegando ao destino',
            body: `O motorista está a menos de 1,5 km de ${ride.destination.address}. Acompanhamento reativado.`,
            type: 'driver_nearby',
            rideId: ride.id,
            read: false,
            createdAt: nowIso,
            expiresAt: computeNotificationExpiresAtIso(),
          });
        }

        return {
          ...prev,
          liveTrackings: {
            ...prev.liveTrackings,
            [ride.id]: nextLiveTracking,
          },
          rides: isMilestoneRideWrite
            ? prev.rides.map((r) =>
                r.id === ride.id
                  ? {
                      ...r,
                      driverLocation,
                      driverLocationUpdatedAt: nowIso,
                      lastDriverGpsAccuracyMeters: Math.max(0, Math.round(accuracyMeters)),
                      status: nextStatus || r.status,
                      proximityNotifiedAt: shouldNotifyProximity
                        ? nowIso
                        : r.proximityNotifiedAt,
                      arrivedNotifiedAt: shouldNotifyArrived ? nowIso : r.arrivedNotifiedAt,
                      trackingMetrics: trackingMetrics || r.trackingMetrics,
                    }
                  : r
              )
            : prev.rides,
          notifications:
            extraNotifs.length > 0
              ? [...extraNotifs, ...prev.notifications]
              : prev.notifications,
        };
      });
      return;
    }

    const baseNotifCount = fbLiveTracking?.rideId === ride.id
      ? fbLiveTracking.notificationsSentCount
      : ride.acceptedAt
        ? 1
        : 0;
    const notificationsSentCount =
      baseNotifCount + (shouldNotifyProximity ? 1 : 0) + (shouldNotifyArrived ? 1 : 0);

    // 5.2 Single mutable document update in rideTracking/{rideId}
    await upsertRideLiveTracking({
      rideId: ride.id,
      passengerId: ride.passengerId,
      driverId: ride.driverId || currentUser?.uid || '',
      lat: driverLocation.lat,
      lng: driverLocation.lng,
      accuracyMeters,
      speedMps,
      heading,
      status: effectiveStatus,
      trackingActive: true,
      distanceToPickupMeters,
      distanceToDestMeters,
      etaMinutes,
      etaDistanceKm,
      etaUnavailable,
      etaUpdatedAt,
      updatesCount,
      skippedStaticCount,
      skippedLowAccuracyCount,
      gpsFailuresCount,
      intervalSumMs,
      intervalCount,
      notificationsSentCount,
      consecutiveArrivalReadings,
    }).catch(() => {});

    // Only write to rides/{rideId} when a milestone status/push transition occurs
    if (isMilestoneRideWrite) {
      await updateDriverApproachTracking({
        rideId: ride.id,
        driverLocation,
        accuracyMeters,
        nextStatus,
        markProximityNotified: shouldNotifyProximity,
        markArrivedNotified: shouldNotifyArrived,
        trackingMetrics,
      });
    }

    // 5.6 OneSignal push ONLY on important milestones (driver_nearby / driver_arrived)
    if (shouldNotifyProximity) {
      createNotificationRecord({
        userId: ride.passengerId,
        title: PROXIMITY_PUSH_TITLE,
        body: PROXIMITY_PUSH_BODY,
        type: 'driver_nearby',
        rideId: ride.id,
      }).catch(() => {});
      dispatchOneSignalPush({
        eventType: 'driver_nearby',
        title: PROXIMITY_PUSH_TITLE,
        body: PROXIMITY_PUSH_BODY,
        externalUserIds: [ride.passengerId],
        rideId: ride.id,
        userRole: 'passenger',
        idempotencyKey: `proximity-${ride.id}`,
      }).catch(() => {});
    }

    if (shouldNotifyArrived) {
      createNotificationRecord({
        userId: ride.passengerId,
        title: ARRIVED_PUSH_TITLE,
        body: ARRIVED_PUSH_BODY,
        type: 'driver_arrived',
        rideId: ride.id,
      }).catch(() => {});
      dispatchOneSignalPush({
        eventType: 'driver_arrived',
        title: ARRIVED_PUSH_TITLE,
        body: ARRIVED_PUSH_BODY,
        externalUserIds: [ride.passengerId],
        rideId: ride.id,
        userRole: 'passenger',
        idempotencyKey: `arrived-${ride.id}`,
      }).catch(() => {});
    }

    if (shouldNotifyDestinationProximity) {
      const destTitle = 'Chegando ao destino';
      const destBody = `Você está próximo do destino (${ride.destination.address}).`;
      createNotificationRecord({
        userId: ride.passengerId,
        title: destTitle,
        body: destBody,
        type: 'driver_nearby',
        rideId: ride.id,
      }).catch(() => {});
      dispatchOneSignalPush({
        eventType: 'driver_nearby',
        title: destTitle,
        body: destBody,
        externalUserIds: [ride.passengerId],
        rideId: ride.id,
        userRole: 'passenger',
        idempotencyKey: `dest-nearby-${ride.id}`,
      }).catch(() => {});
    }
  };

  const buildFinalTrackingMetrics = (
    ride: Ride,
    liveTracking: RideLiveTracking | null | undefined,
    extraNotifications = 0
  ): RideTrackingMetrics | undefined => {
    const source = liveTracking && liveTracking.rideId === ride.id ? liveTracking : null;
    if (!source) return sanitizeTrackingMetrics(ride.trackingMetrics);
    const notificationsSentCount = source.notificationsSentCount + extraNotifications;
    const avgIntervalSeconds =
      source.intervalCount > 0
        ? Number((source.intervalSumMs / source.intervalCount / 1000).toFixed(1))
        : 0;
    return sanitizeTrackingMetrics({
      updatesCount: source.updatesCount,
      skippedCount: source.skippedStaticCount + source.skippedLowAccuracyCount,
      skippedStaticCount: source.skippedStaticCount,
      skippedLowAccuracyCount: source.skippedLowAccuracyCount,
      gpsFailuresCount: source.gpsFailuresCount,
      notificationsSentCount,
      avgIntervalSeconds,
      estimatedWrites: source.updatesCount + notificationsSentCount + 1,
      estimatedReads: source.updatesCount + 2,
    });
  };

  const handleAdvanceRideStatus = async (
    ride: Ride,
    nextStatus: RideStatus,
    location?: { lat: number; lng: number }
  ) => {
    if (!canTransitionRideStatus(ride.status, nextStatus)) return;
    const milestonePushType =
      nextStatus === 'completed'
        ? ('ride_completed' as const)
        : nextStatus === 'in_progress'
          ? ('ride_started' as const)
          : nextStatus === 'driver_arrived'
            ? ('driver_arrived' as const)
            : nextStatus === 'driver_nearby'
              ? ('driver_nearby' as const)
              : null;

    if (envMode === 'sandbox') {
      const nowIso = new Date().toISOString();
      setSandbox((prev) => {
        const currentLt = prev.liveTrackings[ride.id];
        const finalMetrics = buildFinalTrackingMetrics(
          ride,
          currentLt,
          milestonePushType ? 1 : 0
        );
        const updatedRides = prev.rides.map((r) => {
          if (r.id !== ride.id) return r;
          return {
            ...r,
            status: nextStatus,
            driverLocation: location || r.driverLocation,
            driverLocationUpdatedAt: location ? nowIso : r.driverLocationUpdatedAt,
            startedAt: nextStatus === 'in_progress' ? nowIso : r.startedAt,
            completedAt: nextStatus === 'completed' ? nowIso : r.completedAt,
            historyExpiresAt:
              nextStatus === 'completed'
                ? computeRideHistoryExpiresAtIso()
                : r.historyExpiresAt,
            finalPrice: nextStatus === 'completed' ? r.estimatedPrice : r.finalPrice,
            paymentStatus: nextStatus === 'completed' ? ('paid' as const) : r.paymentStatus,
            trackingMetrics: finalMetrics || r.trackingMetrics,
          };
        });
        const nextLiveTrackings = currentLt
          ? {
              ...prev.liveTrackings,
              [ride.id]: {
                ...currentLt,
                status: nextStatus,
                trackingActive: nextStatus !== 'completed',
                notificationsSentCount:
                  currentLt.notificationsSentCount + (milestonePushType ? 1 : 0),
                updatedAt: nowIso,
              },
            }
          : prev.liveTrackings;

        const startTitle =
          nextStatus === 'in_progress'
            ? 'Embarque confirmado · Rumo ao destino'
            : RIDE_STATUS_LABELS[nextStatus];
        const startBody =
          nextStatus === 'in_progress'
            ? `A rota agora aponta para ${ride.destination.address}.${
                (ride.distanceKm ?? 0) >= 15
                  ? ' Modo econômico de viagem longa ativado até 1,5 km do destino.'
                  : ''
              }`
            : `Atualização da corrida #${ride.id.slice(-6)}: ${RIDE_STATUS_LABELS[nextStatus]}.`;

        const notif: AppNotification | null = milestonePushType
          ? {
              id: generateSafeId('notif'),
              userId: ride.passengerId,
              title: startTitle,
              body: startBody,
              type: milestonePushType,
              rideId: ride.id,
              read: false,
              createdAt: nowIso,
              expiresAt: computeNotificationExpiresAtIso(),
            }
          : null;

        let nextDriverCommissions = prev.driverCommissions;
        let nextDriverStatements = prev.driverMonthlyStatements;
        let nextDrivers = prev.drivers;

        if (nextStatus === 'completed' && ride.driverId) {
          const completedRide: Ride = {
            ...ride,
            status: 'completed',
            finalPrice: ride.finalPrice ?? ride.estimatedPrice,
            completedAt: nowIso,
          };
          const commId = `comm_${ride.id}`;
          const alreadyExists = prev.driverCommissions.some((c) => c.id === commId);
          if (!alreadyExists) {
            const newRecord = buildCommissionRecordFromRide({
              ride: completedRide,
              commissionRate: prev.settings.commissionPercent ?? DEFAULT_COMMISSION_PERCENT,
              nowIso,
            });
            nextDriverCommissions = [newRecord, ...prev.driverCommissions];
            const driverRecords = nextDriverCommissions.filter(
              (c) => c.driverId === ride.driverId
            );
            const updatedDriverStmts = buildDriverMonthlyStatementsFromRecords({
              driverId: ride.driverId,
              driverName: ride.driverName || 'Motorista PiraMobi',
              records: driverRecords,
              existingStatements: prev.driverMonthlyStatements.filter(
                (s) => s.driverId === ride.driverId
              ),
              commissionRateDefault:
                prev.settings.commissionPercent ?? DEFAULT_COMMISSION_PERCENT,
            });
            nextDriverStatements = [
              ...updatedDriverStmts,
              ...prev.driverMonthlyStatements.filter((s) => s.driverId !== ride.driverId),
            ];
            nextDrivers = prev.drivers.map((d) =>
              d.uid === ride.driverId
                ? {
                    ...d,
                    totalRides: d.totalRides + 1,
                    totalEarnings: Number((d.totalEarnings + newRecord.netAmount).toFixed(2)),
                    updatedAt: nowIso,
                  }
                : d
            );
          }
        }

        return {
          ...prev,
          rides: updatedRides,
          drivers: nextDrivers,
          driverCommissions: nextDriverCommissions,
          driverMonthlyStatements: nextDriverStatements,
          liveTrackings: nextLiveTrackings,
          rideMessages:
            nextStatus === 'completed'
              ? prev.rideMessages.filter((m) => m.rideId !== ride.id)
              : prev.rideMessages,
          notifications: notif ? [notif, ...prev.notifications] : prev.notifications,
        };
      });
      return;
    }

    const trackingMetrics = buildFinalTrackingMetrics(
      ride,
      fbLiveTracking,
      milestonePushType ? 1 : 0
    );

    if (nextStatus === 'completed') {
      await completeRideWithFinanceAtomic({
        ride,
        driverLocation: location,
        trackingMetrics,
        commissionRate: fbSettings.commissionPercent ?? DEFAULT_COMMISSION_PERCENT,
      });
      if (currentUser) {
        deleteRideChatMessages({
          rideId: ride.id,
          role: currentUser.uid === ride.driverId ? 'driver' : 'passenger',
          uid: currentUser.uid,
        }).catch(() => {});
      }
    } else {
      await advanceRideStatus({
        rideId: ride.id,
        currentStatus: ride.status,
        nextStatus,
        driverLocation: location,
        trackingMetrics,
      });
    }

    if (milestonePushType) {
      const fbTitle =
        nextStatus === 'in_progress'
          ? 'Embarque confirmado · Rumo ao destino'
          : RIDE_STATUS_LABELS[nextStatus];
      const fbBody =
        nextStatus === 'in_progress'
          ? `A rota agora aponta para ${ride.destination.address}.${
              (ride.distanceKm ?? 0) >= 15
                ? ' Modo econômico de viagem longa ativado até 1,5 km do destino.'
                : ''
            }`
          : `Sua corrida foi atualizada para: ${RIDE_STATUS_LABELS[nextStatus]}.`;

      createNotificationRecord({
        userId: ride.passengerId,
        title: fbTitle,
        body: fbBody,
        type: milestonePushType,
        rideId: ride.id,
      }).catch(() => {});
      dispatchOneSignalPush({
        eventType: milestonePushType,
        title: fbTitle,
        body: fbBody,
        externalUserIds: [ride.passengerId],
        rideId: ride.id,
        userRole: 'passenger',
        idempotencyKey: `${milestonePushType}-${ride.id}`,
      }).catch(() => {});
    }
  };

  const handleCancelRide = async (
    rideId: string,
    reason: string,
    cancelledBy: 'passenger' | 'driver'
  ) => {
    if (envMode === 'sandbox') {
      const nowIso = new Date().toISOString();
      setSandbox((prev) => {
        const target = prev.rides.find((r) => r.id === rideId);
        const currentLt = prev.liveTrackings[rideId];
        const finalMetrics = target
          ? buildFinalTrackingMetrics(target, currentLt, target.driverId ? 1 : 0)
          : undefined;
        const updatedRides = prev.rides.map((r) =>
          r.id === rideId
            ? {
                ...r,
                status: 'cancelled' as RideStatus,
                cancelReason: reason,
                cancelledBy,
                cancelledAt: nowIso,
                historyExpiresAt: computeRideHistoryExpiresAtIso(),
                trackingMetrics: finalMetrics || r.trackingMetrics,
              }
            : r
        );
        const notifyTargetUid =
          cancelledBy === 'passenger' ? target?.driverId : target?.passengerId;
        const nextNotifs = notifyTargetUid
          ? [
              {
                id: generateSafeId('notif'),
                userId: notifyTargetUid,
                title: 'Corrida cancelada',
                body: `Motivo informado: ${reason}`,
                type: 'ride_cancelled' as const,
                rideId,
                read: false,
                createdAt: nowIso,
                expiresAt: computeNotificationExpiresAtIso(),
              },
              ...prev.notifications,
            ]
          : prev.notifications;
        return {
          ...prev,
          rides: updatedRides,
          liveTrackings: currentLt
            ? {
                ...prev.liveTrackings,
                [rideId]: {
                  ...currentLt,
                  status: 'cancelled',
                  trackingActive: false,
                  notificationsSentCount:
                    currentLt.notificationsSentCount + (notifyTargetUid ? 1 : 0),
                  updatedAt: nowIso,
                },
              }
            : prev.liveTrackings,
          rideMessages: prev.rideMessages.filter((m) => m.rideId !== rideId),
          notifications: nextNotifs,
        };
      });
      return;
    }
    const cancelledRide = [...fbPassengerRides, ...fbDriverRides, ...fbAdminRides].find(
      (r) => r.id === rideId
    );
    const trackingMetrics = cancelledRide
      ? buildFinalTrackingMetrics(cancelledRide, fbLiveTracking, cancelledRide.driverId ? 1 : 0)
      : undefined;
    await cancelRideRequest({ rideId, cancelledBy, reason, trackingMetrics });
    if (currentUser && cancelledRide?.driverId) {
      deleteRideChatMessages({
        rideId,
        role: currentUser.uid === cancelledRide.driverId ? 'driver' : 'passenger',
        uid: currentUser.uid,
      }).catch(() => {});
    }
    const notifyUid =
      cancelledBy === 'passenger' ? cancelledRide?.driverId : cancelledRide?.passengerId;
    if (notifyUid) {
      dispatchOneSignalPush({
        eventType: 'ride_cancelled',
        title: 'Corrida cancelada',
        body: `Motivo informado: ${reason}`,
        externalUserIds: [notifyUid],
        rideId,
        userRole: cancelledBy === 'passenger' ? 'driver' : 'passenger',
        idempotencyKey: `cancelled-${rideId}`,
      }).catch(() => {});
    }
  };

  const handleSendChatMessage = async (ride: Ride, rawText: string) => {
    if (!currentUser || !isRideChatAvailable(ride) || !ride.driverId) return;
    const validation = validateChatMessageText(rawText);
    if (!validation.valid) {
      throw new Error(validation.error || 'Mensagem inválida.');
    }

    const senderRole: 'passenger' | 'driver' =
      currentUser.uid === ride.driverId ? 'driver' : 'passenger';
    const recipientId = senderRole === 'driver' ? ride.passengerId : ride.driverId;

    if (envMode === 'sandbox') {
      const nowIso = new Date().toISOString();
      const newMsg: RideChatMessage = {
        id: generateSafeId('msg'),
        rideId: ride.id,
        passengerId: ride.passengerId,
        driverId: ride.driverId,
        senderId: currentUser.uid,
        senderName: currentUser.name,
        senderRole,
        text: validation.sanitized,
        createdAt: nowIso,
      };
      setSandbox((prev) => ({
        ...prev,
        rideMessages: [...prev.rideMessages, newMsg],
      }));
      return;
    }

    const messageId = await sendRideChatMessage({
      rideId: ride.id,
      passengerId: ride.passengerId,
      driverId: ride.driverId,
      senderId: currentUser.uid,
      senderName: currentUser.name,
      senderRole,
      text: validation.sanitized,
    });

    dispatchOneSignalPush({
      eventType: 'ride_chat',
      title: `Mensagem de ${currentUser.name.split(' ')[0]}`,
      body: validation.sanitized,
      externalUserIds: [recipientId],
      rideId: ride.id,
      userRole: recipientId === ride.driverId ? 'driver' : 'passenger',
      idempotencyKey: `chat-${ride.id}-${messageId}`,
    }).catch(() => {});
  };

  // --- Scheduled Trips (Viagens Agendadas) Unified Handlers ---
  const handleCreateScheduledTrip = async (params: {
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
  }): Promise<ScheduledTrip> => {
    if (!currentUser) {
      throw new Error('Faça login para publicar uma viagem agendada.');
    }
    if (!canDriverOperate(currentDriver, currentUser)) {
      throw new Error('Seu cadastro de motorista precisa estar aprovado e ativo.');
    }

    const vehicleType: 'car' | 'van' = params.vehicleType === 'van' ? 'van' : 'car';
    const matchingVehicle =
      currentDriverVehicles.find((v) => v.vehicleType === vehicleType) || null;
    const vehicleInfo = matchingVehicle
      ? {
          vehicleType,
          brand: matchingVehicle.brand,
          model: matchingVehicle.model,
          color: matchingVehicle.color,
          plate: matchingVehicle.plate,
          year: matchingVehicle.year,
        }
      : undefined;

    const configuredStatuses = params.seatStatuses
      ? resolveTripSeatStatuses({
          totalSeats: params.totalSeats,
          availableSeats: params.totalSeats,
          seatStatuses: params.seatStatuses,
          blockedSeatNumbers: params.blockedSeatNumbers,
        })
      : createConfiguredSeatStatuses(params.totalSeats, params.blockedSeatNumbers || []);
    const summary = summarizeSeatStatuses(configuredStatuses, params.totalSeats);

    if (envMode === 'sandbox') {
      const check = validateScheduledTripInput({
        driverId: currentUser.uid,
        existingDriverTrips: sandbox.scheduledTrips,
        originCity: params.originCity,
        destinationCity: params.destinationCity,
        departureDate: params.departureDate,
        departureTime: params.departureTime,
        totalSeats: summary.totalSeats,
        availableSeats: summary.availableCount,
        pricePerSeat: params.pricePerSeat,
        departureLocation: params.departureLocation,
        vehicleType,
        requireVehicleSelection: true,
      });
      if (!check.valid || !check.departureTimestamp) {
        throw new Error(check.error || 'Dados inválidos para criar a viagem.');
      }

      const nowIso = new Date().toISOString();
      const seatHistory = appendSeatHistory(
        undefined,
        [
          {
            at: nowIso,
            seatNumber: 0,
            action: 'configured',
            actorId: currentUser.uid,
            actorRole: 'driver',
            note: `${summary.availableCount} de ${summary.totalSeats} assentos liberados na publicação`,
          },
          ...summary.blockedSeatNumbers.map((seatNumber) => ({
            at: nowIso,
            seatNumber,
            action: 'blocked' as const,
            actorId: currentUser.uid,
            actorRole: 'driver' as const,
            note: 'Bloqueado na criação da viagem',
          })),
        ],
        60
      );

      const created: ScheduledTrip = {
        id: generateSafeId('sch'),
        driverId: currentUser.uid,
        driverName: currentUser.name,
        driverPhotoURL: currentUser.photoURL,
        driverRating: resolvedDriverAcceptRating,
        vehicleType,
        ...(vehicleInfo ? { vehicleInfo } : {}),
        originCity: params.originCity.trim(),
        destinationCity: params.destinationCity.trim(),
        departureDate: params.departureDate.trim(),
        departureTime: params.departureTime.trim(),
        departureTimestamp: check.departureTimestamp,
        departureLocation: params.departureLocation.trim(),
        pricePerSeat: Number(params.pricePerSeat),
        totalSeats: summary.totalSeats,
        availableSeats: summary.availableCount,
        seatNumbers: summary.seatNumbers,
        availableSeatNumbers: summary.availableSeatNumbers,
        blockedSeatNumbers: summary.blockedSeatNumbers,
        seatStatuses: configuredStatuses,
        seatHistory,
        description: params.description?.trim() || undefined,
        additionalInfo: params.additionalInfo?.trim() || undefined,
        status: 'available',
        ttlDeleteAt: new Date(
          computeTripExpirationHistoryMs(check.departureTimestamp)
        ).toISOString(),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setSandbox((prev) => ({
        ...prev,
        scheduledTrips: [created, ...prev.scheduledTrips],
      }));
      return created;
    }

    return createScheduledTrip({
      driverId: currentUser.uid,
      driverName: currentUser.name,
      driverPhotoURL: currentUser.photoURL,
      driverRating: resolvedDriverAcceptRating,
      vehicleType,
      vehicleInfo,
      originCity: params.originCity,
      destinationCity: params.destinationCity,
      departureDate: params.departureDate,
      departureTime: params.departureTime,
      departureLocation: params.departureLocation,
      pricePerSeat: params.pricePerSeat,
      totalSeats: summary.totalSeats,
      blockedSeatNumbers: summary.blockedSeatNumbers,
      seatStatuses: configuredStatuses,
      description: params.description,
      additionalInfo: params.additionalInfo,
      existingDriverTrips: fbScheduledTrips,
    });
  };

  const handleUpdateScheduledTrip = async (params: {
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
  }) => {
    if (!currentUser) throw new Error('Faça login para editar esta viagem.');
    const existingTrip =
      envMode === 'sandbox'
        ? sandbox.scheduledTrips.find((t) => t.id === params.tripId)
        : fbScheduledTrips.find((t) => t.id === params.tripId);
    const vehicleType: VehicleCategory = normalizeScheduledVehicleType(
      existingTrip?.vehicleType ?? currentVehicle?.vehicleType
    );

    if (envMode === 'sandbox') {
      const existing = sandbox.scheduledTrips.find((t) => t.id === params.tripId);
      if (!existing || existing.driverId !== currentUser.uid) {
        throw new Error('Viagem não encontrada.');
      }
      const currentStatuses = resolveTripSeatStatuses(existing);
      const existingSummary = summarizeSeatStatuses(currentStatuses, existing.totalSeats);
      const bookedSeats = existingSummary.reservedCount + existingSummary.validatedCount;
      const check = validateScheduledTripInput({
        driverId: currentUser.uid,
        existingDriverTrips: [],
        editingTripId: params.tripId,
        alreadyBookedSeats: bookedSeats,
        originCity: params.originCity,
        destinationCity: params.destinationCity,
        departureDate: params.departureDate,
        departureTime: params.departureTime,
        totalSeats: params.totalSeats,
        pricePerSeat: params.pricePerSeat,
        departureLocation: params.departureLocation,
        vehicleType,
      });
      if (!check.valid || !check.departureTimestamp) {
        throw new Error(check.error || 'Dados inválidos para atualizar a viagem.');
      }

      let highestOccupiedSeat = 0;
      for (const [k, st] of Object.entries(currentStatuses)) {
        const num = Number(k);
        if (
          (st === 'reserved' || st === 'validated') &&
          Number.isInteger(num) &&
          num > highestOccupiedSeat
        ) {
          highestOccupiedSeat = num;
        }
      }
      if (params.totalSeats < highestOccupiedSeat) {
        throw new Error(
          `O assento ${highestOccupiedSeat} já está reservado. Escolha pelo menos ${highestOccupiedSeat} vagas.`
        );
      }

      const nextSeatStatuses: Record<string, SeatStatus> = {};
      for (let s = 1; s <= params.totalSeats; s += 1) {
        nextSeatStatuses[String(s)] = currentStatuses[String(s)] || 'available';
      }
      const nextSummary = summarizeSeatStatuses(nextSeatStatuses, params.totalSeats);
      const nextStatus = deriveScheduledTripStatusFromSeats({
        availableSeats: nextSummary.availableCount,
        totalSeats: nextSummary.totalSeats,
        seatStatuses: nextSeatStatuses,
      });
      const nowIso = new Date().toISOString();
      const nextTtlIso = new Date(
        computeTripExpirationHistoryMs(check.departureTimestamp)
      ).toISOString();

      setSandbox((prev) => {
        const affectedBookings = prev.scheduledTripBookings.filter(
          (b) => b.tripId === params.tripId && b.status === 'confirmed'
        );
        const updateNotifs: AppNotification[] = affectedBookings.map((b) => ({
          id: generateSafeId('notif'),
          userId: b.passengerId,
          title: 'Viagem agendada atualizada',
          body: `${params.originCity.trim()} → ${params.destinationCity.trim()} foi atualizada pelo motorista para ${params.departureTime.trim()}.`,
          type: 'scheduled_trip_updated',
          scheduledTripId: params.tripId,
          scheduledBookingId: b.id,
          read: false,
          createdAt: nowIso,
          expiresAt: computeNotificationExpiresAtIso(),
        }));

        return {
          ...prev,
          scheduledTrips: prev.scheduledTrips.map((t) =>
            t.id === params.tripId
              ? {
                  ...t,
                  originCity: params.originCity.trim(),
                  destinationCity: params.destinationCity.trim(),
                  departureDate: params.departureDate.trim(),
                  departureTime: params.departureTime.trim(),
                  departureTimestamp: check.departureTimestamp!,
                  departureLocation: params.departureLocation.trim(),
                  pricePerSeat: Number(params.pricePerSeat),
                  totalSeats: nextSummary.totalSeats,
                  availableSeats: nextSummary.availableCount,
                  seatNumbers: nextSummary.seatNumbers,
                  availableSeatNumbers: nextSummary.availableSeatNumbers,
                  blockedSeatNumbers: nextSummary.blockedSeatNumbers,
                  seatStatuses: nextSeatStatuses,
                  status: nextStatus,
                  description: params.description?.trim() || undefined,
                  additionalInfo: params.additionalInfo?.trim() || undefined,
                  ttlDeleteAt: nextTtlIso,
                  updatedAt: nowIso,
                }
              : t
          ),
          scheduledTripBookings: prev.scheduledTripBookings.map((b) =>
            b.tripId === params.tripId && b.status === 'confirmed'
              ? {
                  ...b,
                  tripOriginCity: params.originCity.trim(),
                  tripDestinationCity: params.destinationCity.trim(),
                  tripDepartureDate: params.departureDate.trim(),
                  tripDepartureTime: params.departureTime.trim(),
                  tripDepartureTimestamp: check.departureTimestamp!,
                  tripDepartureLocation: params.departureLocation.trim(),
                  pricePerSeat: Number(params.pricePerSeat),
                  totalPrice: Number(
                    (Number(params.pricePerSeat) * Math.max(1, b.seatsReserved)).toFixed(2)
                  ),
                  ttlDeleteAt: nextTtlIso,
                  updatedAt: nowIso,
                }
              : b
          ),
          scheduledTripTickets: prev.scheduledTripTickets.map((tk) =>
            tk.tripId === params.tripId && (tk.status === 'reserved' || tk.status === 'validated')
              ? {
                  ...tk,
                  originCity: params.originCity.trim(),
                  destinationCity: params.destinationCity.trim(),
                  departureDate: params.departureDate.trim(),
                  departureTime: params.departureTime.trim(),
                  departureTimestamp: check.departureTimestamp!,
                  departureLocation: params.departureLocation.trim(),
                  unitPrice: Number(params.pricePerSeat),
                  totalBookingValue: Number(
                    (Number(params.pricePerSeat) * Math.max(1, tk.totalSeatsInBooking)).toFixed(2)
                  ),
                  ttlDeleteAt: nextTtlIso,
                  updatedAt: nowIso,
                }
              : tk
          ),
          scheduledTripChats: prev.scheduledTripChats.map((c) =>
            c.tripId === params.tripId
              ? {
                  ...c,
                  tripOriginCity: params.originCity.trim(),
                  tripDestinationCity: params.destinationCity.trim(),
                  tripDepartureDate: params.departureDate.trim(),
                  tripDepartureTime: params.departureTime.trim(),
                  updatedAt: nowIso,
                }
              : c
          ),
          notifications: [...updateNotifs, ...prev.notifications],
        };
      });
      return;
    }

    const { affectedBookings } = await updateScheduledTrip({
      ...params,
      driverId: currentUser.uid,
      vehicleType,
    });
    affectedBookings.forEach((b) => {
      const title = 'Viagem agendada atualizada';
      const body = `${params.originCity.trim()} → ${params.destinationCity.trim()} foi atualizada pelo motorista para ${params.departureTime.trim()}.`;
      createNotificationRecord({
        userId: b.passengerId,
        title,
        body,
        type: 'scheduled_trip_updated',
        scheduledTripId: params.tripId,
        scheduledBookingId: b.id,
      }).catch(() => {});
      dispatchOneSignalPush({
        eventType: 'scheduled_trip_updated',
        title,
        body,
        externalUserIds: [b.passengerId],
        tripId: params.tripId,
        bookingId: b.id,
        userRole: 'passenger',
        idempotencyKey: `sch_upd_${params.tripId}_${b.passengerId}_${Date.now()}`,
      }).catch(() => {});
    });
  };

  const handleStartScheduledTrip = async (trip: ScheduledTrip) => {
    if (!currentUser || trip.driverId !== currentUser.uid) {
      throw new Error('Apenas o motorista responsável pode iniciar esta viagem.');
    }
    const nowIso = new Date().toISOString();

    if (envMode === 'sandbox') {
      setSandbox((prev) => {
        const confirmed = prev.scheduledTripBookings.filter(
          (b) => b.tripId === trip.id && b.status === 'confirmed'
        );
        const notifs: AppNotification[] = confirmed.map((b) => ({
          id: generateSafeId('notif'),
          userId: b.passengerId,
          title: 'Viagem agendada iniciada',
          body: `${currentUser.name} iniciou a viagem ${trip.originCity} → ${trip.destinationCity}.`,
          type: 'scheduled_trip_started',
          scheduledTripId: trip.id,
          scheduledBookingId: b.id,
          read: false,
          createdAt: nowIso,
          expiresAt: computeNotificationExpiresAtIso(),
        }));
        return {
          ...prev,
          scheduledTrips: prev.scheduledTrips.map((t) =>
            t.id === trip.id
              ? {
                  ...t,
                  status: 'in_progress',
                  reservationsClosed: true,
                  bookingsClosedAt: t.bookingsClosedAt || nowIso,
                  startedAt: t.startedAt || nowIso,
                  ttlDeleteAt: undefined,
                  updatedAt: nowIso,
                }
              : t
          ),
          notifications: [...notifs, ...prev.notifications],
        };
      });
      return;
    }

    await startScheduledTrip(trip.id);
    const confirmedBookings = fbDriverScheduledBookings.filter(
      (b) => b.tripId === trip.id && b.status === 'confirmed'
    );
    confirmedBookings.forEach((b) => {
      const title = 'Viagem agendada iniciada';
      const body = `${currentUser.name} iniciou a viagem ${trip.originCity} → ${trip.destinationCity}.`;
      createNotificationRecord({
        userId: b.passengerId,
        title,
        body,
        type: 'scheduled_trip_started',
        scheduledTripId: trip.id,
        scheduledBookingId: b.id,
      }).catch(() => {});
      dispatchOneSignalPush({
        eventType: 'scheduled_trip_started',
        title,
        body,
        externalUserIds: [b.passengerId],
        tripId: trip.id,
        bookingId: b.id,
        userRole: 'passenger',
        idempotencyKey: `sch_start_${trip.id}_${b.passengerId}`,
      }).catch(() => {});
    });
  };

  const handleCompleteScheduledTrip = async (trip: ScheduledTrip) => {
    if (!currentUser || trip.driverId !== currentUser.uid) {
      throw new Error('Apenas o motorista responsável pode finalizar esta viagem.');
    }
    const nowIso = new Date().toISOString();
    const expiresIso = new Date(Date.now() + SCHEDULED_HISTORY_RETENTION_MS).toISOString();

    if (envMode === 'sandbox') {
      setSandbox((prev) => {
        const affected = prev.scheduledTripBookings.filter(
          (b) => b.tripId === trip.id && b.status === 'confirmed'
        );
        const notifs: AppNotification[] = affected.map((b) => ({
          id: generateSafeId('notif'),
          userId: b.passengerId,
          title: 'Viagem agendada finalizada',
          body: `A viagem ${trip.originCity} → ${trip.destinationCity} foi concluída com sucesso.`,
          type: 'scheduled_trip_completed',
          scheduledTripId: trip.id,
          scheduledBookingId: b.id,
          read: false,
          createdAt: nowIso,
          expiresAt: computeNotificationExpiresAtIso(),
        }));
        return {
          ...prev,
          scheduledTrips: prev.scheduledTrips.map((t) =>
            t.id === trip.id
              ? {
                  ...t,
                  status: 'completed',
                  reservationsClosed: true,
                  completedAt: nowIso,
                  completedBy: currentUser.uid,
                  completedByName: currentUser.name,
                  historyExpiresAt: expiresIso,
                  ttlDeleteAt: expiresIso,
                  updatedAt: nowIso,
                }
              : t
          ),
          scheduledTripBookings: prev.scheduledTripBookings.map((b) =>
            b.tripId === trip.id && b.status === 'confirmed'
              ? { ...b, status: 'completed', ttlDeleteAt: expiresIso, updatedAt: nowIso }
              : b
          ),
          scheduledTripTickets: prev.scheduledTripTickets.map((tk) =>
            tk.tripId === trip.id && (tk.status === 'reserved' || tk.status === 'validated')
              ? { ...tk, status: 'completed', ttlDeleteAt: expiresIso, updatedAt: nowIso }
              : tk
          ),
          scheduledTripChats: prev.scheduledTripChats.map((c) =>
            c.tripId === trip.id && c.status === 'active'
              ? {
                  ...c,
                  status: 'closed',
                  expiresAt: expiresIso,
                  ttlDeleteAt: expiresIso,
                  updatedAt: nowIso,
                }
              : c
          ),
          notifications: [...notifs, ...prev.notifications],
        };
      });
      return;
    }

    const { affectedBookings } = await completeScheduledTrip({
      tripId: trip.id,
      driverId: currentUser.uid,
      completedByName: currentUser.name,
    });
    affectedBookings.forEach((b) => {
      const title = 'Viagem agendada encerrada';
      const body = `A viagem ${trip.originCity} → ${trip.destinationCity} foi concluída com sucesso.`;
      createNotificationRecord({
        userId: b.passengerId,
        title,
        body,
        type: 'scheduled_trip_completed',
        scheduledTripId: trip.id,
        scheduledBookingId: b.id,
      }).catch(() => {});
      dispatchOneSignalPush({
        eventType: 'scheduled_trip_completed',
        title,
        body,
        externalUserIds: [b.passengerId],
        tripId: trip.id,
        bookingId: b.id,
        userRole: 'passenger',
        idempotencyKey: `sch_done_${trip.id}_${b.passengerId}`,
      }).catch(() => {});
    });
  };

  const handleCancelScheduledTrip = async (trip: ScheduledTrip, reason: string) => {
    if (!currentUser || trip.driverId !== currentUser.uid) {
      throw new Error('Apenas o motorista responsável pode cancelar esta viagem.');
    }
    const cleanReason = (reason || 'Cancelada pelo motorista').trim().slice(0, 240);
    const nowIso = new Date().toISOString();
    const expiresIso = new Date(Date.now() + SCHEDULED_HISTORY_RETENTION_MS).toISOString();

    if (envMode === 'sandbox') {
      setSandbox((prev) => {
        const affected = prev.scheduledTripBookings.filter(
          (b) => b.tripId === trip.id && b.status === 'confirmed'
        );
        const notifs: AppNotification[] = affected.map((b) => ({
          id: generateSafeId('notif'),
          userId: b.passengerId,
          title: 'Viagem agendada cancelada',
          body: `${trip.originCity} → ${trip.destinationCity} foi cancelada pelo motorista. Motivo: ${cleanReason}`,
          type: 'scheduled_trip_cancelled',
          scheduledTripId: trip.id,
          scheduledBookingId: b.id,
          read: false,
          createdAt: nowIso,
          expiresAt: computeNotificationExpiresAtIso(),
        }));
        return {
          ...prev,
          scheduledTrips: prev.scheduledTrips.map((t) =>
            t.id === trip.id
              ? {
                  ...t,
                  status: 'cancelled',
                  cancelReason: cleanReason,
                  cancelledAt: nowIso,
                  historyExpiresAt: expiresIso,
                  ttlDeleteAt: expiresIso,
                  updatedAt: nowIso,
                }
              : t
          ),
          scheduledTripBookings: prev.scheduledTripBookings.map((b) =>
            b.tripId === trip.id && b.status === 'confirmed'
              ? {
                  ...b,
                  status: 'cancelled',
                  cancelReason: cleanReason,
                  cancelledBy: 'driver',
                  cancelledAt: nowIso,
                  updatedAt: nowIso,
                }
              : b
          ),
          scheduledTripTickets: prev.scheduledTripTickets.map((tk) =>
            tk.tripId === trip.id && (tk.status === 'reserved' || tk.status === 'validated')
              ? {
                  ...tk,
                  status: 'cancelled',
                  cancelledAt: nowIso,
                  ttlDeleteAt: expiresIso,
                  updatedAt: nowIso,
                }
              : tk
          ),
          scheduledTripChats: prev.scheduledTripChats.map((c) =>
            c.tripId === trip.id && c.status === 'active'
              ? { ...c, status: 'closed', expiresAt: expiresIso, updatedAt: nowIso }
              : c
          ),
          notifications: [...notifs, ...prev.notifications],
        };
      });
      return;
    }

    const { affectedBookings } = await cancelScheduledTrip({
      tripId: trip.id,
      driverId: currentUser.uid,
      reason: cleanReason,
    });
    affectedBookings.forEach((b) => {
      const title = 'Viagem agendada cancelada';
      const body = `${trip.originCity} → ${trip.destinationCity} foi cancelada pelo motorista. Motivo: ${cleanReason}`;
      createNotificationRecord({
        userId: b.passengerId,
        title,
        body,
        type: 'scheduled_trip_cancelled',
        scheduledTripId: trip.id,
        scheduledBookingId: b.id,
      }).catch(() => {});
      dispatchOneSignalPush({
        eventType: 'scheduled_trip_cancelled',
        title,
        body,
        externalUserIds: [b.passengerId],
        tripId: trip.id,
        bookingId: b.id,
        userRole: 'passenger',
        idempotencyKey: `sch_cancel_${trip.id}_${b.passengerId}`,
      }).catch(() => {});
    });
  };

  const handleReserveScheduledSeat = async (params: {
    trip: ScheduledTrip;
    pickupAddress: string;
    pickupReference?: string;
    pickupNotes?: string;
    passengerPhone?: string;
    boardingModality: BoardingModality;
    dropoffLocation?: string;
    seatNumbers: number[];
  }): Promise<{ bookingId: string; chatId: string; tickets: ScheduledTripTicket[] }> => {
    if (!currentUser || isUserCurrentlyRestricted(currentUser)) {
      throw new Error('Sua conta não está habilitada para realizar reservas.');
    }

    if (envMode === 'sandbox') {
      const latestTrip =
        sandbox.scheduledTrips.find((t) => t.id === params.trip.id) || params.trip;
      const bookingId = getScheduledBookingId(latestTrip.id, currentUser.uid);
      const chatId = getScheduledChatId(latestTrip.id, currentUser.uid);
      const existingBooking = sandbox.scheduledTripBookings.find((b) => b.id === bookingId);

      const check = validateBookingEligibility({
        trip: latestTrip,
        callerUid: currentUser.uid,
        existingBooking,
        pickupAddress: params.pickupAddress,
      });
      if (!check.allowed) {
        throw new Error(check.reason || 'Não foi possível confirmar sua reserva.');
      }

      const currentSeatStatuses = resolveTripSeatStatuses(latestTrip);
      const seatCheck = applySeatsBookingToSeatStatuses({
        currentStatuses: currentSeatStatuses,
        seatNumbers: params.seatNumbers,
        totalSeats: latestTrip.totalSeats,
      });
      if (!seatCheck.valid) {
        throw new Error(seatCheck.error || 'Escolha ao menos um assento disponível.');
      }

      const seatsCount = seatCheck.normalizedSeats.length;
      const deltaRes = computeTripStateAfterSeatDelta(latestTrip, -seatsCount);
      if (!deltaRes.valid) {
        throw new Error('Não há vagas suficientes disponíveis nesta viagem.');
      }

      const nowIso = new Date().toISOString();
      const modality: BoardingModality =
        params.boardingModality === 'meeting_point' ? 'meeting_point' : 'door_to_door';
      const totalPrice = Number((latestTrip.pricePerSeat * seatsCount).toFixed(2));
      const newTickets: ScheduledTripTicket[] = seatCheck.normalizedSeats.map((seatNum) => ({
        id: getScheduledTicketId(bookingId, seatNum),
        ticketNumber: generateScheduledTicketNumber(),
        qrToken: generateScheduledQrToken(),
        bookingId,
        tripId: latestTrip.id,
        driverId: latestTrip.driverId,
        driverName: latestTrip.driverName,
        driverPhotoURL: latestTrip.driverPhotoURL,
        passengerId: currentUser.uid,
        passengerName: currentUser.name,
        passengerPhone: (params.passengerPhone || currentUser.phone || '').trim() || undefined,
        vehicleType: latestTrip.vehicleType,
        vehicleInfo: latestTrip.vehicleInfo,
        originCity: latestTrip.originCity,
        destinationCity: latestTrip.destinationCity,
        departureDate: latestTrip.departureDate,
        departureTime: latestTrip.departureTime,
        departureTimestamp: latestTrip.departureTimestamp,
        departureLocation: latestTrip.departureLocation,
        pickupAddress: params.pickupAddress.trim(),
        pickupReference: params.pickupReference?.trim() || undefined,
        dropoffLocation: params.dropoffLocation?.trim() || undefined,
        boardingModality: modality,
        seatNumber: seatNum,
        totalSeatsInBooking: seatsCount,
        unitPrice: latestTrip.pricePerSeat,
        totalBookingValue: totalPrice,
        status: 'reserved',
        purchasedAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
      }));

      const newBooking: ScheduledTripBooking = {
        id: bookingId,
        tripId: latestTrip.id,
        driverId: latestTrip.driverId,
        passengerId: currentUser.uid,
        passengerName: currentUser.name,
        passengerPhotoURL: currentUser.photoURL,
        passengerPhone: (params.passengerPhone || currentUser.phone || '').trim() || undefined,
        pickupAddress: params.pickupAddress.trim(),
        pickupReference: params.pickupReference?.trim() || undefined,
        pickupNotes: params.pickupNotes?.trim() || undefined,
        boardingModality: modality,
        dropoffLocation: params.dropoffLocation?.trim() || undefined,
        seatsReserved: seatsCount,
        seatNumbers: seatCheck.normalizedSeats,
        ticketIds: newTickets.map((t) => t.id),
        pricePerSeat: latestTrip.pricePerSeat,
        totalPrice,
        tripOriginCity: latestTrip.originCity,
        tripDestinationCity: latestTrip.destinationCity,
        tripDepartureDate: latestTrip.departureDate,
        tripDepartureTime: latestTrip.departureTime,
        tripDepartureTimestamp: latestTrip.departureTimestamp,
        tripDepartureLocation: latestTrip.departureLocation,
        driverName: latestTrip.driverName,
        driverPhotoURL: latestTrip.driverPhotoURL,
        driverRating: latestTrip.driverRating,
        vehicleInfo: latestTrip.vehicleInfo,
        status: 'confirmed',
        createdAt: existingBooking?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      setSandbox((prev) => {
        const prevTrip = prev.scheduledTrips.find((t) => t.id === latestTrip.id);
        if (!prevTrip) return prev;
        const freshStatuses = resolveTripSeatStatuses(prevTrip);
        const freshSeatCheck = applySeatsBookingToSeatStatuses({
          currentStatuses: freshStatuses,
          seatNumbers: seatCheck.normalizedSeats,
          totalSeats: prevTrip.totalSeats,
        });
        if (!freshSeatCheck.valid) return prev;
        const freshSummary = summarizeSeatStatuses(
          freshSeatCheck.nextSeatStatuses,
          prevTrip.totalSeats
        );
        const freshDelta = computeTripStateAfterSeatDelta(
          prevTrip,
          -seatsCount,
          freshSeatCheck.nextSeatStatuses
        );
        if (!freshDelta.valid) return prev;
        const nextHistory = appendSeatHistory(
          prevTrip.seatHistory,
          freshSeatCheck.normalizedSeats.map((seatNumber) => ({
            at: nowIso,
            seatNumber,
            action: 'reserved' as const,
            actorId: currentUser.uid,
            actorRole: 'passenger' as const,
            note: `Reservado por ${currentUser.name}`,
          })),
          60
        );

        const hasBooking = prev.scheduledTripBookings.some((b) => b.id === bookingId);
        const hasChat = prev.scheduledTripChats.some((c) => c.id === chatId);
        const newChat: ScheduledTripChat = {
          id: chatId,
          tripId: latestTrip.id,
          bookingId,
          driverId: latestTrip.driverId,
          driverName: latestTrip.driverName,
          passengerId: currentUser.uid,
          passengerName: currentUser.name,
          tripOriginCity: latestTrip.originCity,
          tripDestinationCity: latestTrip.destinationCity,
          tripDepartureDate: latestTrip.departureDate,
          tripDepartureTime: latestTrip.departureTime,
          status: 'active',
          unreadByDriver: 0,
          unreadByPassenger: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        const seatLabel =
          seatCheck.normalizedSeats.length === 1
            ? `assento ${seatCheck.normalizedSeats[0]}`
            : `assentos ${seatCheck.normalizedSeats.join(', ')}`;
        const driverNotif: AppNotification = {
          id: generateSafeId('notif'),
          userId: latestTrip.driverId,
          title: seatsCount === 1 ? 'Nova vaga reservada' : `${seatsCount} vagas reservadas`,
          body: `${currentUser.name} reservou ${seatLabel} para ${latestTrip.destinationCity}. Embarque: ${params.pickupAddress.trim()}.`,
          type: 'scheduled_trip_booked',
          scheduledTripId: latestTrip.id,
          scheduledBookingId: bookingId,
          scheduledChatId: chatId,
          read: false,
          createdAt: nowIso,
          expiresAt: computeNotificationExpiresAtIso(),
        };

        return {
          ...prev,
          scheduledTrips: prev.scheduledTrips.map((t) =>
            t.id === latestTrip.id
              ? {
                  ...t,
                  availableSeats: freshSummary.availableCount,
                  seatNumbers: freshSummary.seatNumbers,
                  availableSeatNumbers: freshSummary.availableSeatNumbers,
                  blockedSeatNumbers: freshSummary.blockedSeatNumbers,
                  seatStatuses: freshSeatCheck.nextSeatStatuses,
                  seatHistory: nextHistory,
                  status: freshDelta.nextStatus,
                  updatedAt: nowIso,
                }
              : t
          ),
          scheduledTripBookings: hasBooking
            ? prev.scheduledTripBookings.map((b) => (b.id === bookingId ? newBooking : b))
            : [newBooking, ...prev.scheduledTripBookings],
          scheduledTripTickets: [...newTickets, ...prev.scheduledTripTickets],
          scheduledTripChats: hasChat
            ? prev.scheduledTripChats.map((c) =>
                c.id === chatId
                  ? { ...c, status: 'active', expiresAt: undefined, updatedAt: nowIso }
                  : c
              )
            : [newChat, ...prev.scheduledTripChats],
          notifications: [driverNotif, ...prev.notifications],
        };
      });

      return { bookingId, chatId, tickets: newTickets };
    }

    const res = await bookScheduledTripSeatAtomic({
      tripId: params.trip.id,
      passengerId: currentUser.uid,
      passengerName: currentUser.name,
      passengerPhone: params.passengerPhone || currentUser.phone,
      passengerPhotoURL: currentUser.photoURL,
      pickupAddress: params.pickupAddress,
      pickupReference: params.pickupReference,
      pickupNotes: params.pickupNotes,
      boardingModality: params.boardingModality,
      dropoffLocation: params.dropoffLocation,
      seatNumbers: params.seatNumbers,
    });

    const seatLabel =
      params.seatNumbers.length === 1
        ? `assento ${params.seatNumbers[0]}`
        : `assentos ${[...params.seatNumbers].sort((a, b) => a - b).join(', ')}`;
    const title = params.seatNumbers.length === 1 ? 'Nova vaga reservada' : `${params.seatNumbers.length} vagas reservadas`;
    const body = `${currentUser.name} reservou ${seatLabel} para ${res.trip.destinationCity}. Embarque: ${params.pickupAddress.trim()}.`;
    createNotificationRecord({
      userId: res.trip.driverId,
      title,
      body,
      type: 'scheduled_trip_booked',
      scheduledTripId: res.trip.id,
      scheduledBookingId: res.bookingId,
      scheduledChatId: res.chatId,
    }).catch(() => {});
    dispatchOneSignalPush({
      eventType: 'scheduled_trip_booked',
      title,
      body,
      externalUserIds: [res.trip.driverId],
      tripId: res.trip.id,
      bookingId: res.bookingId,
      userRole: 'driver',
      idempotencyKey: `sch_book_${res.bookingId}_${Date.now()}`,
    }).catch(() => {});

    return { bookingId: res.bookingId, chatId: res.chatId, tickets: res.tickets };
  };

  const handleCancelScheduledBooking = async (params: {
    booking: ScheduledTripBooking;
    reason: string;
  }) => {
    if (!currentUser) throw new Error('Faça login para cancelar sua reserva.');
    const cleanReason = (params.reason || 'Cancelada pelo passageiro').trim().slice(0, 240);

    if (envMode === 'sandbox') {
      const trip = sandbox.scheduledTrips.find((t) => t.id === params.booking.tripId);
      const check = canPassengerCancelBooking(params.booking, trip, currentUser.uid);
      if (!check.allowed) {
        throw new Error(check.reason || 'Não foi possível cancelar esta reserva.');
      }
      const chatId = getScheduledChatId(params.booking.tripId, currentUser.uid);
      const nowIso = new Date().toISOString();
      const expiresIso = new Date(Date.now() + SCHEDULED_HISTORY_RETENTION_MS).toISOString();

      setSandbox((prev) => {
        const targetTrip = prev.scheduledTrips.find((t) => t.id === params.booking.tripId);
        const nextSeatStatuses = targetTrip
          ? releaseSeatsFromSeatStatuses({
              currentStatuses: resolveTripSeatStatuses(targetTrip),
              seatNumbers: params.booking.seatNumbers || [],
              totalSeats: targetTrip.totalSeats,
            })
          : undefined;
        const nextSummary =
          targetTrip && nextSeatStatuses
            ? summarizeSeatStatuses(nextSeatStatuses, targetTrip.totalSeats)
            : null;
        const nextStatus =
          targetTrip && nextSeatStatuses && nextSummary
            ? deriveScheduledTripStatusFromSeats({
                availableSeats: nextSummary.availableCount,
                totalSeats: nextSummary.totalSeats,
                seatStatuses: nextSeatStatuses,
              })
            : null;
        const nextHistory =
          targetTrip && (params.booking.seatNumbers?.length || 0) > 0
            ? appendSeatHistory(
                targetTrip.seatHistory,
                (params.booking.seatNumbers || []).map((seatNumber) => ({
                  at: nowIso,
                  seatNumber,
                  action: 'released' as const,
                  actorId: currentUser.uid,
                  actorRole: 'passenger' as const,
                  note: `Reserva cancelada por ${currentUser.name}`,
                })),
                60
              )
            : targetTrip?.seatHistory;
        const driverNotif: AppNotification = {
          id: generateSafeId('notif'),
          userId: params.booking.driverId,
          title: 'Reserva cancelada pelo passageiro',
          body: `${currentUser.name} cancelou a reserva para ${params.booking.tripDestinationCity}. Motivo: ${cleanReason}`,
          type: 'scheduled_trip_booking_cancelled',
          scheduledTripId: params.booking.tripId,
          scheduledBookingId: params.booking.id,
          read: false,
          createdAt: nowIso,
          expiresAt: computeNotificationExpiresAtIso(),
        };

        return {
          ...prev,
          scheduledTrips:
            targetTrip && nextSeatStatuses && nextSummary && nextStatus
              ? prev.scheduledTrips.map((t) =>
                  t.id === params.booking.tripId
                    ? {
                        ...t,
                        availableSeats: nextSummary.availableCount,
                        seatNumbers: nextSummary.seatNumbers,
                        availableSeatNumbers: nextSummary.availableSeatNumbers,
                        blockedSeatNumbers: nextSummary.blockedSeatNumbers,
                        seatStatuses: nextSeatStatuses,
                        seatHistory: nextHistory,
                        status: nextStatus,
                        updatedAt: nowIso,
                      }
                    : t
                )
              : prev.scheduledTrips,
          scheduledTripBookings: prev.scheduledTripBookings.map((b) =>
            b.id === params.booking.id
              ? {
                  ...b,
                  status: 'cancelled',
                  cancelReason: cleanReason,
                  cancelledBy: 'passenger',
                  cancelledAt: nowIso,
                  updatedAt: nowIso,
                }
              : b
          ),
          scheduledTripTickets: prev.scheduledTripTickets.map((tk) =>
            tk.bookingId === params.booking.id && tk.status === 'reserved'
              ? {
                  ...tk,
                  status: 'cancelled',
                  cancelledAt: nowIso,
                  ttlDeleteAt: expiresIso,
                  updatedAt: nowIso,
                }
              : tk
          ),
          scheduledTripChats: prev.scheduledTripChats.map((c) =>
            c.id === chatId
              ? { ...c, status: 'closed', expiresAt: expiresIso, updatedAt: nowIso }
              : c
          ),
          notifications: [driverNotif, ...prev.notifications],
        };
      });
      return;
    }

    const { trip } = await cancelScheduledTripBookingAtomic({
      bookingId: params.booking.id,
      tripId: params.booking.tripId,
      passengerId: currentUser.uid,
      reason: cleanReason,
    });

    const title = 'Reserva cancelada pelo passageiro';
    const body = `${currentUser.name} cancelou a reserva para ${trip.destinationCity}. Motivo: ${cleanReason}`;
    createNotificationRecord({
      userId: trip.driverId,
      title,
      body,
      type: 'scheduled_trip_booking_cancelled',
      scheduledTripId: trip.id,
      scheduledBookingId: params.booking.id,
    }).catch(() => {});
    dispatchOneSignalPush({
      eventType: 'scheduled_trip_booking_cancelled',
      title,
      body,
      externalUserIds: [trip.driverId],
      tripId: trip.id,
      bookingId: params.booking.id,
      userRole: 'driver',
      idempotencyKey: `sch_bkg_cancel_${params.booking.id}_${Date.now()}`,
    }).catch(() => {});
  };

  const handleValidateScheduledTicket = async (params: {
    trip: ScheduledTrip;
    ticketId: string;
  }): Promise<{ ticket: ScheduledTripTicket; trip: ScheduledTrip }> => {
    if (!currentUser || params.trip.driverId !== currentUser.uid) {
      throw new Error('Apenas o motorista responsável pode validar passagens desta viagem.');
    }

    if (envMode === 'sandbox') {
      const targetTrip =
        sandbox.scheduledTrips.find((t) => t.id === params.trip.id) || params.trip;
      const targetTicket = sandbox.scheduledTripTickets.find((t) => t.id === params.ticketId);
      if (!targetTicket || targetTicket.tripId !== targetTrip.id) {
        throw new Error('Passagem digital não encontrada nesta viagem.');
      }
      if (targetTicket.status === 'validated') {
        throw new Error(
          `A passagem ${targetTicket.ticketNumber} (Assento ${targetTicket.seatNumber}) já foi validada e não pode ser reutilizada.`
        );
      }
      if (targetTicket.status === 'cancelled') {
        throw new Error(
          `A passagem ${targetTicket.ticketNumber} foi cancelada e não permite embarque.`
        );
      }
      if (targetTicket.status === 'completed') {
        throw new Error('Esta viagem já foi encerrada.');
      }

      const nowIso = new Date().toISOString();
      const nextSeatStatuses = markSeatValidatedInStatuses({
        currentStatuses: resolveTripSeatStatuses(targetTrip),
        seatNumber: targetTicket.seatNumber,
        totalSeats: targetTrip.totalSeats,
      });
      const nextSummary = summarizeSeatStatuses(nextSeatStatuses, targetTrip.totalSeats);
      const nextHistory = appendSeatHistory(
        targetTrip.seatHistory,
        [
          {
            at: nowIso,
            seatNumber: targetTicket.seatNumber,
            action: 'validated',
            actorId: currentUser.uid,
            actorRole: 'driver',
            note: `Passagem ${targetTicket.ticketNumber} validada no embarque`,
          },
        ],
        60
      );
      const validatedTicket: ScheduledTripTicket = {
        ...targetTicket,
        status: 'validated',
        validatedAt: nowIso,
        validatedBy: currentUser.uid,
        updatedAt: nowIso,
      };
      const updatedTrip: ScheduledTrip = {
        ...targetTrip,
        availableSeats: nextSummary.availableCount,
        seatNumbers: nextSummary.seatNumbers,
        availableSeatNumbers: nextSummary.availableSeatNumbers,
        blockedSeatNumbers: nextSummary.blockedSeatNumbers,
        seatStatuses: nextSeatStatuses,
        seatHistory: nextHistory,
        updatedAt: nowIso,
      };

      const passengerNotif: AppNotification = {
        id: generateSafeId('notif'),
        userId: targetTicket.passengerId,
        title: 'Embarque validado',
        body: `Sua passagem ${targetTicket.ticketNumber} (Assento ${targetTicket.seatNumber}) foi validada pelo motorista.`,
        type: 'scheduled_ticket_validated',
        scheduledTripId: targetTrip.id,
        scheduledBookingId: targetTicket.bookingId,
        scheduledTicketId: targetTicket.id,
        read: false,
        createdAt: nowIso,
        expiresAt: computeNotificationExpiresAtIso(),
      };

      setSandbox((prev) => ({
        ...prev,
        scheduledTrips: prev.scheduledTrips.map((t) =>
          t.id === targetTrip.id ? updatedTrip : t
        ),
        scheduledTripTickets: prev.scheduledTripTickets.map((tk) =>
          tk.id === targetTicket.id ? validatedTicket : tk
        ),
        notifications: [passengerNotif, ...prev.notifications],
      }));

      return { ticket: validatedTicket, trip: updatedTrip };
    }

    const res = await validateScheduledTicketAtomic({
      tripId: params.trip.id,
      driverId: currentUser.uid,
      ticketId: params.ticketId,
    });

    const title = 'Embarque validado';
    const body = `Sua passagem ${res.ticket.ticketNumber} (Assento ${res.ticket.seatNumber}) foi validada pelo motorista.`;
    createNotificationRecord({
      userId: res.ticket.passengerId,
      title,
      body,
      type: 'scheduled_ticket_validated',
      scheduledTripId: res.trip.id,
      scheduledBookingId: res.ticket.bookingId,
      scheduledTicketId: res.ticket.id,
    }).catch(() => {});
    dispatchOneSignalPush({
      eventType: 'scheduled_ticket_validated',
      title,
      body,
      externalUserIds: [res.ticket.passengerId],
      tripId: res.trip.id,
      bookingId: res.ticket.bookingId,
      userRole: 'passenger',
      idempotencyKey: `sch_val_${res.ticket.id}`,
    }).catch(() => {});

    return res;
  };

  const handleToggleScheduledTripSeatBlock = async (params: {
    trip: ScheduledTrip;
    seatNumber: number;
  }): Promise<{
    trip: ScheduledTrip;
    seatNumber: number;
    nextStatus: 'available' | 'blocked';
  }> => {
    if (!currentUser || params.trip.driverId !== currentUser.uid) {
      throw new Error('Apenas o motorista responsável pode gerenciar os assentos desta viagem.');
    }

    if (envMode === 'sandbox') {
      const targetTrip = sandbox.scheduledTrips.find((t) => t.id === params.trip.id) || params.trip;
      if (
        targetTrip.status !== 'available' &&
        targetTrip.status !== 'partially_reserved' &&
        targetTrip.status !== 'full'
      ) {
        throw new Error(
          'Os assentos só podem ser bloqueados ou liberados antes do início da viagem.'
        );
      }

      const toggleRes = toggleDriverSeatBlockStatus({
        currentStatuses: resolveTripSeatStatuses(targetTrip),
        seatNumber: params.seatNumber,
        totalSeats: targetTrip.totalSeats,
      });

      if (!toggleRes.valid || !toggleRes.nextStatus || !toggleRes.action) {
        throw new Error(toggleRes.error || 'Não foi possível atualizar este assento.');
      }

      const nowIso = new Date().toISOString();
      const nextTripStatus = deriveScheduledTripStatusFromSeats({
        availableSeats: toggleRes.summary.availableCount,
        totalSeats: toggleRes.summary.totalSeats,
        seatStatuses: toggleRes.nextSeatStatuses,
      });
      const nextHistory = appendSeatHistory(
        targetTrip.seatHistory,
        [
          {
            at: nowIso,
            seatNumber: params.seatNumber,
            action: toggleRes.action,
            actorId: currentUser.uid,
            actorRole: 'driver',
            note:
              toggleRes.action === 'blocked'
                ? 'Assento bloqueado pelo motorista (indisponível para reserva)'
                : 'Assento liberado pelo motorista para reservas',
          },
        ],
        60
      );

      const updatedTrip: ScheduledTrip = {
        ...targetTrip,
        availableSeats: toggleRes.summary.availableCount,
        seatNumbers: toggleRes.summary.seatNumbers,
        availableSeatNumbers: toggleRes.summary.availableSeatNumbers,
        blockedSeatNumbers: toggleRes.summary.blockedSeatNumbers,
        seatStatuses: toggleRes.nextSeatStatuses,
        seatHistory: nextHistory,
        status: nextTripStatus,
        updatedAt: nowIso,
      };

      setSandbox((prev) => ({
        ...prev,
        scheduledTrips: prev.scheduledTrips.map((t) =>
          t.id === targetTrip.id ? updatedTrip : t
        ),
      }));

      return {
        trip: updatedTrip,
        seatNumber: params.seatNumber,
        nextStatus: toggleRes.nextStatus,
      };
    }

    return updateScheduledTripSeatAvailabilityAtomic({
      tripId: params.trip.id,
      driverId: currentUser.uid,
      seatNumber: params.seatNumber,
    });
  };

  const handleSendScheduledChatMessage = async (
    chat: ScheduledTripChat,
    rawText: string
  ) => {
    if (!currentUser) throw new Error('Faça login para enviar mensagens.');
    const check = validateChatMessageText(rawText);
    if (!check.valid) {
      throw new Error(check.error || 'Digite uma mensagem válida.');
    }
    if (chat.status !== 'active') {
      throw new Error('Esta conversa já foi encerrada.');
    }

    const senderRole: 'passenger' | 'driver' =
      currentUser.uid === chat.driverId ? 'driver' : 'passenger';
    const recipientId = senderRole === 'driver' ? chat.passengerId : chat.driverId;

    if (envMode === 'sandbox') {
      const nowIso = new Date().toISOString();
      const newMsg: ScheduledTripMessage = {
        id: generateSafeId('smsg'),
        chatId: chat.id,
        tripId: chat.tripId,
        bookingId: chat.bookingId,
        driverId: chat.driverId,
        passengerId: chat.passengerId,
        senderId: currentUser.uid,
        senderName: currentUser.name,
        senderRole,
        text: check.sanitized,
        createdAt: nowIso,
      };
      const chatNotif: AppNotification = {
        id: generateSafeId('notif'),
        userId: recipientId,
        title: `Mensagem de ${currentUser.name.split(' ')[0]}`,
        body: check.sanitized,
        type: 'scheduled_trip_chat',
        scheduledTripId: chat.tripId,
        scheduledBookingId: chat.bookingId,
        scheduledChatId: chat.id,
        read: false,
        createdAt: nowIso,
        expiresAt: computeNotificationExpiresAtIso(),
      };
      setSandbox((prev) => ({
        ...prev,
        scheduledTripMessages: [...prev.scheduledTripMessages, newMsg],
        scheduledTripChats: prev.scheduledTripChats.map((c) =>
          c.id === chat.id
            ? {
                ...c,
                lastMessageText: check.sanitized,
                lastMessageAt: nowIso,
                lastMessageSenderId: currentUser.uid,
                unreadByDriver:
                  senderRole === 'passenger' ? (c.unreadByDriver || 0) + 1 : c.unreadByDriver,
                unreadByPassenger:
                  senderRole === 'driver' ? (c.unreadByPassenger || 0) + 1 : c.unreadByPassenger,
                updatedAt: nowIso,
              }
            : c
        ),
        notifications: [chatNotif, ...prev.notifications],
      }));
      return;
    }

    const msgId = await sendScheduledChatMessage({
      chat,
      senderId: currentUser.uid,
      senderName: currentUser.name,
      senderRole,
      text: check.sanitized,
    });

    const title = `Mensagem de ${currentUser.name.split(' ')[0]}`;
    createNotificationRecord({
      userId: recipientId,
      title,
      body: check.sanitized,
      type: 'scheduled_trip_chat',
      scheduledTripId: chat.tripId,
      scheduledBookingId: chat.bookingId,
      scheduledChatId: chat.id,
    }).catch(() => {});
    dispatchOneSignalPush({
      eventType: 'scheduled_trip_chat',
      title,
      body: check.sanitized,
      externalUserIds: [recipientId],
      tripId: chat.tripId,
      bookingId: chat.bookingId,
      chatId: chat.id,
      userRole: recipientId === chat.driverId ? 'driver' : 'passenger',
      idempotencyKey: `sch_chat_${chat.id}_${msgId}`,
    }).catch(() => {});
  };

  const handleMarkScheduledChatRead = async (chatId: string) => {
    if (!currentUser) return;
    if (envMode === 'sandbox') {
      setSandbox((prev) => ({
        ...prev,
        scheduledTripChats: prev.scheduledTripChats.map((c) => {
          if (c.id !== chatId) return c;
          const isDriver = c.driverId === currentUser.uid;
          return {
            ...c,
            ...(isDriver ? { unreadByDriver: 0 } : { unreadByPassenger: 0 }),
          };
        }),
      }));
      return;
    }
    const target = fbScheduledChats.find((c) => c.id === chatId);
    const role: 'passenger' | 'driver' =
      target?.driverId === currentUser.uid || activeRole === 'driver' ? 'driver' : 'passenger';
    await markScheduledChatRead(chatId, role);
  };

  const handleOpenScheduledNotification = (notif: AppNotification) => {
    if (activeRole === 'passenger') {
      setPassengerTabSignal((prev) => ({
        tab: 'scheduled',
        seq: (prev?.seq ?? 0) + 1,
      }));
      setPassengerScheduledFocus((prev) => ({
        tripId: notif.scheduledTripId,
        bookingId: notif.scheduledBookingId,
        chatId: notif.scheduledChatId,
        seq: (prev?.seq ?? 0) + 1,
      }));
    } else if (activeRole === 'driver') {
      setDriverTabSignal((prev) => ({
        tab: 'scheduled',
        seq: (prev?.seq ?? 0) + 1,
      }));
      setDriverScheduledFocus((prev) => ({
        tripId: notif.scheduledTripId,
        bookingId: notif.scheduledBookingId,
        chatId: notif.scheduledChatId,
        seq: (prev?.seq ?? 0) + 1,
      }));
    }
  };

  const handleSubmitRating = async (params: {
    rideId: string;
    driverId: string;
    score: number;
    comment: string;
  }) => {
    if (!currentUser) {
      throw new Error('Faça login novamente para enviar sua avaliação.');
    }
    if (envMode === 'sandbox') {
      const targetRide = sandbox.rides.find((r) => r.id === params.rideId);
      const validation = validateBidirectionalRatingInput({
        callerUid: currentUser.uid,
        rideId: params.rideId,
        raterRole: 'passenger',
        passengerId: currentUser.uid,
        driverId: params.driverId,
        rideStatus: targetRide?.status || 'requested',
        ridePassengerId: targetRide?.passengerId || '',
        rideDriverId: targetRide?.driverId,
        score: params.score,
        alreadyRatedFlag: Boolean(
          targetRide?.rated ||
            targetRide?.passengerRated ||
            sandbox.ratings.some((r) => r.id === `rat_p_${params.rideId}`)
        ),
      });
      if (!validation.allowed) {
        throw new Error(validation.reason || 'Não foi possível validar sua avaliação.');
      }

      const nowIso = new Date().toISOString();
      const ratingId = validation.ratingId;
      setSandbox((prev) => {
        if (prev.ratings.some((r) => r.id === ratingId)) {
          return prev;
        }
        const newRating: RatingRecord = {
          id: ratingId,
          rideId: params.rideId,
          passengerId: currentUser.uid,
          driverId: params.driverId,
          raterRole: 'passenger',
          targetUserId: params.driverId,
          raterName: currentUser.name,
          score: validation.safeScore,
          comment: params.comment.trim().slice(0, 400),
          createdAt: nowIso,
        };
        const allDriverRatings = [
          newRating,
          ...prev.ratings.filter(
            (r) => r.driverId === params.driverId && (r.raterRole || 'passenger') === 'passenger'
          ),
        ];
        const avg =
          allDriverRatings.reduce((s, r) => s + r.score, 0) / allDriverRatings.length;
        const nextAvg = Number(avg.toFixed(2));
        const otherSummaries = prev.userRatings.filter((u) => u.uid !== params.driverId);
        return {
          ...prev,
          ratings: [newRating, ...prev.ratings],
          userRatings: [
            {
              uid: params.driverId,
              averageRating: nextAvg,
              totalRatings: allDriverRatings.length,
              updatedAt: nowIso,
            },
            ...otherSummaries,
          ],
          rides: prev.rides.map((r) =>
            r.id === params.rideId ? { ...r, rated: true, passengerRated: true } : r
          ),
          drivers: prev.drivers.map((d) =>
            d.uid === params.driverId ? { ...d, rating: nextAvg } : d
          ),
        };
      });
      return;
    }

    const localRide = [...fbPassengerRides, ...fbAdminRides].find((r) => r.id === params.rideId);
    if (localRide) {
      const precheck = validateBidirectionalRatingInput({
        callerUid: currentUser.uid,
        rideId: params.rideId,
        raterRole: 'passenger',
        passengerId: currentUser.uid,
        driverId: params.driverId,
        rideStatus: localRide.status,
        ridePassengerId: localRide.passengerId,
        rideDriverId: localRide.driverId,
        score: params.score,
        alreadyRatedFlag: Boolean(localRide.rated || localRide.passengerRated),
      });
      if (!precheck.allowed) {
        throw new Error(precheck.reason || 'Não foi possível validar sua avaliação.');
      }
    }

    await submitBidirectionalRating({
      rideId: params.rideId,
      passengerId: currentUser.uid,
      driverId: params.driverId,
      raterRole: 'passenger',
      raterName: currentUser.name,
      score: params.score,
      comment: params.comment,
    });
  };

  const handleSubmitPassengerRating = async (params: {
    rideId: string;
    passengerId: string;
    score: number;
    comment: string;
  }) => {
    if (!currentUser) {
      throw new Error('Faça login novamente para enviar sua avaliação.');
    }
    if (envMode === 'sandbox') {
      const targetRide = sandbox.rides.find((r) => r.id === params.rideId);
      const validation = validateBidirectionalRatingInput({
        callerUid: currentUser.uid,
        rideId: params.rideId,
        raterRole: 'driver',
        passengerId: params.passengerId,
        driverId: currentUser.uid,
        rideStatus: targetRide?.status || 'requested',
        ridePassengerId: targetRide?.passengerId || '',
        rideDriverId: targetRide?.driverId,
        score: params.score,
        alreadyRatedFlag: Boolean(
          targetRide?.driverRated ||
            sandbox.ratings.some((r) => r.id === `rat_d_${params.rideId}`)
        ),
      });
      if (!validation.allowed) {
        throw new Error(validation.reason || 'Não foi possível validar sua avaliação.');
      }

      const nowIso = new Date().toISOString();
      const ratingId = validation.ratingId;
      setSandbox((prev) => {
        if (prev.ratings.some((r) => r.id === ratingId)) {
          return prev;
        }
        const newRating: RatingRecord = {
          id: ratingId,
          rideId: params.rideId,
          passengerId: params.passengerId,
          driverId: currentUser.uid,
          raterRole: 'driver',
          targetUserId: params.passengerId,
          raterName: currentUser.name,
          score: validation.safeScore,
          comment: params.comment.trim().slice(0, 400),
          createdAt: nowIso,
        };
        const allPassengerRatings = [
          newRating,
          ...prev.ratings.filter(
            (r) => r.passengerId === params.passengerId && r.raterRole === 'driver'
          ),
        ];
        const avg = Number(
          (
            allPassengerRatings.reduce((s, r) => s + r.score, 0) /
            allPassengerRatings.length
          ).toFixed(2)
        );
        const otherSummaries = prev.userRatings.filter((u) => u.uid !== params.passengerId);
        return {
          ...prev,
          ratings: [newRating, ...prev.ratings],
          userRatings: [
            {
              uid: params.passengerId,
              averageRating: avg,
              totalRatings: allPassengerRatings.length,
              updatedAt: nowIso,
            },
            ...otherSummaries,
          ],
          rides: prev.rides.map((r) =>
            r.id === params.rideId ? { ...r, driverRated: true } : r
          ),
        };
      });
      return;
    }

    const localRide = [...fbDriverRides, ...fbAdminRides].find((r) => r.id === params.rideId);
    if (localRide) {
      const precheck = validateBidirectionalRatingInput({
        callerUid: currentUser.uid,
        rideId: params.rideId,
        raterRole: 'driver',
        passengerId: params.passengerId,
        driverId: currentUser.uid,
        rideStatus: localRide.status,
        ridePassengerId: localRide.passengerId,
        rideDriverId: localRide.driverId,
        score: params.score,
        alreadyRatedFlag: Boolean(localRide.driverRated),
      });
      if (!precheck.allowed) {
        throw new Error(precheck.reason || 'Não foi possível validar sua avaliação.');
      }
    }

    await submitBidirectionalRating({
      rideId: params.rideId,
      passengerId: params.passengerId,
      driverId: currentUser.uid,
      raterRole: 'driver',
      raterName: currentUser.name,
      score: params.score,
      comment: params.comment,
    });
  };

  const handleToggleDriverOnline = async (
    online: boolean,
    location?: { lat: number; lng: number },
    gpsActive = true
  ) => {
    if (!currentUser) return;
    if (online && !canDriverOperate(currentDriver, currentUser)) {
      throw new Error(
        'Seu cadastro de motorista ainda não foi aprovado ou está temporariamente restrito.'
      );
    }

    const safeLocation = sanitizeDriverCoordinates(location);

    syncMedianBackgroundLocation({ enabled: online, inActiveRide: false });

    if (envMode === 'sandbox') {
      setSandbox((prev) => ({
        ...prev,
        drivers: prev.drivers.map((d) =>
          d.uid === currentUser.uid
            ? {
                ...d,
                online,
                available: online,
                currentLocation: online
                  ? safeLocation
                    ? { ...safeLocation, updatedAt: new Date().toISOString() }
                    : d.currentLocation
                  : undefined,
                updatedAt: new Date().toISOString(),
              }
            : d
        ),
      }));
      return;
    }
    setMedianKeepScreenOn(online);
    updateDriverOnlinePushTag(online).catch(() => {});
    await setDriverOnlineStatus(currentUser.uid, online, online ? safeLocation : undefined);
    if (!online) {
      await clearActiveDriverPresence(currentUser.uid).catch(() => {});
    } else if (safeLocation) {
      const vehicleLabel = currentVehicle
        ? `${currentVehicle.brand} ${currentVehicle.model} · ${currentVehicle.color}`
        : 'Motorista PiraMobi';
      syncActiveDriverPresence({
        uid: currentUser.uid,
        online,
        available: online,
        gpsActive: online && gpsActive,
        lat: safeLocation.lat,
        lng: safeLocation.lng,
        vehicleType: currentVehicle?.vehicleType || 'car',
        vehicleLabel,
      }).catch(() => {});
    }
  };

  const handleSyncDriverGps = async (
    location: { lat: number; lng: number },
    gpsActive: boolean
  ) => {
    if (!currentUser || activeRole !== 'driver' || !currentDriver.online) return;
    if (!canDriverOperate(currentDriver, currentUser)) return;
    const nowMs = Date.now();
    const prevPresence = lastDriverPresenceRef.current;
    if (prevPresence) {
      const movedMeters = calculateDirectDistanceMeters(prevPresence, location);
      const elapsedMs = nowMs - prevPresence.atMs;
      // Avoid redundant Firestore presence writes when idle/stationary
      if (movedMeters < 50 && elapsedMs < 45_000 && prevPresence.gpsActive === gpsActive) {
        return;
      }
    }
    lastDriverPresenceRef.current = {
      lat: location.lat,
      lng: location.lng,
      gpsActive,
      atMs: nowMs,
    };
    if (envMode === 'sandbox') {
      setSandbox((prev) => ({
        ...prev,
        drivers: prev.drivers.map((d) =>
          d.uid === currentUser.uid
            ? {
                ...d,
                currentLocation: { ...location, updatedAt: new Date().toISOString() },
                updatedAt: new Date().toISOString(),
              }
            : d
        ),
      }));
      return;
    }
    const vehicleLabel = currentVehicle
      ? `${currentVehicle.brand} ${currentVehicle.model} · ${currentVehicle.color}`
      : 'Motorista PiraMobi';
    await syncActiveDriverPresence({
      uid: currentUser.uid,
      online: true,
      available: currentDriver.available,
      gpsActive,
      lat: location.lat,
      lng: location.lng,
      vehicleType: currentVehicle?.vehicleType || 'car',
      vehicleLabel,
    });
  };

  const handleSaveVehicle = async (vehicleData: Omit<Vehicle, 'id' | 'driverId'>) => {
    if (!currentUser) return;
    const vehicleType: VehicleCategory =
      vehicleData.vehicleType === 'moto'
        ? 'moto'
        : vehicleData.vehicleType === 'van'
          ? 'van'
          : 'car';
    const existingForCategory = currentDriverVehicles.find(
      (v) => v.driverId === currentUser.uid && v.vehicleType === vehicleType
    );

    if (envMode === 'sandbox') {
      const nowIso = new Date().toISOString();
      const targetId = existingForCategory?.id || `veh_${vehicleType}_${currentUser.uid}`;
      const nextVehicle: Vehicle = {
        id: targetId,
        driverId: currentUser.uid,
        vehicleType,
        brand: vehicleData.brand.trim(),
        model: vehicleData.model.trim(),
        color: vehicleData.color.trim(),
        plate: vehicleData.plate.toUpperCase().trim(),
        year: Number(vehicleData.year),
      };
      const summary = formatVehicleSummary(nextVehicle);
      setSandbox((prev) => {
        const exists = prev.vehicles.some((v) => v.id === targetId);
        const updatedVehicles = exists
          ? prev.vehicles.map((v) => (v.id === targetId ? nextVehicle : v))
          : [...prev.vehicles, nextVehicle];
        return {
          ...prev,
          vehicles: updatedVehicles,
          drivers: prev.drivers.map((d) => {
            if (d.uid !== currentUser.uid) return d;
            const currentActive = d.activeVehicleType || vehicleType;
            const shouldUpdateActive = !d.activeVehicleType || currentActive === vehicleType;
            return {
              ...d,
              carVehicleId: vehicleType === 'car' ? targetId : d.carVehicleId,
              motoVehicleId: vehicleType === 'moto' ? targetId : d.motoVehicleId,
              vanVehicleId: vehicleType === 'van' ? targetId : d.vanVehicleId,
              activeVehicleType: currentActive,
              vehicleId: shouldUpdateActive ? targetId : d.vehicleId,
              vehicleSummary: shouldUpdateActive ? summary : d.vehicleSummary,
              updatedAt: nowIso,
            };
          }),
        };
      });
      return;
    }

    await saveDriverAndVehicle({
      uid: currentUser.uid,
      name: currentUser.name,
      photoURL: currentUser.photoURL,
      vehicle: { ...vehicleData, vehicleType },
      existingVehicleId: existingForCategory?.id,
    });
  };

  const handleSwitchVehicleMode = async (
    targetType: VehicleCategory,
    hasActiveRide: boolean
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser) return { ok: false, error: 'Sessão inválida.' };
    const { car, moto, van } = activeVehicleResolution;
    const validation = canSwitchVehicleMode({
      targetType,
      carVehicle: car,
      motoVehicle: moto,
      vanVehicle: van,
      hasActiveRide,
    });
    if (!validation.allowed) {
      return { ok: false, error: validation.reason };
    }
    const targetVehicle =
      targetType === 'moto' ? moto : targetType === 'van' ? van : car;
    if (!targetVehicle) {
      return { ok: false, error: 'Veículo não encontrado.' };
    }

    if (envMode === 'sandbox') {
      const nowIso = new Date().toISOString();
      const summary = formatVehicleSummary(targetVehicle);
      setSandbox((prev) => ({
        ...prev,
        drivers: prev.drivers.map((d) =>
          d.uid === currentUser.uid
            ? {
                ...d,
                activeVehicleType: targetType,
                vehicleId: targetVehicle.id,
                vehicleSummary: summary,
                updatedAt: nowIso,
              }
            : d
        ),
      }));
      return { ok: true };
    }

    await switchDriverActiveVehicle({
      uid: currentUser.uid,
      targetType,
      vehicle: targetVehicle,
      isOnline: Boolean(currentDriver.online),
    });
    return { ok: true };
  };

  const handleUpdateDriverPixKey = async (pixKey: string) => {
    if (!currentUser) return;
    const cleanKey = sanitizePixKey(pixKey);
    if (envMode === 'sandbox') {
      setSandbox((prev) => ({
        ...prev,
        drivers: prev.drivers.map((d) =>
          d.uid === currentUser.uid
            ? { ...d, pixKey: cleanKey, updatedAt: new Date().toISOString() }
            : d
        ),
      }));
      return;
    }
    await updateDriverPixKey(currentUser.uid, cleanKey);
  };

  const handleReportCommissionPayment = async (params: {
    commissionIds: string[];
    paymentNote?: string;
  }) => {
    if (!currentUser || params.commissionIds.length === 0) return;
    const idSet = new Set(params.commissionIds);
    const nowIso = new Date().toISOString();

    if (envMode === 'sandbox') {
      setSandbox((prev) => {
        const nextCommissions = prev.driverCommissions.map((c) =>
          idSet.has(c.id) && c.driverId === currentUser.uid && c.status === 'pending'
            ? {
                ...c,
                status: 'awaiting_confirmation' as const,
                driverReportedPaidAt: nowIso,
                driverPaymentNote: params.paymentNote?.trim() || c.driverPaymentNote,
                updatedAt: nowIso,
              }
            : c
        );
        const driverStmts = buildDriverMonthlyStatementsFromRecords({
          driverId: currentUser.uid,
          driverName: currentUser.name,
          records: nextCommissions.filter((c) => c.driverId === currentUser.uid),
          existingStatements: prev.driverMonthlyStatements.filter(
            (s) => s.driverId === currentUser.uid
          ),
          commissionRateDefault: prev.settings.commissionPercent ?? DEFAULT_COMMISSION_PERCENT,
        });
        return {
          ...prev,
          driverCommissions: nextCommissions,
          driverMonthlyStatements: [
            ...driverStmts,
            ...prev.driverMonthlyStatements.filter((s) => s.driverId !== currentUser.uid),
          ],
        };
      });
      return;
    }

    await reportDriverCommissionPayment({
      commissionIds: params.commissionIds,
      driverId: currentUser.uid,
      driverName: currentUser.name,
      paymentNote: params.paymentNote,
      allDriverRecords: fbDriverCommissions,
      existingStatements: fbDriverStatements,
    });
  };

  const handleConfirmCommissionPayment = async (params: {
    commissionIds: string[];
    driverId: string;
    driverName: string;
  }) => {
    if (!currentUser || params.commissionIds.length === 0) return;
    const idSet = new Set(params.commissionIds);
    const nowIso = new Date().toISOString();

    if (envMode === 'sandbox') {
      setSandbox((prev) => {
        let confirmedTotal = 0;
        const nextCommissions = prev.driverCommissions.map((c) => {
          if (idSet.has(c.id) && c.driverId === params.driverId && c.status !== 'paid') {
            confirmedTotal += c.commissionAmount;
            return {
              ...c,
              status: 'paid' as const,
              paidAt: nowIso,
              confirmedBy: currentUser.uid,
              confirmedByName: currentUser.name,
              updatedAt: nowIso,
            };
          }
          return c;
        });
        const driverStmts = buildDriverMonthlyStatementsFromRecords({
          driverId: params.driverId,
          driverName: params.driverName,
          records: nextCommissions.filter((c) => c.driverId === params.driverId),
          existingStatements: prev.driverMonthlyStatements.filter(
            (s) => s.driverId === params.driverId
          ),
          commissionRateDefault: prev.settings.commissionPercent ?? DEFAULT_COMMISSION_PERCENT,
        });
        const log: AdminAuditLog = {
          id: generateSafeId('aud'),
          actionType: 'commission_paid_confirmed',
          targetUserId: params.driverId,
          targetUserName: params.driverName,
          relatedId: params.commissionIds[0],
          adminId: currentUser.uid,
          adminEmail: currentUser.email,
          summary: `Recebimento Pix de comissão confirmado para ${params.driverName} (R$ ${confirmedTotal.toFixed(2)}).`,
          details: `${params.commissionIds.length} lançamento(s) marcado(s) como pago(s).`,
          createdAt: nowIso,
        };
        const driverNotif: AppNotification = {
          id: generateSafeId('notif'),
          userId: params.driverId,
          title: 'Repasse Pix confirmado',
          body: `Seu repasse de R$ ${confirmedTotal.toFixed(2).replace('.', ',')} referente à comissão do PiraMobi foi confirmado pela administração.`,
          type: 'commission_confirmed',
          read: false,
          createdAt: nowIso,
          expiresAt: computeNotificationExpiresAtIso(),
        };
        return {
          ...prev,
          driverCommissions: nextCommissions,
          driverMonthlyStatements: [
            ...driverStmts,
            ...prev.driverMonthlyStatements.filter((s) => s.driverId !== params.driverId),
          ],
          adminAuditLogs: [log, ...prev.adminAuditLogs],
          notifications: [driverNotif, ...prev.notifications],
        };
      });
      return;
    }

    const driverRecords = fbAdminCommissions.filter((c) => c.driverId === params.driverId);
    const driverStmts = fbAdminStatements.filter((s) => s.driverId === params.driverId);
    const confirmedTotal = driverRecords
      .filter((c) => idSet.has(c.id))
      .reduce((acc, c) => acc + c.commissionAmount, 0);

    await confirmCommissionPaymentAdmin({
      commissionIds: params.commissionIds,
      driverId: params.driverId,
      driverName: params.driverName,
      adminId: currentUser.uid,
      adminEmail: currentUser.email,
      adminName: currentUser.name,
      allDriverRecords: driverRecords,
      existingStatements: driverStmts,
    });

    const notifTitle = 'Repasse Pix confirmado';
    const notifBody = `Seu repasse de R$ ${confirmedTotal.toFixed(2).replace('.', ',')} referente à comissão do PiraMobi foi confirmado pela administração.`;
    await createNotificationRecord({
      userId: params.driverId,
      title: notifTitle,
      body: notifBody,
      type: 'commission_confirmed',
    }).catch(() => {});
    dispatchOneSignalPush({
      eventType: 'commission_confirmed',
      title: notifTitle,
      body: notifBody,
      externalUserIds: [params.driverId],
      userRole: 'driver',
    }).catch(() => {});
  };

  const handleUpdateProfile = async (updates: { name: string; phone: string }) => {
    if (!currentUser) return;
    if (envMode === 'sandbox') {
      setSandbox((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.uid === currentUser.uid ? { ...u, ...updates } : u
        ),
      }));
      return;
    }
    await updateUserProfileDoc(currentUser.uid, updates);
    const fresh = await fetchUserProfile(currentUser.uid);
    setFbProfile(fresh);
  };

  const handleMarkNotificationRead = async (id: string) => {
    if (envMode === 'sandbox') {
      setSandbox((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) =>
          n.id === id ? { ...n, read: true } : n
        ),
      }));
      return;
    }
    await markNotificationRead(id);
  };

  const handleMarkAllNotificationsRead = async (ids: string[]) => {
    if (ids.length === 0) return;
    if (envMode === 'sandbox') {
      const idSet = new Set(ids);
      setSandbox((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) =>
          idSet.has(n.id) ? { ...n, read: true } : n
        ),
      }));
      return;
    }
    await markAllNotificationsRead(ids);
  };

  const handleRegisterPushToken = async () => {
    if (!currentUser) return;
    const permRes = await requestOneSignalPushPermission();
    const synced = await syncOneSignalUser({
      uid: currentUser.uid,
      role: currentUser.role,
      online: currentUser.role === 'driver' ? currentDriver.online : false,
    });

    const browserGranted =
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted';
    if (permRes.granted || browserGranted || isMedianApp()) {
      lockPushInStorage();
    }
    setPushPromptDismissed(true);

    const platform = isMedianApp() ? 'android' : 'web';
    const token =
      synced.subscriptionId ||
      permRes.subscriptionId ||
      `onesignal-${platform}-${currentUser.uid.slice(0, 8)}-${Date.now().toString(36)}`;

    if (envMode === 'sandbox') {
      setSandbox((prev) => ({
        ...prev,
        pushTokens: [
          {
            id: generateSafeId('tok'),
            userId: currentUser.uid,
            token,
            platform,
            active: true,
            registeredAt: new Date().toISOString(),
          },
          ...prev.pushTokens.filter((t) => t.token !== token),
        ],
      }));
      return;
    }
    await registerDevicePushToken(currentUser.uid, token, platform);
  };

  const handleRegisterExpoToken = async (deviceToken: string) => {
    if (!currentUser) return;
    const cleanToken = deviceToken.trim();
    if (envMode === 'sandbox') {
      setSandbox((prev) => ({
        ...prev,
        pushTokens: [
          {
            id: generateSafeId('tok'),
            userId: currentUser.uid,
            token: cleanToken,
            platform: 'android',
            active: true,
            registeredAt: new Date().toISOString(),
          },
          ...prev.pushTokens.filter((t) => t.token !== cleanToken),
        ],
      }));
      return;
    }
    await registerDevicePushToken(currentUser.uid, cleanToken, 'android');
  };

  const handleSendTestPush = async (): Promise<{ ok: boolean; message: string }> => {
    if (!currentUser) {
      return { ok: false, message: 'Faça login para testar notificações push.' };
    }
    const title = 'PiraMobi · Teste de Alerta';
    const body = `Olá ${currentUser.name.split(' ')[0]}, seus alertas de corrida em Pirapemas - MA estão ativos!`;

    setPushToast({ title, body });
    const browserSent = showBrowserPushNotification(title, body);

    const oneSignalRes = await dispatchOneSignalPush({
      eventType: 'test',
      title,
      body,
      externalUserIds: [currentUser.uid],
    });

    if (oneSignalRes.ok && oneSignalRes.delivered) {
      return {
        ok: true,
        message: 'Alerta de teste enviado com sucesso para o seu aparelho!',
      };
    }

    return {
      ok: true,
      message: browserSent ? 'Alerta exibido neste aparelho!' : 'Alerta exibido no aplicativo!',
    };
  };

  const handleSendBroadcastPush = async (params: {
    audience: PushTargetAudience;
    title: string;
    body: string;
  }): Promise<{ ok: boolean; message: string }> => {
    if (envMode === 'sandbox') {
      const nowIso = new Date().toISOString();
      const targetUsers = sandbox.users.filter((u) => {
        if (params.audience === 'all') return true;
        if (params.audience === 'online_drivers') {
          return sandbox.drivers.some((d) => d.uid === u.uid && d.online);
        }
        return u.role === params.audience;
      });
      setSandbox((prev) => ({
        ...prev,
        notifications: [
          ...targetUsers.map((u) => ({
            id: generateSafeId('notif'),
            userId: u.uid,
            title: params.title,
            body: params.body,
            type: 'admin_broadcast' as const,
            read: false,
            createdAt: nowIso,
            expiresAt: computeNotificationExpiresAtIso(),
          })),
          ...prev.notifications,
        ],
      }));
      setPushToast({ title: params.title, body: params.body });
      return {
        ok: true,
        message: `Comunicado enviado no Sandbox para ${targetUsers.length} usuário(s) (sininho e alerta ao vivo).`,
      };
    }

    const onlineDriverIds = new Set(
      fbAdminDrivers
        .filter((d) => d.online && d.approvalStatus === 'approved')
        .map((d) => d.uid)
    );
    const targetUserIds = fbAdminUsers
      .filter((u) => {
        if (u.active === false) return false;
        if (params.audience === 'all') return true;
        if (params.audience === 'online_drivers') return onlineDriverIds.has(u.uid);
        return u.role === params.audience;
      })
      .map((u) => u.uid);

    const [oneSignalRes, inAppCount] = await Promise.all([
      dispatchOneSignalPush({
        eventType: 'broadcast',
        title: params.title,
        body: params.body,
        targetAudience: params.audience,
      }),
      createBatchAdminNotifications({
        userIds: targetUserIds,
        title: params.title,
        body: params.body,
        type: 'admin_broadcast',
      }),
    ]);

    if (oneSignalRes.ok && oneSignalRes.delivered) {
      return {
        ok: true,
        message: `Comunicado enviado: ${inAppCount} alerta(s) no sininho do app + ${oneSignalRes.recipients ?? 0} dispositivo(s) via OneSignal.`,
      };
    }

    if (inAppCount > 0) {
      return {
        ok: true,
        message: `Notificação salva no sininho para ${inAppCount} usuário(s). OneSignal: ${oneSignalRes.error || 'não entregue a dispositivos externos'}.`,
      };
    }

    return {
      ok: false,
      message: oneSignalRes.error || 'Não foi possível enviar o comunicado.',
    };
  };

  const handleSubmitReport = async (payload: {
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
  }) => {
    if (!payload.reporterId || !payload.reportedUserId) {
      throw new Error('Identificação dos envolvidos é obrigatória para registrar denúncia.');
    }
    if (envMode === 'sandbox') {
      const nowIso = new Date().toISOString();
      const newReport: ReportRecord = {
        id: generateSafeId('rep'),
        ...payload,
        status: 'open',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setSandbox((prev) => ({
        ...prev,
        reports: [newReport, ...prev.reports],
      }));
      return;
    }
    await submitReport(payload);
  };

  const handleReviewDriverApproval = async (params: {
    driverId: string;
    driverName: string;
    decision: Exclude<DriverApprovalStatus, 'pending_approval'>;
    notes?: string;
  }) => {
    if (!currentUser) return;
    const nowIso = new Date().toISOString();

    if (envMode === 'sandbox') {
      setSandbox((prev) => {
        const targetDriver = prev.drivers.find((d) => d.uid === params.driverId);
        const alreadyApprovedSameVersion =
          params.decision === 'approved' &&
          targetDriver?.approvalStatus === 'approved' &&
          sentApprovalNotifRef.current.has(`sb_${params.driverId}`);

        const nextNotifs =
          params.decision === 'approved' && !alreadyApprovedSameVersion
            ? (sentApprovalNotifRef.current.add(`sb_${params.driverId}`),
              [
                {
                  id: generateSafeId('notif'),
                  userId: params.driverId,
                  title: DRIVER_APPROVED_PUSH_TITLE,
                  body: DRIVER_APPROVED_PUSH_BODY,
                  type: 'driver_approved' as const,
                  read: false,
                  createdAt: nowIso,
                  expiresAt: computeNotificationExpiresAtIso(),
                },
                ...prev.notifications,
              ])
            : prev.notifications;

        if (params.decision !== 'approved') {
          sentApprovalNotifRef.current.delete(`sb_${params.driverId}`);
        }

        const log: AdminAuditLog = {
          id: generateSafeId('aud'),
          actionType:
            params.decision === 'approved'
              ? 'driver_approved'
              : params.decision === 'rejected'
                ? 'driver_rejected'
                : 'driver_correction_requested',
          targetUserId: params.driverId,
          targetUserName: params.driverName,
          relatedId: params.driverId,
          adminId: currentUser.uid,
          adminEmail: currentUser.email,
          summary:
            params.decision === 'approved'
              ? `Motorista ${params.driverName} aprovado para operar no PiraMobi.`
              : params.decision === 'rejected'
                ? `Cadastro do motorista ${params.driverName} rejeitado.`
                : `Solicitada correção de cadastro para ${params.driverName}.`,
          details: params.notes || '',
          createdAt: nowIso,
        };

        return {
          ...prev,
          drivers: prev.drivers.map((d) =>
            d.uid === params.driverId
              ? {
                  ...d,
                  approvalStatus: params.decision,
                  reviewedAt: nowIso,
                  reviewedBy: currentUser.uid,
                  reviewedByName: currentUser.name,
                  reviewNotes: params.notes || '',
                  online: params.decision === 'approved' ? d.online : false,
                  available: params.decision === 'approved' ? d.available : false,
                  updatedAt: nowIso,
                }
              : d
          ),
          notifications: nextNotifs,
          adminAuditLogs: [log, ...prev.adminAuditLogs],
        };
      });
      return;
    }

    const existingDriver = fbAdminDrivers.find((d) => d.uid === params.driverId);
    const wasAlreadyApproved = existingDriver?.approvalStatus === 'approved';

    await reviewDriverApproval({
      driverId: params.driverId,
      driverName: params.driverName,
      decision: params.decision,
      adminId: currentUser.uid,
      adminEmail: currentUser.email,
      adminName: currentUser.name,
      notes: params.notes,
    });

    if (params.decision === 'approved' && !wasAlreadyApproved) {
      const approvalKey = `fb_approved_${params.driverId}`;
      if (!sentApprovalNotifRef.current.has(approvalKey)) {
        sentApprovalNotifRef.current.add(approvalKey);
        await createNotificationRecord({
          userId: params.driverId,
          title: DRIVER_APPROVED_PUSH_TITLE,
          body: DRIVER_APPROVED_PUSH_BODY,
          type: 'driver_approved',
        }).catch(() => {});
        dispatchOneSignalPush(
          getApprovalPushPayload({
            driverId: params.driverId,
            reviewedAt: nowIso,
          })
        ).catch(() => {});
      }
    } else if (params.decision !== 'approved') {
      sentApprovalNotifRef.current.delete(`fb_approved_${params.driverId}`);
    }
  };

  const handleUpdateReportReview = async (params: {
    reportId: string;
    status: ReportStatus;
    adminNotes: string;
    targetUserId: string;
    targetUserName: string;
  }) => {
    if (!currentUser) return;
    if (envMode === 'sandbox') {
      const nowIso = new Date().toISOString();
      const log: AdminAuditLog = {
        id: generateSafeId('aud'),
        actionType: 'report_status_updated',
        targetUserId: params.targetUserId,
        targetUserName: params.targetUserName,
        relatedId: params.reportId,
        adminId: currentUser.uid,
        adminEmail: currentUser.email,
        summary: `Denúncia ${params.reportId} alterada para "${params.status}".`,
        details: params.adminNotes,
        createdAt: nowIso,
      };
      setSandbox((prev) => ({
        ...prev,
        reports: prev.reports.map((r) =>
          r.id === params.reportId
            ? {
                ...r,
                status: params.status,
                adminNotes: params.adminNotes,
                reviewedBy: currentUser.uid,
                reviewedByName: currentUser.name,
                reviewedAt: nowIso,
                updatedAt: nowIso,
              }
            : r
        ),
        adminAuditLogs: [log, ...prev.adminAuditLogs],
      }));
      return;
    }

    await updateReportReview({
      reportId: params.reportId,
      status: params.status,
      adminNotes: params.adminNotes,
      adminId: currentUser.uid,
      adminEmail: currentUser.email,
      adminName: currentUser.name,
      targetUserId: params.targetUserId,
      targetUserName: params.targetUserName,
    });
  };

  const handleApplyModerationPenalty = async (params: {
    targetUserId: string;
    targetUserName: string;
    targetRole: UserRole;
    penaltyType: ModerationPenaltyType | 'reactivate';
    reason: string;
    startsAtIso?: string;
    endsAtIso?: string;
    relatedReportId?: string;
  }) => {
    if (!currentUser) return;
    const nowIso = new Date().toISOString();

    if (envMode === 'sandbox') {
      const mapped =
        params.penaltyType === 'reactivate'
          ? {
              active: true,
              moderationStatus: 'active' as const,
              moderationReason: params.reason,
              moderationStartsAt: undefined,
              moderationEndsAt: undefined,
              moderationUpdatedAt: nowIso,
              moderationUpdatedBy: currentUser.uid,
            }
          : mapPenaltyToUserModeration({
              penaltyType: params.penaltyType,
              reason: params.reason,
              startsAt: params.startsAtIso,
              endsAt: params.endsAtIso,
              adminId: currentUser.uid,
              nowIso,
            });

      const log: AdminAuditLog = {
        id: generateSafeId('aud'),
        actionType:
          params.penaltyType === 'reactivate' ? 'account_reactivated' : 'penalty_applied',
        targetUserId: params.targetUserId,
        targetUserName: params.targetUserName,
        relatedId: params.relatedReportId || params.targetUserId,
        adminId: currentUser.uid,
        adminEmail: currentUser.email,
        summary:
          params.penaltyType === 'reactivate'
            ? `Conta de ${params.targetUserName} reativada pelo administrador.`
            : `Medida "${params.penaltyType}" aplicada a ${params.targetUserName}.`,
        details: params.reason,
        createdAt: nowIso,
      };

      const moderationNotif: AppNotification = {
        id: generateSafeId('notif'),
        userId: params.targetUserId,
        title:
          params.penaltyType === 'reactivate'
            ? 'Conta reativada no PiraMobi'
            : 'Comunicado administrativo da conta',
        body: params.reason,
        type: 'moderation_notice',
        read: false,
        createdAt: nowIso,
        expiresAt: computeNotificationExpiresAtIso(),
      };

      setSandbox((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.uid === params.targetUserId
            ? {
                ...u,
                active: mapped.active,
                moderationStatus: mapped.moderationStatus,
                moderationReason: mapped.moderationReason,
                moderationStartsAt: mapped.moderationStartsAt,
                moderationEndsAt: mapped.moderationEndsAt,
                moderationUpdatedAt: mapped.moderationUpdatedAt,
                moderationUpdatedBy: mapped.moderationUpdatedBy,
              }
            : u
        ),
        drivers: prev.drivers.map((d) =>
          d.uid === params.targetUserId && !mapped.active
            ? { ...d, online: false, available: false, updatedAt: nowIso }
            : d
        ),
        reports:
          params.relatedReportId && params.penaltyType !== 'reactivate'
            ? prev.reports.map((r) =>
                r.id === params.relatedReportId
                  ? {
                      ...r,
                      status: 'upheld' as ReportStatus,
                      penaltyApplied: params.penaltyType as ModerationPenaltyType,
                      penaltyStartsAt: params.startsAtIso,
                      penaltyEndsAt: params.endsAtIso,
                      reviewedBy: currentUser.uid,
                      reviewedByName: currentUser.name,
                      reviewedAt: nowIso,
                      updatedAt: nowIso,
                    }
                  : r
              )
            : prev.reports,
        notifications: [moderationNotif, ...prev.notifications],
        adminAuditLogs: [log, ...prev.adminAuditLogs],
      }));
      return;
    }

    await applyUserModerationPenalty({
      targetUserId: params.targetUserId,
      targetUserName: params.targetUserName,
      targetRole: params.targetRole,
      penaltyType: params.penaltyType,
      reason: params.reason,
      startsAtIso: params.startsAtIso,
      endsAtIso: params.endsAtIso,
      relatedReportId: params.relatedReportId,
      adminId: currentUser.uid,
      adminEmail: currentUser.email,
      adminName: currentUser.name,
    });

    await createNotificationRecord({
      userId: params.targetUserId,
      title:
        params.penaltyType === 'reactivate'
          ? 'Conta reativada no PiraMobi'
          : 'Comunicado administrativo da conta',
      body: params.reason,
      type: 'moderation_notice',
    }).catch(() => {});
  };

  const handleUpdateSettings = async (next: TariffSettings) => {
    const withAudit: TariffSettings = {
      ...next,
      maintenanceUpdatedBy: currentUser?.uid || next.maintenanceUpdatedBy,
    };
    if (envMode === 'sandbox') {
      setSandbox((prev) => ({
        ...prev,
        settings: {
          ...withAudit,
          maintenanceUpdatedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      }));
      return;
    }
    await saveTariffSettings(withAudit);
  };

  const handleToggleMaintenanceMode = async (enabled: boolean, message?: string) => {
    const nextMessage = (
      message ??
      currentSettings.maintenanceMessage ??
      DEFAULT_TARIFF_SETTINGS.maintenanceMessage ??
      ''
    )
      .trim()
      .slice(0, 300);
    if (envMode === 'sandbox') {
      const nowIso = new Date().toISOString();
      setSandbox((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          maintenanceMode: Boolean(enabled),
          maintenanceMessage: nextMessage || DEFAULT_TARIFF_SETTINGS.maintenanceMessage,
          maintenanceUpdatedAt: nowIso,
          maintenanceUpdatedBy: currentUser?.uid,
          updatedAt: nowIso,
        },
      }));
      return;
    }
    await updateMaintenanceSettings({
      enabled: Boolean(enabled),
      message: nextMessage || DEFAULT_TARIFF_SETTINGS.maintenanceMessage,
      updatedBy: currentUser?.uid,
    });
  };

  const handleToggleUserActive = async (uid: string, active: boolean) => {
    if (envMode === 'sandbox') {
      setSandbox((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.uid === uid
            ? {
                ...u,
                active,
                moderationStatus: active ? 'active' : 'suspended',
              }
            : u
        ),
      }));
      return;
    }
    await toggleUserActiveAdmin(uid, active);
  };

  // Stable callback & memoized data projections for Passenger/Driver workspaces (prevents child effect storms)
  const latestWorkspaceActionsRef = useRef({
    handleSyncApproachTracking,
    handleSyncDriverGps,
    handleCancelRide,
    handleAcceptRide,
    handleDeclineRide,
    handleAdvanceRideStatus,
    handleRequestRide,
    handleToggleDriverOnline,
  });
  latestWorkspaceActionsRef.current = {
    handleSyncApproachTracking,
    handleSyncDriverGps,
    handleCancelRide,
    handleAcceptRide,
    handleDeclineRide,
    handleAdvanceRideStatus,
    handleRequestRide,
    handleToggleDriverOnline,
  };

  const stableSyncApproachTracking = useCallback(
    (params: Parameters<typeof handleSyncApproachTracking>[0]) =>
      latestWorkspaceActionsRef.current.handleSyncApproachTracking(params),
    []
  );
  const stableSyncDriverGps = useCallback(
    (location: { lat: number; lng: number }, gpsActive: boolean) =>
      latestWorkspaceActionsRef.current.handleSyncDriverGps(location, gpsActive),
    []
  );
  const stableCancelPassengerRide = useCallback(
    (rideId: string, reason: string) =>
      latestWorkspaceActionsRef.current.handleCancelRide(rideId, reason, 'passenger'),
    []
  );
  const stableCancelDriverRide = useCallback(
    (rideId: string, reason: string) =>
      latestWorkspaceActionsRef.current.handleCancelRide(rideId, reason, 'driver'),
    []
  );
  const stableAcceptRide = useCallback(
    (rideId: string, location?: { lat: number; lng: number }) =>
      latestWorkspaceActionsRef.current.handleAcceptRide(rideId, location),
    []
  );
  const stableDeclineRide = useCallback(
    (rideId: string) => latestWorkspaceActionsRef.current.handleDeclineRide(rideId),
    []
  );
  const stableAdvanceRideStatus = useCallback(
    (ride: Ride, nextStatus: RideStatus, location?: { lat: number; lng: number }) =>
      latestWorkspaceActionsRef.current.handleAdvanceRideStatus(ride, nextStatus, location),
    []
  );
  const stableRequestRide = useCallback(
    (params: Parameters<typeof handleRequestRide>[0]) =>
      latestWorkspaceActionsRef.current.handleRequestRide(params),
    []
  );
  const stableToggleDriverOnline = useCallback(
    (online: boolean, location?: { lat: number; lng: number }, gpsActive?: boolean) =>
      latestWorkspaceActionsRef.current.handleToggleDriverOnline(online, location, gpsActive),
    []
  );

  const visibleSandboxRides = useMemo(
    () => partitionRidesByRetention(sandbox.rides, retentionNowMs).kept,
    [sandbox.rides, retentionNowMs]
  );
  const visibleFbPassengerRides = useMemo(
    () => partitionRidesByRetention(fbPassengerRides, retentionNowMs).kept,
    [fbPassengerRides, retentionNowMs]
  );
  const visibleFbDriverRides = useMemo(
    () => partitionRidesByRetention(fbDriverRides, retentionNowMs).kept,
    [fbDriverRides, retentionNowMs]
  );
  const visibleFbAdminRides = useMemo(
    () => partitionRidesByRetention(fbAdminRides, retentionNowMs).kept,
    [fbAdminRides, retentionNowMs]
  );

  const visibleSandboxScheduled = useMemo(
    () =>
      partitionScheduledDataFor24hCleanup({
        trips: sandbox.scheduledTrips,
        bookings: sandbox.scheduledTripBookings,
        chats: sandbox.scheduledTripChats,
        messages: sandbox.scheduledTripMessages,
        nowMs: retentionNowMs,
      }),
    [
      sandbox.scheduledTrips,
      sandbox.scheduledTripBookings,
      sandbox.scheduledTripChats,
      sandbox.scheduledTripMessages,
      retentionNowMs,
    ]
  );

  const visibleFbScheduled = useMemo(
    () =>
      partitionScheduledDataFor24hCleanup({
        trips: fbScheduledTrips,
        bookings:
          activeRole === 'driver' ? fbDriverScheduledBookings : fbPassengerScheduledBookings,
        chats: fbScheduledChats,
        messages: fbScheduledChatMessages,
        nowMs: retentionNowMs,
      }),
    [
      fbScheduledTrips,
      activeRole,
      fbDriverScheduledBookings,
      fbPassengerScheduledBookings,
      fbScheduledChats,
      fbScheduledChatMessages,
      retentionNowMs,
    ]
  );

  const passengerRidesList = useMemo(() => {
    const uid = currentUser?.uid;
    if (!uid) return [];
    if (envMode === 'sandbox') {
      return visibleSandboxRides.filter((r) => r.passengerId === uid);
    }
    if (isFirebaseAdmin) {
      return visibleFbAdminRides.filter((r) => r.passengerId === uid);
    }
    return visibleFbPassengerRides;
  }, [
    envMode,
    currentUser?.uid,
    isFirebaseAdmin,
    visibleSandboxRides,
    visibleFbAdminRides,
    visibleFbPassengerRides,
  ]);

  const driverRidesList = useMemo(() => {
    const uid = currentUser?.uid;
    if (!uid) return [];
    if (envMode === 'sandbox') {
      return visibleSandboxRides.filter((r) => r.driverId === uid);
    }
    if (isFirebaseAdmin) {
      return visibleFbAdminRides.filter((r) => r.driverId === uid);
    }
    return visibleFbDriverRides;
  }, [
    envMode,
    currentUser?.uid,
    isFirebaseAdmin,
    visibleSandboxRides,
    visibleFbAdminRides,
    visibleFbDriverRides,
  ]);

  const driverOpenRidesList = useMemo(() => {
    if (envMode === 'sandbox') {
      return visibleSandboxRides.filter(
        (r) => r.status === 'requested' || r.status === 'searching_driver'
      );
    }
    if (isFirebaseAdmin) {
      return visibleFbAdminRides.filter(
        (r) => r.status === 'requested' || r.status === 'searching_driver'
      );
    }
    return fbOpenRides;
  }, [envMode, isFirebaseAdmin, visibleSandboxRides, visibleFbAdminRides, fbOpenRides]);

  const activeOnlineDrivers: OnlineDriverPresence[] = useMemo(() => {
    if (envMode !== 'sandbox') return fbOnlineDrivers;
    return sandbox.drivers
      .filter((d) => d.online && d.approvalStatus === 'approved' && d.currentLocation)
      .map((d) => {
        const matchedVehicle = getActiveDriverVehicle(
          sandbox.vehicles.filter((v) => v.driverId === d.uid),
          d
        ).activeVehicle;
        return {
          uid: d.uid,
          online: d.online,
          available: d.available,
          gpsActive: true,
          lat: d.currentLocation!.lat,
          lng: d.currentLocation!.lng,
          vehicleType: matchedVehicle?.vehicleType || d.activeVehicleType || 'car',
          vehicleLabel: d.vehicleSummary?.split(' · ').slice(0, 3).join(' · '),
          updatedAt: d.updatedAt,
        };
      });
  }, [envMode, fbOnlineDrivers, sandbox.drivers, sandbox.vehicles]);

  // Evaluate pending deep link (cold start, background, or foreground push click)
  // only after auth, profile, role, security gates, and initial Firestore snapshots are ready.
  useEffect(() => {
    if (!pendingDeepLink) return;
    const gate = resolveAppBootstrapGate({
      envMode,
      authSettled: authSettled && firebaseReady,
      hasAuthUser: Boolean(fbAuthUser),
      profileChecked: fbProfileChecked,
      profileFetchError: fbProfileFetchError,
      user: currentUser,
      driverProfileChecked: fbDriverProfileChecked,
      driver: envMode === 'sandbox' ? currentDriver : fbDriverProfile,
    });
    if (gate !== 'workspace' || !currentUser || !envMode) return;

    const restricted =
      isUserCurrentlyRestricted(currentUser) && activeRole !== 'admin' && !canSwitchMode;
    const pendingDriver =
      activeRole === 'driver' && !canSwitchMode && !canDriverOperate(currentDriver, currentUser);
    const maintenance = shouldShowMaintenanceScreen({
      maintenanceMode: currentSettings.maintenanceMode,
      viewedRole: activeRole,
    });
    if (restricted || pendingDriver || maintenance) return;

    const isSandbox = envMode === 'sandbox';
    const ridesForAccess =
      activeRole === 'driver'
        ? driverRidesList
        : activeRole === 'passenger'
          ? passengerRidesList
          : isSandbox
            ? visibleSandboxRides
            : visibleFbAdminRides;
    const scheduledTripsForAccess = isSandbox
      ? visibleSandboxScheduled.keptTrips
      : visibleFbScheduled.keptTrips;
    const scheduledBookingsForAccess = isSandbox
      ? visibleSandboxScheduled.keptBookings
      : visibleFbScheduled.keptBookings;
    const scheduledChatsForAccess = isSandbox
      ? visibleSandboxScheduled.keptChats
      : visibleFbScheduled.keptChats;

    const hydration = {
      ridesLoaded:
        isSandbox ||
        (activeRole === 'driver'
          ? fbDriverRidesLoaded
          : activeRole === 'admin'
            ? fbAdminRidesLoaded
            : fbPassengerRidesLoaded),
      openRidesLoaded: isSandbox || isFirebaseAdmin || fbOpenRidesLoaded,
      scheduledTripsLoaded: isSandbox || fbScheduledTripsLoaded,
      scheduledBookingsLoaded:
        isSandbox ||
        (activeRole === 'driver'
          ? fbDriverScheduledBookingsLoaded
          : fbPassengerScheduledBookingsLoaded),
      scheduledChatsLoaded: isSandbox || fbScheduledChatsLoaded,
    };

    const decision = evaluateDeepLinkAccessAndTarget({
      payload: pendingDeepLink,
      uid: currentUser.uid,
      activeRole,
      canSwitchMode,
      hydration,
      rides: ridesForAccess,
      openRides: driverOpenRidesList,
      scheduledTrips: scheduledTripsForAccess,
      scheduledBookings: scheduledBookingsForAccess,
      scheduledChats: scheduledChatsForAccess,
    });

    if (decision.status === 'wait_for_hydration') {
      return;
    }

    if (decision.status === 'switch_role') {
      if (envMode === 'sandbox') {
        setSandboxRole(decision.nextRole);
      } else {
        setAdminViewMode(decision.nextRole);
      }
      return;
    }

    const currentDeepLink = pendingDeepLink;
    clearPendingDeepLink();
    setPendingDeepLink(null);

    if (decision.status === 'denied') {
      if (decision.passengerTab) {
        const pTab = decision.passengerTab;
        setPassengerTabSignal((prev) => ({ tab: pTab, seq: (prev?.seq ?? 0) + 1 }));
      }
      if (decision.driverTab) {
        const dTab = decision.driverTab;
        setDriverTabSignal((prev) => ({ tab: dTab, seq: (prev?.seq ?? 0) + 1 }));
      }
      setPushToast({
        title: 'Acesso não permitido',
        body: decision.fallbackNotice,
      });
      return;
    }

    if (decision.passengerTab) {
      const pTab = decision.passengerTab;
      setPassengerTabSignal((prev) => ({ tab: pTab, seq: (prev?.seq ?? 0) + 1 }));
    }
    if (decision.driverTab) {
      const dTab = decision.driverTab;
      setDriverTabSignal((prev) => ({ tab: dTab, seq: (prev?.seq ?? 0) + 1 }));
    }

    const targetFocus =
      decision.focusScheduled ||
      (decision.fallbackNotice && currentDeepLink.screen.startsWith('scheduled_')
        ? {
            tripId: currentDeepLink.tripId,
            bookingId: currentDeepLink.bookingId,
            chatId: currentDeepLink.chatId,
          }
        : undefined);

    if (targetFocus) {
      if (activeRole === 'passenger') {
        setPassengerScheduledFocus((prev) => ({
          ...targetFocus,
          seq: (prev?.seq ?? 0) + 1,
        }));
      } else if (activeRole === 'driver') {
        setDriverScheduledFocus((prev) => ({
          ...targetFocus,
          seq: (prev?.seq ?? 0) + 1,
        }));
      }
    }

    if (decision.focusRideChatRideId) {
      const rideIdToFocus = decision.focusRideChatRideId;
      if (activeRole === 'passenger') {
        setPassengerRideChatFocus((prev) => ({
          rideId: rideIdToFocus,
          seq: (prev?.seq ?? 0) + 1,
        }));
      } else if (activeRole === 'driver') {
        setDriverRideChatFocus((prev) => ({
          rideId: rideIdToFocus,
          seq: (prev?.seq ?? 0) + 1,
        }));
      }
    }

    if (decision.fallbackNotice) {
      setPushToast({
        title: 'Aviso de navegação',
        body: decision.fallbackNotice,
      });
    }
  }, [
    pendingDeepLink,
    envMode,
    authSettled,
    firebaseReady,
    fbAuthUser,
    fbProfileChecked,
    fbProfileFetchError,
    currentUser,
    fbDriverProfileChecked,
    fbDriverProfile,
    activeRole,
    canSwitchMode,
    currentDriver,
    currentSettings.maintenanceMode,
    isFirebaseAdmin,
    driverRidesList,
    passengerRidesList,
    visibleSandboxRides,
    visibleFbAdminRides,
    driverOpenRidesList,
    sandbox.scheduledTrips,
    sandbox.scheduledTripBookings,
    sandbox.scheduledTripChats,
    visibleSandboxScheduled,
    visibleFbScheduled,
    fbScheduledTrips,
    fbDriverScheduledBookings,
    fbPassengerScheduledBookings,
    fbScheduledChats,
    fbPassengerRidesLoaded,
    fbDriverRidesLoaded,
    fbAdminRidesLoaded,
    fbOpenRidesLoaded,
    fbScheduledTripsLoaded,
    fbDriverScheduledBookingsLoaded,
    fbPassengerScheduledBookingsLoaded,
    fbScheduledChatsLoaded,
  ]);

  // --- Direct Public Legal Routes (/privacidade and /termos) ---
  if (typeof window !== 'undefined') {
    const pathname = window.location.pathname.toLowerCase();
    if (pathname === '/privacidade' || pathname === '/privacy') {
      return (
        <LegalDocumentPage
          type="privacy"
          onClose={() => {
            window.history.pushState({}, '', '/');
            window.location.reload();
          }}
          onSwitchType={(next) => {
            window.history.pushState({}, '', next === 'terms' ? '/termos' : '/privacidade');
            window.location.reload();
          }}
        />
      );
    }
    if (pathname === '/termos' || pathname === '/terms') {
      return (
        <LegalDocumentPage
          type="terms"
          onClose={() => {
            window.history.pushState({}, '', '/');
            window.location.reload();
          }}
          onSwitchType={(next) => {
            window.history.pushState({}, '', next === 'terms' ? '/termos' : '/privacidade');
            window.location.reload();
          }}
        />
      );
    }
  }

  const activeGate = resolveAppBootstrapGate({
    envMode,
    authSettled: authSettled && firebaseReady,
    hasAuthUser: Boolean(fbAuthUser),
    profileChecked: fbProfileChecked,
    profileFetchError: fbProfileFetchError,
    user: currentUser,
    driverProfileChecked: fbDriverProfileChecked,
    driver: fbDriverProfile,
  });

  // --- Splash Loading Screen (also prevents Login / Pending-Approval flash while hydrating) ---
  if (activeGate === 'splash') {
    return (
      <div className="min-h-[100dvh] bg-[#0A0D14] text-white flex flex-col items-center justify-center p-6 gap-4 text-center">
        <img
          src={BRAND_ASSETS.appIcon}
          alt="PiraMobi"
          referrerPolicy="no-referrer"
          className="w-20 h-20 rounded-2xl object-cover shadow-xl"
        />
        <h1 className="font-display text-2xl font-bold tracking-tight">PiraMobi</h1>
        {fbProfileFetchError && fbAuthUser ? (
          <div className="space-y-3 max-w-xs">
            <p className="text-xs text-slate-300 leading-relaxed">
              Não foi possível carregar seu perfil neste momento. Verifique sua conexão e tente novamente.
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="min-h-[38px] px-4 rounded-xl bg-[#2563EB] text-white text-xs font-semibold"
              >
                Tentar novamente
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="min-h-[38px] px-4 rounded-xl border border-white/15 bg-white/10 text-xs font-semibold text-white"
              >
                Sair
              </button>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-400">
            {fbAuthUser ? 'Entrando na sua conta...' : 'Carregando aplicativo...'}
          </p>
        )}
      </div>
    );
  }

  // --- Onboarding / Auth Screen ---
  if (activeGate === 'login') {
    return (
      <>
        <NetworkAndPwaBar />
        <AuthOnboarding
          onEnterSandbox={handleEnterSandbox}
          firebaseConnected={firebaseConnected}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onRegistrationStateChange={(inProgress) => {
            registrationInProgressRef.current = inProgress;
          }}
          onCompleteEmailRegistration={async (data) => {
            await createUserProfileDoc({
              uid: data.uid,
              name: data.name,
              email: data.email,
              phone: data.phone,
              role: data.role,
            });
            if (data.role === 'driver' && data.vehicle) {
              await saveDriverAndVehicle({
                uid: data.uid,
                name: data.name,
                vehicle: data.vehicle,
              });
            }
            const fresh = await fetchUserProfile(data.uid);
            if (data.role === 'driver') {
              const freshDriver = await fetchDriverProfile(data.uid).catch(() => null);
              setFbDriverProfile(freshDriver);
              setFbDriverProfileChecked(true);
            } else {
              setFbDriverProfile(null);
              setFbDriverProfileChecked(true);
            }
            setFbProfile(fresh);
            setFbProfileChecked(true);
            setFbProfileFetchError(false);
          }}
        />
      </>
    );
  }

  // --- First-time Google Auth Profile Completion ---
  if (activeGate === 'complete_profile' && fbAuthUser) {
    return (
      <CompleteProfileModal
        defaultName={fbAuthUser.displayName || ''}
        email={fbAuthUser.email || ''}
        onComplete={handleCompleteProfile}
        onLogout={handleLogout}
        theme={theme}
        onToggleTheme={handleToggleTheme}
      />
    );
  }

  if (!currentUser || !envMode) {
    return null;
  }

  // --- Hard Security Gates for Restricted / Unapproved Accounts in Production ---
  const userIsRestricted = isUserCurrentlyRestricted(currentUser) && activeRole !== 'admin' && !canSwitchMode;
  const driverPendingApproval =
    activeRole === 'driver' &&
    !canSwitchMode &&
    !canDriverOperate(currentDriver, currentUser);

  const maintenanceBlocking = shouldShowMaintenanceScreen({
    maintenanceMode: currentSettings.maintenanceMode,
    viewedRole: activeRole,
  });

  if (envMode === 'firebase' && activeGate === 'restricted') {
    return (
      <AccountRestrictedScreen
        user={currentUser}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onLogout={handleLogout}
      />
    );
  }

  if (envMode === 'firebase' && activeGate === 'driver_pending' && !maintenanceBlocking) {
    return (
      <DriverPendingApprovalScreen
        user={currentUser}
        driver={fbDriverProfile || currentDriver}
        vehicle={currentVehicle}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onRefreshStatus={async () => {
          if (!fbAuthUser) return;
          const [fresh, freshDriver] = await Promise.all([
            fetchUserProfile(fbAuthUser.uid),
            fetchDriverProfile(fbAuthUser.uid).catch(() => null),
          ]);
          if (fresh) setFbProfile(fresh);
          if (freshDriver) setFbDriverProfile(freshDriver);
          setFbDriverProfileChecked(true);
        }}
        onResubmitCorrection={async (data) => {
          await handleUpdateProfile({ name: data.name, phone: data.phone });
          await saveDriverAndVehicle({
            uid: currentUser.uid,
            name: data.name,
            photoURL: currentUser.photoURL,
            vehicle: data.vehicle,
            existingVehicleId: data.existingVehicleId,
          });
          await resubmitDriverForApproval(currentUser.uid);
        }}
        onLogout={handleLogout}
      />
    );
  }

  // Filter notifications & tokens for current user (enforcing 24h notification retention)
  const userNotifications = activeUserNotifications;

  const userPushTokens =
    envMode === 'sandbox'
      ? sandbox.pushTokens.filter((t) => t.userId === currentUser.uid)
      : fbPushTokens;

  const browserPushPermission: BrowserPushPermission =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported';

  const { canPromptFirstEntry } = evaluatePushProtectionState({
    runningInMedianApp: isMedianApp(),
    browserPermission: browserPushPermission,
    hasRegisteredToken: userPushTokens.length > 0,
    storedLockFlag: isPushLockedInStorage(),
  });

  const sandboxPassengerSummary: UserRatingSummary | null =
    envMode === 'sandbox'
      ? sandbox.userRatings.find((u) => u.uid === currentUser.uid) || null
      : fbPassengerRatingSummary;

  const sandboxPassengerReceivedRatings: RatingRecord[] =
    envMode === 'sandbox'
      ? sandbox.ratings.filter(
          (r) => r.passengerId === currentUser.uid && r.raterRole === 'driver'
        )
      : fbPassengerReceivedRatings;

  const driverRatingSummaryForView: UserRatingSummary | null =
    envMode === 'sandbox'
      ? sandbox.userRatings.find((u) => u.uid === currentDriver.uid) || null
      : fbDriverRatingSummary;

  const driverReceivedRatingsForView: RatingRecord[] =
    envMode === 'sandbox'
      ? sandbox.ratings.filter(
          (r) => r.driverId === currentDriver.uid && (r.raterRole || 'passenger') === 'passenger'
        )
      : fbDriverReceivedRatings;

  const resolvedDriverAcceptRating = resolveLiveRatingStats({
    summary: driverRatingSummaryForView,
    receivedRatings: driverReceivedRatingsForView,
    fallbackAverage: currentDriver.rating,
  }).average;

  return (
    <div className="min-h-screen pm-canvas flex flex-col">
      <NetworkAndPwaBar />
      {!maintenanceBlocking && (
        <PushOptInBanner role={activeRole} onEnablePush={handleRegisterPushToken} />
      )}

      <PushActivationModal
        open={
          canPromptFirstEntry &&
          !pushPromptDismissed &&
          !driverPendingApproval &&
          !userIsRestricted &&
          !maintenanceBlocking
        }
        role={activeRole}
        onActivate={handleRegisterPushToken}
        onDismissForNow={() => setPushPromptDismissed(true)}
      />

      {/* Live Push Toast Alert */}
      {pushToast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="live-push-toast"
          className="fixed top-4 right-4 z-50 max-w-sm w-[calc(100%-2rem)] bg-[#0F172A] text-white rounded-2xl p-4 shadow-xl border border-slate-700 flex items-start gap-3"
        >
          <BellRing className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-white">{pushToast.title}</p>
            <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">{pushToast.body}</p>
            {pushToast.deepLink && (
              <button
                type="button"
                data-testid="live-push-toast-open"
                onClick={() => {
                  const link = pushToast.deepLink;
                  setPushToast(null);
                  if (link) {
                    persistPendingDeepLink(link);
                    setPendingDeepLink(link);
                  }
                }}
                className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-[11px] font-semibold text-white transition-colors"
              >
                Abrir
              </button>
            )}
          </div>
          <button
            type="button"
            aria-label="Fechar notificação"
            onClick={() => setPushToast(null)}
            className="text-slate-400 hover:text-white p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top App Bar */}
      <header
        className={`sticky top-0 z-30 text-white border-b safe-pt ${
          activeRole === 'passenger'
            ? 'bg-[#070B14]/95 backdrop-blur-md border-slate-800/80'
            : 'bg-[#0F172A] dark:bg-[#0B111C] border-slate-800'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          {/* Zone 1: Brand */}
          <div className="flex items-center gap-2.5 shrink-0">
            <img
              src={BRAND_ASSETS.appIcon}
              alt="PiraMobi"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover border border-white/15"
            />
            <span className="font-display text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap">
              {activeRole === 'passenger' ? (
                <>
                  Pira<span className="text-[#3B82F6]">Mobi</span>
                </>
              ) : (
                'PiraMobi'
              )}
            </span>
          </div>

          {/* Zone 2: Admin-Only Mode Switcher or Driver Role Label (Passenger keeps header clean) */}
          {canSwitchMode ? (
            <div
              role="group"
              aria-label="Alternar modo (somente administrador)"
              data-testid="admin-header-mode-switcher"
              className="hidden sm:flex items-center gap-1 p-1 bg-slate-800/80 border border-slate-700 rounded-xl"
            >
              {(
                [
                  { id: 'passenger', label: 'Cliente' },
                  { id: 'driver', label: 'Motorista' },
                  { id: 'admin', label: 'Admin' },
                ] as const
              ).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  data-testid={`mode-switch-${r.id}`}
                  onClick={() => handleAdminSwitchMode(r.id)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    activeRole === r.id
                      ? 'bg-[#2563EB] text-white shadow-xs'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          ) : activeRole === 'driver' ? (
            <span className="hidden sm:inline text-xs font-medium text-slate-300 whitespace-nowrap">
              {currentUser.name} · Motorista
            </span>
          ) : null}

          {/* Zone 3: Actions */}
          <div className="flex items-center gap-2 shrink-0">
            {activeRole === 'admin' ? (
              <ThemeToggleButton theme={theme} onToggle={handleToggleTheme} />
            ) : (
              !userIsRestricted &&
              !driverPendingApproval &&
              !maintenanceBlocking && (
                <HeaderNotificationsBell
                  notifications={userNotifications}
                  onMarkNotificationRead={handleMarkNotificationRead}
                  onMarkAllRead={handleMarkAllNotificationsRead}
                  onOpenAllNotifications={() => {
                    if (activeRole === 'passenger') {
                      setPassengerTabSignal((prev) => ({
                        tab: 'notifications',
                        seq: (prev?.seq ?? 0) + 1,
                      }));
                    } else if (activeRole === 'driver') {
                      setDriverTabSignal((prev) => ({
                        tab: 'notifications',
                        seq: (prev?.seq ?? 0) + 1,
                      }));
                    }
                  }}
                  onOpenNotificationItem={(notif) => {
                    if (
                      notif.scheduledTripId ||
                      notif.scheduledBookingId ||
                      notif.scheduledChatId
                    ) {
                      handleOpenScheduledNotification(notif);
                      return;
                    }
                    if (activeRole === 'passenger') {
                      setPassengerTabSignal((prev) => ({
                        tab: notif.rideId ? 'home' : 'notifications',
                        seq: (prev?.seq ?? 0) + 1,
                      }));
                      if (notif.type === 'ride_chat' && notif.rideId) {
                        const targetRideId = notif.rideId;
                        setPassengerRideChatFocus((prev) => ({
                          rideId: targetRideId,
                          seq: (prev?.seq ?? 0) + 1,
                        }));
                      }
                    } else if (activeRole === 'driver') {
                      setDriverTabSignal((prev) => ({
                        tab: notif.rideId ? 'operation' : 'notifications',
                        seq: (prev?.seq ?? 0) + 1,
                      }));
                      if (notif.type === 'ride_chat' && notif.rideId) {
                        const targetRideId = notif.rideId;
                        setDriverRideChatFocus((prev) => ({
                          rideId: targetRideId,
                          seq: (prev?.seq ?? 0) + 1,
                        }));
                      }
                    }
                  }}
                />
              )
            )}
            {envMode === 'sandbox' && canSwitchMode && (
              <button
                type="button"
                aria-label="Reiniciar dados de teste"
                title="Reiniciar dados de teste"
                onClick={() => setSandbox(resetSandboxState())}
                className="min-h-[38px] min-w-[38px] rounded-xl border border-white/15 bg-white/10 text-slate-200 hover:bg-white/15 flex items-center justify-center"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
            {(activeRole === 'admin' || canSwitchMode) && (
              <button
                type="button"
                onClick={handleLogout}
                className="min-h-[38px] px-3 rounded-xl border border-white/15 bg-white/10 text-xs font-semibold text-white hover:bg-white/15 flex items-center gap-1.5 whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sair</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4 sm:pt-6">
        {/* Mobile-only Admin Mode Switcher (strictly hidden for regular passengers and drivers) */}
        {canSwitchMode && (
          <div
            role="group"
            aria-label="Alternar modo mobile (somente administrador)"
            data-testid="admin-mobile-mode-switcher"
            className="sm:hidden grid grid-cols-3 gap-1 p-1 pm-muted-well border rounded-xl mb-4"
          >
            {(
              [
                { id: 'passenger', label: 'Cliente' },
                { id: 'driver', label: 'Motorista' },
                { id: 'admin', label: 'Admin' },
              ] as const
            ).map((r) => (
              <button
                key={r.id}
                type="button"
                data-testid={`mobile-mode-switch-${r.id}`}
                onClick={() => handleAdminSwitchMode(r.id)}
                className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeRole === r.id ? 'pm-subcard shadow-xs' : 'pm-text-muted'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        )}

        {/* Sandbox Driver Persona Selector (Approved vs Pending Approval) */}
        {envMode === 'sandbox' && activeRole === 'driver' && !maintenanceBlocking && (
          <div className="mb-4 pm-card border rounded-2xl p-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold pm-text-muted px-1">
              Conta de motorista no Sandbox:
            </span>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSandboxDriverUid('sandbox_driver_1')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                  sandboxDriverUid === 'sandbox_driver_1'
                    ? 'bg-[#2563EB] text-white border-[#2563EB]'
                    : 'pm-subcard pm-text-muted'
                }`}
              >
                Carlos Eduardo (Aprovado · Carro/Moto)
              </button>
              <button
                type="button"
                onClick={() => setSandboxDriverUid('sandbox_driver_pending')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                  sandboxDriverUid === 'sandbox_driver_pending'
                    ? 'bg-amber-500 text-slate-950 border-amber-500'
                    : 'pm-subcard pm-text-muted'
                }`}
              >
                Raimundo Costa (Em análise / Pendente)
              </button>
            </div>
          </div>
        )}

        {userIsRestricted ? (
          <AccountRestrictedScreen
            user={currentUser}
            theme={theme}
            onToggleTheme={handleToggleTheme}
            onLogout={handleLogout}
          />
        ) : maintenanceBlocking ? (
          <MaintenanceScreen
            user={currentUser}
            viewingRole={activeRole === 'driver' ? 'driver' : 'passenger'}
            maintenanceMessage={currentSettings.maintenanceMessage}
            isAdminPreview={canSwitchMode}
            onReturnToAdmin={canSwitchMode ? () => handleAdminSwitchMode('admin') : undefined}
            onDisableMaintenance={
              canSwitchMode ? () => handleToggleMaintenanceMode(false) : undefined
            }
            theme={theme}
            onToggleTheme={handleToggleTheme}
            onLogout={handleLogout}
          />
        ) : driverPendingApproval ? (
          <DriverPendingApprovalScreen
            user={currentUser}
            driver={currentDriver}
            vehicle={currentVehicle}
            theme={theme}
            onToggleTheme={handleToggleTheme}
            onRefreshStatus={async () => {
              setSandbox((prev) => ({ ...prev }));
            }}
            onResubmitCorrection={async (data) => {
              await handleUpdateProfile({ name: data.name, phone: data.phone });
              await handleSaveVehicle(data.vehicle);
              setSandbox((prev) => ({
                ...prev,
                drivers: prev.drivers.map((d) =>
                  d.uid === currentUser.uid
                    ? {
                        ...d,
                        approvalStatus: 'pending_approval',
                        submittedAt: new Date().toISOString(),
                        online: false,
                        available: false,
                      }
                    : d
                ),
              }));
            }}
            onLogout={handleLogout}
          />
        ) : (
          <>
            {activeRole === 'passenger' && (() => {
              const passengerActiveRide = passengerRidesList.find(
                (r) =>
                  r.status === 'accepted' ||
                  r.status === 'driver_en_route' ||
                  r.status === 'driver_arriving' ||
                  r.status === 'driver_nearby' ||
                  r.status === 'driver_arrived' ||
                  r.status === 'in_progress'
              );
              const passengerLiveTracking =
                envMode === 'sandbox'
                  ? passengerActiveRide
                    ? sandbox.liveTrackings[passengerActiveRide.id] || null
                    : null
                  : fbLiveTracking;
              return (
                <PassengerWorkspace
                  user={currentUser}
                  rides={passengerRidesList}
                  liveTracking={passengerLiveTracking}
                  notifications={userNotifications}
                  pushTokens={userPushTokens}
                  onlineDrivers={activeOnlineDrivers}
                  settings={currentSettings}
                  onRequestRide={stableRequestRide}
                  onCancelRide={stableCancelPassengerRide}
                  onSubmitRating={handleSubmitRating}
                  onMarkNotificationRead={handleMarkNotificationRead}
                  onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
                  onUpdateProfile={handleUpdateProfile}
                  onRegisterPushToken={handleRegisterPushToken}
                  onRegisterExpoToken={handleRegisterExpoToken}
                  onSendTestPush={handleSendTestPush}
                  receivedRatings={sandboxPassengerReceivedRatings}
                  ratingSummary={sandboxPassengerSummary}
                  onSubmitReport={handleSubmitReport}
                  chatMessages={
                    envMode === 'sandbox' ? sandbox.rideMessages : fbRideChatMessages
                  }
                  onSendChatMessage={handleSendChatMessage}
                  scheduledTrips={
                    envMode === 'sandbox'
                      ? visibleSandboxScheduled.keptTrips
                      : visibleFbScheduled.keptTrips
                  }
                  scheduledBookings={(envMode === 'sandbox'
                    ? visibleSandboxScheduled.keptBookings
                    : visibleFbScheduled.keptBookings
                  ).filter((b) => b.passengerId === currentUser.uid)}
                  scheduledTickets={(() => {
                    const activeTripIds = new Set(
                      (envMode === 'sandbox'
                        ? visibleSandboxScheduled.keptTrips
                        : visibleFbScheduled.keptTrips
                      ).map((t) => t.id)
                    );
                    const pool =
                      envMode === 'sandbox'
                        ? sandbox.scheduledTripTickets
                        : fbPassengerScheduledTickets;
                    return pool.filter(
                      (tk) => tk.passengerId === currentUser.uid && activeTripIds.has(tk.tripId)
                    );
                  })()}
                  scheduledChats={(envMode === 'sandbox'
                    ? visibleSandboxScheduled.keptChats
                    : visibleFbScheduled.keptChats
                  ).filter((c) => c.passengerId === currentUser.uid)}
                  scheduledMessages={
                    envMode === 'sandbox'
                      ? visibleSandboxScheduled.keptMessages
                      : visibleFbScheduled.keptMessages
                  }
                  onReserveScheduledSeat={handleReserveScheduledSeat}
                  onCancelScheduledBooking={handleCancelScheduledBooking}
                  onSendScheduledChatMessage={handleSendScheduledChatMessage}
                  onMarkScheduledChatRead={handleMarkScheduledChatRead}
                  onScheduledChatTargetChange={setActiveScheduledChatId}
                  scheduledFocusSignal={passengerScheduledFocus}
                  onConsumeScheduledFocus={() => setPassengerScheduledFocus(null)}
                  rideChatFocusSignal={passengerRideChatFocus}
                  onConsumeRideChatFocus={() => setPassengerRideChatFocus(null)}
                  onOpenScheduledNotification={handleOpenScheduledNotification}
                  theme={theme}
                  onToggleTheme={handleToggleTheme}
                  onLogout={handleLogout}
                  requestedTabSignal={passengerTabSignal}
                />
              );
            })()}

            {activeRole === 'driver' && (() => {
              const driverActiveRide = driverRidesList.find(
                (r) =>
                  r.status === 'accepted' ||
                  r.status === 'driver_en_route' ||
                  r.status === 'driver_arriving' ||
                  r.status === 'driver_nearby' ||
                  r.status === 'driver_arrived' ||
                  r.status === 'in_progress'
              );
              const driverLiveTracking =
                envMode === 'sandbox'
                  ? driverActiveRide
                    ? sandbox.liveTrackings[driverActiveRide.id] || null
                    : null
                  : fbLiveTracking;
              return (
                <DriverWorkspace
                  user={currentUser}
                  driver={currentDriver}
                  vehicles={currentDriverVehicles}
                  driverRides={driverRidesList}
                  liveTracking={driverLiveTracking}
                  openRides={driverOpenRidesList}
                  notifications={userNotifications}
                  pushTokens={userPushTokens}
                  onlineDrivers={activeOnlineDrivers}
                  settings={currentSettings}
                  onToggleOnline={stableToggleDriverOnline}
                  onSyncDriverGps={stableSyncDriverGps}
                  onSyncApproachTracking={stableSyncApproachTracking}
                  onAcceptRide={stableAcceptRide}
                  onDeclineRide={stableDeclineRide}
                  onAdvanceRideStatus={stableAdvanceRideStatus}
                  onCancelRide={stableCancelDriverRide}
                  onSaveVehicle={handleSaveVehicle}
                  onSwitchVehicleMode={handleSwitchVehicleMode}
                  onUpdateProfile={handleUpdateProfile}
                  onUpdatePixKey={handleUpdateDriverPixKey}
                  onMarkNotificationRead={handleMarkNotificationRead}
                  onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
                  onRegisterPushToken={handleRegisterPushToken}
                  onRegisterExpoToken={handleRegisterExpoToken}
                  onSendTestPush={handleSendTestPush}
                  onSubmitPassengerRating={handleSubmitPassengerRating}
                  driverRatingSummary={driverRatingSummaryForView}
                  receivedRatings={driverReceivedRatingsForView}
                  onSubmitReport={handleSubmitReport}
                  chatMessages={
                    envMode === 'sandbox' ? sandbox.rideMessages : fbRideChatMessages
                  }
                  onSendChatMessage={handleSendChatMessage}
                  commissions={
                    envMode === 'sandbox'
                      ? sandbox.driverCommissions.filter((c) => c.driverId === currentUser.uid)
                      : fbDriverCommissions
                  }
                  monthlyStatements={
                    envMode === 'sandbox'
                      ? sandbox.driverMonthlyStatements.filter(
                          (s) => s.driverId === currentUser.uid
                        )
                      : fbDriverStatements
                  }
                  onReportCommissionPayment={handleReportCommissionPayment}
                  scheduledTrips={(envMode === 'sandbox'
                    ? visibleSandboxScheduled.keptTrips
                    : visibleFbScheduled.keptTrips
                  ).filter((t) => t.driverId === currentUser.uid)}
                  scheduledBookings={(envMode === 'sandbox'
                    ? visibleSandboxScheduled.keptBookings
                    : visibleFbScheduled.keptBookings
                  ).filter((b) => b.driverId === currentUser.uid)}
                  scheduledTickets={(() => {
                    const activeTripIds = new Set(
                      (envMode === 'sandbox'
                        ? visibleSandboxScheduled.keptTrips
                        : visibleFbScheduled.keptTrips
                      ).map((t) => t.id)
                    );
                    const pool =
                      envMode === 'sandbox'
                        ? sandbox.scheduledTripTickets
                        : fbDriverScheduledTickets;
                    return pool.filter(
                      (tk) => tk.driverId === currentUser.uid && activeTripIds.has(tk.tripId)
                    );
                  })()}
                  scheduledChats={(envMode === 'sandbox'
                    ? visibleSandboxScheduled.keptChats
                    : visibleFbScheduled.keptChats
                  ).filter((c) => c.driverId === currentUser.uid)}
                  scheduledMessages={
                    envMode === 'sandbox'
                      ? visibleSandboxScheduled.keptMessages
                      : visibleFbScheduled.keptMessages
                  }
                  onCreateScheduledTrip={handleCreateScheduledTrip}
                  onUpdateScheduledTrip={handleUpdateScheduledTrip}
                  onStartScheduledTrip={handleStartScheduledTrip}
                  onCompleteScheduledTrip={handleCompleteScheduledTrip}
                  onCancelScheduledTrip={handleCancelScheduledTrip}
                  onValidateScheduledTicket={handleValidateScheduledTicket}
                  onToggleScheduledSeatBlock={handleToggleScheduledTripSeatBlock}
                  onSendScheduledChatMessage={handleSendScheduledChatMessage}
                  onMarkScheduledChatRead={handleMarkScheduledChatRead}
                  onScheduledChatTargetChange={setActiveScheduledChatId}
                  scheduledFocusSignal={driverScheduledFocus}
                  onConsumeScheduledFocus={() => setDriverScheduledFocus(null)}
                  rideChatFocusSignal={driverRideChatFocus}
                  onConsumeRideChatFocus={() => setDriverRideChatFocus(null)}
                  onOpenScheduledNotification={handleOpenScheduledNotification}
                  theme={theme}
                  onToggleTheme={handleToggleTheme}
                  onLogout={handleLogout}
                  requestedTabSignal={driverTabSignal}
                />
              );
            })()}

            {activeRole === 'admin' && (
              <AdminWorkspace
                envMode={envMode}
                users={envMode === 'sandbox' ? sandbox.users : fbAdminUsers}
                drivers={envMode === 'sandbox' ? sandbox.drivers : fbAdminDrivers}
                vehicles={envMode === 'sandbox' ? sandbox.vehicles : fbAdminVehicles}
                rides={
                  envMode === 'sandbox' ? visibleSandboxRides : visibleFbAdminRides
                }
                liveTrackings={
                  envMode === 'sandbox'
                    ? Object.values(sandbox.liveTrackings)
                    : fbAdminLiveTrackings
                }
                ratings={envMode === 'sandbox' ? sandbox.ratings : fbAdminRatings}
                reports={envMode === 'sandbox' ? sandbox.reports : fbAdminReports}
                auditLogs={
                  envMode === 'sandbox' ? sandbox.adminAuditLogs : fbAdminAuditLogs
                }
                commissions={
                  envMode === 'sandbox' ? sandbox.driverCommissions : fbAdminCommissions
                }
                monthlyStatements={
                  envMode === 'sandbox'
                    ? sandbox.driverMonthlyStatements
                    : fbAdminStatements
                }
                settings={currentSettings}
                onUpdateSettings={handleUpdateSettings}
                onToggleMaintenance={handleToggleMaintenanceMode}
                onToggleUserActive={handleToggleUserActive}
                onReviewDriverApproval={handleReviewDriverApproval}
                onUpdateReportReview={handleUpdateReportReview}
                onApplyModerationPenalty={handleApplyModerationPenalty}
                onSendBroadcastPush={handleSendBroadcastPush}
                onConfirmCommissionPayment={handleConfirmCommissionPayment}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
