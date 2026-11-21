import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { BellRing, LogOut, RotateCcw, X } from 'lucide-react';
import { AuthOnboarding } from './components/AuthOnboarding';
import { CompleteProfileModal } from './components/CompleteProfileModal';
import { LegalDocumentPage } from './components/LegalDocumentModal';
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
import { DriverWorkspace } from './features/driver/DriverWorkspace';
import { PassengerWorkspace } from './features/passenger/PassengerWorkspace';
import { auth, testFirestoreConnection } from './firebase/config';
import {
  acceptRideAtomic,
  advanceRideStatus,
  cancelRideRequest,
  createNotificationRecord,
  createRideRequest,
  createUserProfileDoc,
  declineRideRequest,
  deleteExpiredNotificationRecord,
  deleteExpiredRideRecord,
  deleteRideChatMessages,
  fetchUserProfile,
  logoutFirebase,
  markNotificationRead,
  registerDevicePushToken,
  saveDriverAndVehicle,
  saveTariffSettings,
  sendRideChatMessage,
  setDriverOnlineStatus,
  submitDriverRating,
  subscribeAdminAllCollections,
  subscribeDriverProfile,
  subscribeDriverRides,
  subscribeDriverVehicle,
  subscribeOnlineDrivers,
  subscribeOpenRides,
  subscribePassengerRides,
  subscribeRideChatMessages,
  subscribeTariffSettings,
  subscribeUserNotifications,
  subscribeUserPushTokens,
  syncActiveDriverPresence,
  toggleUserActiveAdmin,
  updateDriverPixKey,
  updateUserProfileDoc,
} from './services/firestoreService';
import {
  loadSandboxState,
  purgeExpiredSandboxData,
  resetSandboxState,
  saveSandboxState,
  type SandboxState,
} from './services/sandboxStore';
import type {
  AppEnvironmentMode,
  AppNotification,
  DriverProfile,
  GeoPointData,
  OnlineDriverPresence,
  PaymentMethod,
  PushTokenRecord,
  RatingRecord,
  Ride,
  RideChatMessage,
  RideStatus,
  TariffSettings,
  UserProfile,
  UserRole,
  Vehicle,
  VehicleCategory,
} from './types';
import {
  showBrowserPushNotification,
} from './services/expoPush';
import {
  configureMedianStatusBar,
  isMedianApp,
  setMedianKeepScreenOn,
} from './services/medianBridge';
import {
  clearOneSignalUser,
  dispatchOneSignalPush,
  requestOneSignalPushPermission,
  syncOneSignalUser,
  updateDriverOnlinePushTag,
  type PushTargetAudience,
} from './services/oneSignalService';
import { canTransitionRideStatus, generateSafeId, sanitizePixKey } from './utils/rideEngine';
import { isRideChatAvailable, validateChatMessageText } from './utils/rideChat';
import {
  computeNotificationExpiresAtIso,
  computeRideHistoryExpiresAtIso,
  partitionNotificationsByRetention,
  partitionRidesByRetention,
} from './utils/rideHistoryRetention';
import {
  evaluatePushProtectionState,
  isPushLockedInStorage,
  lockPushInStorage,
  type BrowserPushPermission,
} from './utils/pushLock';
import {
  applyThemeToDocument,
  getNextTheme,
  getStoredTheme,
  type AppTheme,
} from './utils/theme';

export default function App() {
  // Environment mode: null (Auth screen) | 'firebase' | 'sandbox'
  const [envMode, setEnvMode] = useState<AppEnvironmentMode | null>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') return 'sandbox';
    }
    return null;
  });

  const [sandboxRole, setSandboxRole] = useState<UserRole>('passenger');
  const [sandbox, setSandbox] = useState<SandboxState>(() => loadSandboxState());

  // Firebase production state
  const [firebaseReady, setFirebaseReady] = useState(false);
  const [firebaseConnected, setFirebaseConnected] = useState(false);
  const [fbAuthUser, setFbAuthUser] = useState<FirebaseUser | null>(null);
  const [fbProfile, setFbProfile] = useState<UserProfile | null>(null);
  const [fbProfileChecked, setFbProfileChecked] = useState(false);

  const [fbSettings, setFbSettings] = useState<TariffSettings>(DEFAULT_TARIFF_SETTINGS);
  const [fbPassengerRides, setFbPassengerRides] = useState<Ride[]>([]);
  const [fbDriverRides, setFbDriverRides] = useState<Ride[]>([]);
  const [fbOpenRides, setFbOpenRides] = useState<Ride[]>([]);
  const [fbDriverProfile, setFbDriverProfile] = useState<DriverProfile | null>(null);
  const [fbVehicle, setFbVehicle] = useState<Vehicle | null>(null);
  const [fbNotifications, setFbNotifications] = useState<AppNotification[]>([]);
  const [fbPushTokens, setFbPushTokens] = useState<PushTokenRecord[]>([]);
  const [fbOnlineDrivers, setFbOnlineDrivers] = useState<OnlineDriverPresence[]>([]);
  const [fbRideChatMessages, setFbRideChatMessages] = useState<RideChatMessage[]>([]);

  // Admin collections (Firebase mode)
  const [fbAdminUsers, setFbAdminUsers] = useState<UserProfile[]>([]);
  const [fbAdminDrivers, setFbAdminDrivers] = useState<DriverProfile[]>([]);
  const [fbAdminRides, setFbAdminRides] = useState<Ride[]>([]);
  const [fbAdminRatings, setFbAdminRatings] = useState<RatingRecord[]>([]);

  // Theme (Dark default, Light optional) & first-entry Push prompt state
  const [theme, setTheme] = useState<AppTheme>(() => getStoredTheme());
  const [pushPromptDismissed, setPushPromptDismissed] = useState(false);

  // Live in-app Push Toast alert & 24h retention clock
  const [pushToast, setPushToast] = useState<{ title: string; body: string } | null>(null);
  const seenNotifIdsRef = useRef<Set<string> | null>(null);
  const [retentionNowMs, setRetentionNowMs] = useState<number>(() => Date.now());
  const purgedRideIdsRef = useRef<Set<string>>(new Set());
  const purgedNotifIdsRef = useRef<Set<string>>(new Set());

  const handleToggleTheme = () => {
    setTheme((prev) => getNextTheme(prev));
  };

  // Persist sandbox changes
  useEffect(() => {
    saveSandboxState(sandbox);
  }, [sandbox]);

  // Periodically advance retention clock so rides expiring while the app stays open get purged
  useEffect(() => {
    const interval = window.setInterval(() => {
      setRetentionNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  // Scroll cleanly to top when switching views or roles
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [envMode, sandboxRole]);

  // Sync HTML dark class, theme-color meta, localStorage, and Median status bar
  useEffect(() => {
    applyThemeToDocument(theme);
    configureMedianStatusBar({
      style: 'light',
      color: theme === 'dark' ? '#070B12' : '#0F172A',
      overlay: false,
    });
  }, [theme]);

  // Boot Firebase connection check + auth listener
  useEffect(() => {
    testFirestoreConnection().then(setFirebaseConnected);

    const unsub = onAuthStateChanged(auth, async (user) => {
      setFbAuthUser(user);
      setFirebaseReady(true);
      if (user) {
        setEnvMode('firebase');
        setFbProfileChecked(false);
        try {
          const prof = await fetchUserProfile(user.uid);
          setFbProfile(prof);
        } catch {
          setFbProfile(null);
        } finally {
          setFbProfileChecked(true);
        }
      } else {
        setFbProfile(null);
        setFbProfileChecked(false);
        setEnvMode((prev) => (prev === 'firebase' ? null : prev));
      }
    });
    return () => unsub();
  }, []);

  // Attach Firestore real-time listeners only when authenticated and profile exists
  useEffect(() => {
    if (envMode !== 'firebase' || !fbAuthUser || !fbProfile) return;

    const unsubs: (() => void)[] = [];
    unsubs.push(subscribeTariffSettings(setFbSettings));
    unsubs.push(subscribeUserNotifications(fbProfile.uid, setFbNotifications));
    unsubs.push(subscribeUserPushTokens(fbProfile.uid, setFbPushTokens));
    unsubs.push(subscribeOnlineDrivers(setFbOnlineDrivers));

    if (fbProfile.role === 'passenger') {
      unsubs.push(subscribePassengerRides(fbProfile.uid, setFbPassengerRides));
    } else if (fbProfile.role === 'driver') {
      unsubs.push(subscribeDriverProfile(fbProfile.uid, setFbDriverProfile));
      unsubs.push(subscribeDriverVehicle(fbProfile.uid, setFbVehicle));
      unsubs.push(subscribeDriverRides(fbProfile.uid, setFbDriverRides));
      unsubs.push(subscribeOpenRides(setFbOpenRides));
    } else if (fbProfile.role === 'admin' || fbProfile.email === ADMIN_EMAIL) {
      unsubs.push(
        subscribeAdminAllCollections({
          onUsers: setFbAdminUsers,
          onDrivers: setFbAdminDrivers,
          onRides: setFbAdminRides,
          onRatings: setFbAdminRatings,
        })
      );
    }

    // Sync authenticated user with OneSignal (Median native SDK or Web/PWA SDK v16)
    syncOneSignalUser({
      uid: fbProfile.uid,
      role: fbProfile.role,
      online: fbProfile.role === 'driver' ? Boolean(fbDriverProfile?.online) : false,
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
  }, [envMode, fbAuthUser, fbProfile]);

  // Active ride eligible for temporary chat in Firebase mode
  const fbActiveChatRide = useMemo(() => {
    if (!fbProfile) return null;
    const pool = fbProfile.role === 'driver' ? fbDriverRides : fbPassengerRides;
    return pool.find((r) => isRideChatAvailable(r)) || null;
  }, [fbProfile, fbDriverRides, fbPassengerRides]);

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
  const activeRole: UserRole =
    envMode === 'sandbox' ? sandboxRole : fbProfile?.role || 'passenger';

  const currentUser: UserProfile | null = useMemo(() => {
    if (envMode === 'sandbox') {
      return sandbox.users.find((u) => u.role === sandboxRole) || sandbox.users[0];
    }
    return fbProfile;
  }, [envMode, sandbox.users, sandboxRole, fbProfile]);

  const currentDriver: DriverProfile = useMemo(() => {
    if (envMode === 'sandbox') {
      return sandbox.drivers[0];
    }
    return (
      fbDriverProfile || {
        uid: fbProfile?.uid || '',
        name: fbProfile?.name || 'Motorista',
        online: false,
        available: false,
        rating: 5,
        totalRides: 0,
        totalEarnings: 0,
        updatedAt: new Date().toISOString(),
      }
    );
  }, [envMode, sandbox.drivers, fbDriverProfile, fbProfile]);

  const currentVehicle: Vehicle | null =
    envMode === 'sandbox'
      ? sandbox.vehicles.find((v) => v.driverId === currentUser?.uid) || sandbox.vehicles[0] || null
      : fbVehicle;

  const currentSettings = envMode === 'sandbox' ? sandbox.settings : fbSettings;

  // Reset seen notification baseline and retention purge cache when switching user/role
  useEffect(() => {
    seenNotifIdsRef.current = null;
    purgedRideIdsRef.current.clear();
    purgedNotifIdsRef.current.clear();
  }, [envMode, currentUser?.uid]);

  // Automatically purge rides and notifications whose 24-hour retention window has expired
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
      if (expiredRides.length > 0 || expiredNotifs.length > 0) {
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
    }
  }, [
    envMode,
    currentUser,
    sandbox.rides,
    sandbox.notifications,
    fbPassengerRides,
    fbDriverRides,
    fbNotifications,
    retentionNowMs,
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
      setPushToast({ title: newlyArrived.title, body: newlyArrived.body });
      showBrowserPushNotification(newlyArrived.title, newlyArrived.body);
      const timer = window.setTimeout(() => setPushToast(null), 5500);
      return () => window.clearTimeout(timer);
    }
  }, [currentUser, activeUserNotifications]);

  // --- Unified Action Handlers (Firebase Production vs. Isolated Sandbox) ---
  const handleEnterSandbox = (role: UserRole) => {
    setSandboxRole(role);
    setEnvMode('sandbox');
  };

  const handleLogout = async () => {
    clearOneSignalUser();
    setMedianKeepScreenOn(false);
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
    setFbProfile(fresh);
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
    if (!currentUser) return;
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
      const newRide: Ride = {
        id: rideId,
        passengerId: currentUser.uid,
        passengerName: currentUser.name,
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
        createdAt: nowIso,
      };
      const driverNotif: AppNotification = {
        id: generateSafeId('notif'),
        userId: sandbox.drivers[0].uid,
        title: `Nova solicitação de ${categoryLabel}`,
        body: `${currentUser.name} solicitou corrida${paxLabel} para ${params.destination.address}.`,
        type: 'ride_requested',
        rideId,
        read: false,
        createdAt: nowIso,
        expiresAt: computeNotificationExpiresAtIso(),
      };
      setSandbox((prev) => ({
        ...prev,
        rides: [newRide, ...prev.rides],
        notifications: [driverNotif, ...prev.notifications],
      }));
      return;
    }

    const newRideId = await createRideRequest({
      passengerId: currentUser.uid,
      passengerName: currentUser.name,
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
    }).catch(() => {});
  };

  const handleAcceptRide = async (
    rideId: string,
    location?: { lat: number; lng: number }
  ): Promise<{ accepted: boolean; reason?: string }> => {
    if (!currentUser || !currentVehicle) {
      return { accepted: false, reason: 'Veículo não cadastrado.' };
    }
    const driverPixKey = sanitizePixKey(currentDriver.pixKey || '');
    const vehicleType: VehicleCategory = currentVehicle.vehicleType === 'moto' ? 'moto' : 'car';

    if (envMode === 'sandbox') {
      let accepted = false;
      let reason = '';
      setSandbox((prev) => {
        const target = prev.rides.find((r) => r.id === rideId);
        if (!target || (target.status !== 'searching_driver' && target.status !== 'requested') || target.driverId) {
          reason = 'Esta corrida já foi aceita por outro motorista ou não está mais disponível.';
          return prev;
        }
        accepted = true;
        const nowIso = new Date().toISOString();
        const updatedRides = prev.rides.map((r) =>
          r.id === rideId
            ? {
                ...r,
                driverId: currentUser.uid,
                driverName: currentUser.name,
                driverPhone: currentUser.phone,
                driverPixKey,
                vehicleInfo: {
                  vehicleType,
                  brand: currentVehicle.brand,
                  model: currentVehicle.model,
                  color: currentVehicle.color,
                  plate: currentVehicle.plate,
                  year: currentVehicle.year,
                },
                driverLocation: location || { lat: r.origin.lat, lng: r.origin.lng },
                status: 'accepted' as RideStatus,
                acceptedAt: nowIso,
              }
            : r
        );
        const passengerNotif: AppNotification = {
          id: generateSafeId('notif'),
          userId: target.passengerId,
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
      return { accepted, reason: reason || undefined };
    }

    const res = await acceptRideAtomic({
      rideId,
      driverId: currentUser.uid,
      driverName: currentUser.name,
      driverPhone: currentUser.phone,
      driverPhotoURL: currentUser.photoURL,
      driverPixKey,
      vehicle: currentVehicle,
      driverLocation: location,
    });
    if (res.accepted) {
      const target = fbOpenRides.find((r) => r.id === rideId);
      if (target) {
        await createNotificationRecord({
          userId: target.passengerId,
          title: 'Motorista aceitou a corrida',
          body: `${currentUser.name} aceitou sua solicitação.`,
          type: 'ride_accepted',
          rideId,
        });
        dispatchOneSignalPush({
          eventType: 'ride_accepted',
          title: 'Motorista aceitou a corrida',
          body: `${currentUser.name} (${currentVehicle.brand} ${currentVehicle.model} · ${currentVehicle.plate}) está indo até você.`,
          externalUserIds: [target.passengerId],
          rideId,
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
            ? { ...r, declinedBy: [...(r.declinedBy || []), currentUser.uid] }
            : r
        ),
      }));
      return;
    }
    await declineRideRequest(rideId, currentUser.uid);
  };

  const handleAdvanceRideStatus = async (
    ride: Ride,
    nextStatus: RideStatus,
    location?: { lat: number; lng: number }
  ) => {
    if (!canTransitionRideStatus(ride.status, nextStatus)) return;
    if (envMode === 'sandbox') {
      const nowIso = new Date().toISOString();
      setSandbox((prev) => {
        const updatedRides = prev.rides.map((r) => {
          if (r.id !== ride.id) return r;
          return {
            ...r,
            status: nextStatus,
            driverLocation: location || r.driverLocation,
            startedAt: nextStatus === 'in_progress' ? nowIso : r.startedAt,
            completedAt: nextStatus === 'completed' ? nowIso : r.completedAt,
            historyExpiresAt:
              nextStatus === 'completed'
                ? computeRideHistoryExpiresAtIso()
                : r.historyExpiresAt,
            finalPrice: nextStatus === 'completed' ? r.estimatedPrice : r.finalPrice,
            paymentStatus: nextStatus === 'completed' ? ('paid' as const) : r.paymentStatus,
          };
        });
        const notif: AppNotification = {
          id: generateSafeId('notif'),
          userId: ride.passengerId,
          title: RIDE_STATUS_LABELS[nextStatus],
          body: `Atualização da corrida #${ride.id.slice(-6)}: ${RIDE_STATUS_LABELS[nextStatus]}.`,
          type:
            nextStatus === 'completed'
              ? 'ride_completed'
              : nextStatus === 'in_progress'
                ? 'ride_started'
                : nextStatus === 'driver_arrived'
                  ? 'driver_arrived'
                  : 'driver_arriving',
          rideId: ride.id,
          read: false,
          createdAt: nowIso,
          expiresAt: computeNotificationExpiresAtIso(),
        };
        return {
          ...prev,
          rides: updatedRides,
          rideMessages:
            nextStatus === 'completed'
              ? prev.rideMessages.filter((m) => m.rideId !== ride.id)
              : prev.rideMessages,
          notifications: [notif, ...prev.notifications],
        };
      });
      return;
    }

    await advanceRideStatus({
      rideId: ride.id,
      currentStatus: ride.status,
      nextStatus,
      finalPrice: nextStatus === 'completed' ? ride.estimatedPrice : undefined,
      driverLocation: location,
    });
    if (nextStatus === 'completed' && currentUser) {
      deleteRideChatMessages({
        rideId: ride.id,
        role: currentUser.uid === ride.driverId ? 'driver' : 'passenger',
        uid: currentUser.uid,
      }).catch(() => {});
    }
    const eventType =
      nextStatus === 'completed'
        ? 'ride_completed'
        : nextStatus === 'in_progress'
          ? 'ride_started'
          : nextStatus === 'driver_arrived'
            ? 'driver_arrived'
            : 'driver_arriving';
    await createNotificationRecord({
      userId: ride.passengerId,
      title: RIDE_STATUS_LABELS[nextStatus],
      body: `Sua corrida foi atualizada para: ${RIDE_STATUS_LABELS[nextStatus]}.`,
      type: eventType,
      rideId: ride.id,
    });
    dispatchOneSignalPush({
      eventType,
      title: RIDE_STATUS_LABELS[nextStatus],
      body: `Sua corrida foi atualizada para: ${RIDE_STATUS_LABELS[nextStatus]}.`,
      externalUserIds: [ride.passengerId],
      rideId: ride.id,
    }).catch(() => {});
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
        const updatedRides = prev.rides.map((r) =>
          r.id === rideId
            ? {
                ...r,
                status: 'cancelled' as RideStatus,
                cancelReason: reason,
                cancelledBy,
                cancelledAt: nowIso,
                historyExpiresAt: computeRideHistoryExpiresAtIso(),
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
          rideMessages: prev.rideMessages.filter((m) => m.rideId !== rideId),
          notifications: nextNotifs,
        };
      });
      return;
    }
    await cancelRideRequest({ rideId, cancelledBy, reason });
    const cancelledRide = [...fbPassengerRides, ...fbDriverRides].find((r) => r.id === rideId);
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
      idempotencyKey: `chat-${ride.id}-${messageId}`,
    }).catch(() => {});
  };

  const handleSubmitRating = async (params: {
    rideId: string;
    driverId: string;
    score: number;
    comment: string;
  }) => {
    if (!currentUser) return;
    if (envMode === 'sandbox') {
      const nowIso = new Date().toISOString();
      const newRating: RatingRecord = {
        id: generateSafeId('rat'),
        rideId: params.rideId,
        passengerId: currentUser.uid,
        driverId: params.driverId,
        score: params.score,
        comment: params.comment,
        createdAt: nowIso,
      };
      setSandbox((prev) => {
        const allDriverRatings = [
          newRating,
          ...prev.ratings.filter((r) => r.driverId === params.driverId),
        ];
        const avg =
          allDriverRatings.reduce((s, r) => s + r.score, 0) / allDriverRatings.length;
        return {
          ...prev,
          ratings: [newRating, ...prev.ratings],
          rides: prev.rides.map((r) =>
            r.id === params.rideId ? { ...r, rated: true } : r
          ),
          drivers: prev.drivers.map((d) =>
            d.uid === params.driverId ? { ...d, rating: Number(avg.toFixed(1)) } : d
          ),
        };
      });
      return;
    }
    await submitDriverRating({
      rideId: params.rideId,
      passengerId: currentUser.uid,
      driverId: params.driverId,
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
    if (envMode === 'sandbox') {
      setSandbox((prev) => ({
        ...prev,
        drivers: prev.drivers.map((d) =>
          d.uid === currentUser.uid
            ? {
                ...d,
                online,
                available: online,
                currentLocation: location
                  ? { ...location, updatedAt: new Date().toISOString() }
                  : d.currentLocation,
                updatedAt: new Date().toISOString(),
              }
            : d
        ),
      }));
      return;
    }
    setMedianKeepScreenOn(online);
    updateDriverOnlinePushTag(online).catch(() => {});
    await setDriverOnlineStatus(currentUser.uid, online, location);
    if (location) {
      const vehicleLabel = currentVehicle
        ? `${currentVehicle.brand} ${currentVehicle.model} · ${currentVehicle.color}`
        : 'Motorista PiraMobi';
      await syncActiveDriverPresence({
        uid: currentUser.uid,
        online,
        available: online,
        gpsActive: online && gpsActive,
        lat: location.lat,
        lng: location.lng,
        vehicleType: currentVehicle?.vehicleType || 'car',
        vehicleLabel,
      });
    }
  };

  const handleSyncDriverGps = async (
    location: { lat: number; lng: number },
    gpsActive: boolean
  ) => {
    if (!currentUser || activeRole !== 'driver' || !currentDriver.online) return;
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
    const vehicleType: VehicleCategory = vehicleData.vehicleType === 'moto' ? 'moto' : 'car';
    const categoryLabel = vehicleType === 'moto' ? 'Moto' : 'Carro';
    if (envMode === 'sandbox') {
      const summary = `${categoryLabel} · ${vehicleData.brand} ${vehicleData.model} · ${vehicleData.color} · ${vehicleData.plate.toUpperCase()} · Pirapemas - MA`;
      setSandbox((prev) => ({
        ...prev,
        vehicles: prev.vehicles.map((v) =>
          v.driverId === currentUser.uid ? { ...v, ...vehicleData, vehicleType } : v
        ),
        drivers: prev.drivers.map((d) =>
          d.uid === currentUser.uid ? { ...d, vehicleSummary: summary } : d
        ),
      }));
      return;
    }
    await saveDriverAndVehicle({
      uid: currentUser.uid,
      name: currentUser.name,
      photoURL: currentUser.photoURL,
      vehicle: { ...vehicleData, vehicleType },
      existingVehicleId: fbVehicle?.id,
    });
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
      message: browserSent
        ? 'Alerta exibido neste aparelho!'
        : 'Alerta exibido no aplicativo!',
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
            type: 'system' as const,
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
        message: `Comunicado simulado no Sandbox para ${targetUsers.length} usuário(s). No app real (Firebase/Cloudflare), o disparo vai via OneSignal para todos os celulares inscritos.`,
      };
    }

    const res = await dispatchOneSignalPush({
      eventType: 'broadcast',
      title: params.title,
      body: params.body,
      targetAudience: params.audience,
    });

    if (res.ok && res.delivered) {
      return {
        ok: true,
        message: `Push enviado via OneSignal com sucesso (${res.recipients ?? 0} dispositivo(s) alcançado(s)).`,
      };
    }

    return {
      ok: false,
      message: res.error || 'Não foi possível enviar o push pelo OneSignal.',
    };
  };

  const handleUpdateSettings = async (next: TariffSettings) => {
    if (envMode === 'sandbox') {
      setSandbox((prev) => ({
        ...prev,
        settings: { ...next, updatedAt: new Date().toISOString() },
      }));
      return;
    }
    await saveTariffSettings(next);
  };

  const handleToggleUserActive = async (uid: string, active: boolean) => {
    if (envMode === 'sandbox') {
      setSandbox((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.uid === uid ? { ...u, active } : u)),
      }));
      return;
    }
    await toggleUserActiveAdmin(uid, active);
  };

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

  // --- Splash Loading Screen ---
  if (!firebaseReady && envMode !== 'sandbox') {
    return (
      <div className="min-h-[100dvh] bg-[#0A0D14] text-white flex flex-col items-center justify-center p-6 gap-4">
        <img
          src={BRAND_ASSETS.appIcon}
          alt="PiraMobi"
          referrerPolicy="no-referrer"
          className="w-20 h-20 rounded-2xl object-cover shadow-xl"
        />
        <h1 className="font-display text-2xl font-bold tracking-tight">PiraMobi</h1>
        <p className="text-xs text-slate-400">Carregando aplicativo...</p>
      </div>
    );
  }

  // --- Onboarding / Auth Screen ---
  if (!envMode) {
    return (
      <>
        <NetworkAndPwaBar />
        <AuthOnboarding
          onEnterSandbox={handleEnterSandbox}
          firebaseConnected={firebaseConnected}
          theme={theme}
          onToggleTheme={handleToggleTheme}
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
            setFbProfile(fresh);
            setFbProfileChecked(true);
          }}
        />
      </>
    );
  }

  // --- First-time Google Auth Profile Completion ---
  if (envMode === 'firebase' && fbAuthUser && fbProfileChecked && !fbProfile) {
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

  if (!currentUser) {
    return (
      <div className="min-h-screen pm-canvas flex items-center justify-center p-6">
        <p className="text-sm pm-text-muted">Carregando perfil...</p>
      </div>
    );
  }

  // Blocked user screen
  if (!currentUser.active && activeRole !== 'admin') {
    return (
      <div className="min-h-screen pm-canvas flex items-center justify-center p-6">
        <div className="max-w-md w-full pm-card border rounded-2xl p-6 space-y-4 text-center">
          <h1 className="font-display text-xl font-bold">Conta suspensa</h1>
          <p className="text-sm pm-text-muted">
            Sua conta foi bloqueada temporariamente pela administração do PiraMobi Beta.
          </p>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[44px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold"
          >
            Sair da conta
          </button>
        </div>
      </div>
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

  const activeOnlineDrivers: OnlineDriverPresence[] =
    envMode === 'sandbox'
      ? sandbox.drivers
          .filter((d) => d.online && d.currentLocation)
          .map((d) => {
            const matchedVehicle = sandbox.vehicles.find((v) => v.driverId === d.uid);
            return {
              uid: d.uid,
              online: d.online,
              available: d.available,
              gpsActive: true,
              lat: d.currentLocation!.lat,
              lng: d.currentLocation!.lng,
              vehicleType: matchedVehicle?.vehicleType || 'car',
              vehicleLabel: d.vehicleSummary?.split(' · ').slice(0, 3).join(' · '),
              updatedAt: d.updatedAt,
            };
          })
      : fbOnlineDrivers;

  const visibleSandboxRides = partitionRidesByRetention(sandbox.rides, retentionNowMs).kept;
  const visibleFbPassengerRides = partitionRidesByRetention(
    fbPassengerRides,
    retentionNowMs
  ).kept;
  const visibleFbDriverRides = partitionRidesByRetention(fbDriverRides, retentionNowMs).kept;
  const visibleFbAdminRides = partitionRidesByRetention(fbAdminRides, retentionNowMs).kept;

  return (
    <div className="min-h-screen pm-canvas flex flex-col">
      <NetworkAndPwaBar />
      <PushOptInBanner role={activeRole} onEnablePush={handleRegisterPushToken} />

      <PushActivationModal
        open={canPromptFirstEntry && !pushPromptDismissed}
        role={activeRole}
        onActivate={handleRegisterPushToken}
        onDismissForNow={() => setPushPromptDismissed(true)}
      />

      {/* Live Push Toast Alert */}
      {pushToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 right-4 z-50 max-w-sm w-[calc(100%-2rem)] bg-[#0F172A] text-white rounded-2xl p-4 shadow-xl border border-slate-700 flex items-start gap-3"
        >
          <BellRing className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-white">{pushToast.title}</p>
            <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">{pushToast.body}</p>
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

      {/* Top App Bar (Rich Dark Slate Header in both Light & Dark modes) */}
      <header className="sticky top-0 z-30 bg-[#0F172A] dark:bg-[#0B111C] text-white border-b border-slate-800 safe-pt">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          {/* Zone 1: Brand */}
          <div className="flex items-center gap-2.5 shrink-0">
            <img
              src={BRAND_ASSETS.appIcon}
              alt="PiraMobi"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover border border-white/15"
            />
            <span className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap">
              PiraMobi
            </span>
          </div>

          {/* Zone 2: Desktop Sandbox Role Switcher or Active Role Label */}
          {envMode === 'sandbox' ? (
            <div
              role="group"
              aria-label="Alternar perfil no ambiente de testes"
              className="hidden sm:flex items-center gap-1 p-1 bg-slate-800/80 border border-slate-700 rounded-xl"
            >
              {(
                [
                  { id: 'passenger', label: 'Passageiro' },
                  { id: 'driver', label: 'Motorista' },
                  { id: 'admin', label: 'Admin' },
                ] as const
              ).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSandboxRole(r.id)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    sandboxRole === r.id
                      ? 'bg-[#2563EB] text-white shadow-xs'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          ) : (
            <span className="hidden sm:inline text-xs font-medium text-slate-300 whitespace-nowrap">
              {currentUser.name} ·{' '}
              {activeRole === 'driver'
                ? 'Motorista'
                : activeRole === 'admin'
                  ? 'Administrador'
                  : 'Passageiro'}
            </span>
          )}

          {/* Zone 3: Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggleButton theme={theme} onToggle={handleToggleTheme} />
            {envMode === 'sandbox' && (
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
            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[38px] px-3 rounded-xl border border-white/15 bg-white/10 text-xs font-semibold text-white hover:bg-white/15 flex items-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sair</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4 sm:pt-6">
        {/* Mobile-only Sandbox Role Switcher (never clips on 390px) */}
        {envMode === 'sandbox' && (
          <div
            role="group"
            aria-label="Alternar perfil mobile no ambiente de testes"
            className="sm:hidden grid grid-cols-3 gap-1 p-1 pm-muted-well border rounded-xl mb-4"
          >
            {(
              [
                { id: 'passenger', label: 'Passageiro' },
                { id: 'driver', label: 'Motorista' },
                { id: 'admin', label: 'Admin' },
              ] as const
            ).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSandboxRole(r.id)}
                className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  sandboxRole === r.id
                    ? 'pm-subcard shadow-xs'
                    : 'pm-text-muted'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        )}
        {activeRole === 'passenger' && (
          <PassengerWorkspace
            user={currentUser}
            rides={
              envMode === 'sandbox'
                ? visibleSandboxRides.filter((r) => r.passengerId === currentUser.uid)
                : visibleFbPassengerRides
            }
            notifications={userNotifications}
            pushTokens={userPushTokens}
            onlineDrivers={activeOnlineDrivers}
            settings={currentSettings}
            onRequestRide={handleRequestRide}
            onCancelRide={(rideId, reason) => handleCancelRide(rideId, reason, 'passenger')}
            onSubmitRating={handleSubmitRating}
            onMarkNotificationRead={handleMarkNotificationRead}
            onUpdateProfile={handleUpdateProfile}
            onRegisterPushToken={handleRegisterPushToken}
            onRegisterExpoToken={handleRegisterExpoToken}
            onSendTestPush={handleSendTestPush}
            chatMessages={envMode === 'sandbox' ? sandbox.rideMessages : fbRideChatMessages}
            onSendChatMessage={handleSendChatMessage}
            theme={theme}
            onToggleTheme={handleToggleTheme}
          />
        )}

        {activeRole === 'driver' && (
          <DriverWorkspace
            user={currentUser}
            driver={currentDriver}
            vehicle={currentVehicle}
            driverRides={
              envMode === 'sandbox'
                ? visibleSandboxRides.filter((r) => r.driverId === currentUser.uid)
                : visibleFbDriverRides
            }
            openRides={
              envMode === 'sandbox'
                ? visibleSandboxRides.filter(
                    (r) => r.status === 'requested' || r.status === 'searching_driver'
                  )
                : fbOpenRides
            }
            notifications={userNotifications}
            pushTokens={userPushTokens}
            onlineDrivers={activeOnlineDrivers}
            onToggleOnline={handleToggleDriverOnline}
            onSyncDriverGps={handleSyncDriverGps}
            onAcceptRide={handleAcceptRide}
            onDeclineRide={handleDeclineRide}
            onAdvanceRideStatus={handleAdvanceRideStatus}
            onCancelRide={(rideId, reason) => handleCancelRide(rideId, reason, 'driver')}
            onSaveVehicle={handleSaveVehicle}
            onUpdateProfile={handleUpdateProfile}
            onUpdatePixKey={handleUpdateDriverPixKey}
            onMarkNotificationRead={handleMarkNotificationRead}
            onRegisterPushToken={handleRegisterPushToken}
            onRegisterExpoToken={handleRegisterExpoToken}
            onSendTestPush={handleSendTestPush}
            chatMessages={envMode === 'sandbox' ? sandbox.rideMessages : fbRideChatMessages}
            onSendChatMessage={handleSendChatMessage}
            theme={theme}
            onToggleTheme={handleToggleTheme}
          />
        )}

        {activeRole === 'admin' && (
          <AdminWorkspace
            users={envMode === 'sandbox' ? sandbox.users : fbAdminUsers}
            drivers={envMode === 'sandbox' ? sandbox.drivers : fbAdminDrivers}
            rides={envMode === 'sandbox' ? visibleSandboxRides : visibleFbAdminRides}
            ratings={envMode === 'sandbox' ? sandbox.ratings : fbAdminRatings}
            settings={currentSettings}
            onUpdateSettings={handleUpdateSettings}
            onToggleUserActive={handleToggleUserActive}
            onSendBroadcastPush={handleSendBroadcastPush}
          />
        )}
      </main>
    </div>
  );
}
