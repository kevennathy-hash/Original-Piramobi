import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { onAuthStateChanged } from 'firebase/auth';
import { ADMIN_EMAIL, DEFAULT_TARIFF_SETTINGS, RIDE_STATUS_LABELS } from '../constants';
import { auth, testFirestoreConnection } from '../firebase/config';
import {
  acceptRideAtomic,
  advanceRideStatus,
  cancelRideRequest,
  createNotificationRecord,
  createRideRequest,
  createUserProfileDoc,
  declineRideRequest,
  fetchTariffSettingsOnce,
  fetchUserProfile,
  loginWithEmailPassword,
  logoutFirebase,
  markNotificationRead,
  registerWithEmailPassword,
  saveDriverAndVehicle,
  saveTariffSettings,
  sendPasswordRecovery,
  setDriverOnlineStatus,
  submitDriverRating,
  subscribeAdminAllCollections,
  subscribeDriverProfile,
  subscribeDriverRides,
  subscribeDriverVehicle,
  subscribeOnlineDrivers,
  subscribeOpenRides,
  subscribePassengerRides,
  subscribeUserNotifications,
  subscribeUserPushTokens,
  syncActiveDriverPresence,
  toggleUserActiveAdmin,
  updateUserProfileDoc,
} from '../services/firestoreService';
import { registerAndroidExpoPush } from '../services/expoNotifications';
import { CACHE_TTL, clearAppCache, getCached, setCached } from '../services/localCache';
import type {
  AppNotification,
  DriverProfile,
  GeoPointData,
  OnlineDriverPresence,
  PaymentMethod,
  PushTokenRecord,
  RatingRecord,
  Ride,
  RideStatus,
  TariffSettings,
  UserProfile,
  Vehicle,
  VehicleType,
} from '../types';

function roughDistanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const dLat = (b.lat - a.lat) * 111320;
  const dLng = (b.lng - a.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.sqrt(dLat * dLat + dLng * dLng);
}

interface PiraMobiContextValue {
  ready: boolean;
  firebaseConnected: boolean;
  user: UserProfile | null;
  driver: DriverProfile | null;
  vehicle: Vehicle | null;
  settings: TariffSettings;
  passengerRides: Ride[];
  driverRides: Ride[];
  openRides: Ride[];
  onlineDrivers: OnlineDriverPresence[];
  notifications: AppNotification[];
  pushTokens: PushTokenRecord[];
  adminUsers: UserProfile[];
  adminRides: Ride[];
  adminRatings: RatingRecord[];
  login: (email: string, password: string) => Promise<void>;
  register: (params: {
    name: string;
    email: string;
    phone: string;
    password: string;
    role: 'passenger' | 'driver';
    vehicle?: Omit<Vehicle, 'id' | 'driverId'>;
  }) => Promise<void>;
  recoverPassword: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  requestRide: (params: {
    origin: GeoPointData;
    destination: GeoPointData;
    distanceKm: number;
    estimatedPrice: number;
    paymentMethod: PaymentMethod;
    vehicleType: VehicleType;
  }) => Promise<void>;
  acceptRide: (
    rideId: string,
    location?: { lat: number; lng: number }
  ) => Promise<{ accepted: boolean; reason?: string }>;
  declineRide: (rideId: string) => Promise<void>;
  advanceRide: (
    ride: Ride,
    nextStatus: RideStatus,
    location?: { lat: number; lng: number }
  ) => Promise<void>;
  cancelRide: (rideId: string, reason: string, by: 'passenger' | 'driver') => Promise<void>;
  toggleDriverOnline: (
    online: boolean,
    location: { lat: number; lng: number },
    gpsActive: boolean
  ) => Promise<void>;
  syncDriverGps: (location: { lat: number; lng: number }, gpsActive: boolean) => Promise<void>;
  saveVehicle: (vehicle: Omit<Vehicle, 'id' | 'driverId'>) => Promise<void>;
  updateProfile: (updates: { name: string; phone: string }) => Promise<void>;
  markRead: (id: string) => Promise<void>;
  enablePush: () => Promise<{ token: string | null; message: string }>;
  rateDriver: (params: {
    rideId: string;
    driverId: string;
    score: number;
    comment: string;
  }) => Promise<void>;
  updateSettings: (next: TariffSettings) => Promise<void>;
  toggleUserActive: (uid: string, active: boolean) => Promise<void>;
}

const PiraMobiContext = createContext<PiraMobiContextValue | null>(null);

export function PiraMobiProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [firebaseConnected, setFirebaseConnected] = useState(true);
  const [isForeground, setIsForeground] = useState(AppState.currentState === 'active');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [driver, setDriver] = useState<DriverProfile | null>(null);
  const [vehicle, setVehicle] = useState<Vehicle | null>(null);
  const [settings, setSettings] = useState<TariffSettings>(DEFAULT_TARIFF_SETTINGS);
  const [passengerRides, setPassengerRides] = useState<Ride[]>([]);
  const [driverRides, setDriverRides] = useState<Ride[]>([]);
  const [openRides, setOpenRides] = useState<Ride[]>([]);
  const [onlineDrivers, setOnlineDrivers] = useState<OnlineDriverPresence[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [pushTokens, setPushTokens] = useState<PushTokenRecord[]>([]);
  const [adminUsers, setAdminUsers] = useState<UserProfile[]>([]);
  const [adminRides, setAdminRides] = useState<Ride[]>([]);
  const [adminRatings, setAdminRatings] = useState<RatingRecord[]>([]);

  const lastGpsSyncRef = useRef<{ lat: number; lng: number; at: number } | null>(null);

  // Pause non-essential Firestore listeners automatically when Android app is backgrounded
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      setIsForeground(nextState === 'active');
    });
    return () => sub.remove();
  }, []);

  // Load cached tariffs once (6h TTL) instead of keeping an always-open listener
  useEffect(() => {
    let active = true;
    (async () => {
      const cachedTariff = await getCached<TariffSettings>('tariff_settings');
      if (cachedTariff && active) {
        setSettings(cachedTariff);
        return;
      }
      const fresh = await fetchTariffSettingsOnce();
      if (active) {
        setSettings(fresh);
        await setCached('tariff_settings', fresh, CACHE_TTL.TARIFF_SETTINGS);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    testFirestoreConnection().then(setFirebaseConnected);
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        try {
          const cachedProfile = await getCached<UserProfile>(`user_profile_${fbUser.uid}`);
          if (cachedProfile) {
            setUser(cachedProfile);
            setReady(true);
          }
          const prof = await fetchUserProfile(fbUser.uid);
          setUser(prof);
          if (prof) {
            await setCached(`user_profile_${fbUser.uid}`, prof, CACHE_TTL.USER_PROFILE);
          }
        } catch {
          setUser(null);
        }
      } else {
        setUser(null);
      }
      setReady(true);
    });
    return () => unsub();
  }, []);

  // Hydrate cached rides immediately so UI loads offline/instantly before Firestore snapshot arrives
  useEffect(() => {
    if (!user) return;
    if (user.role === 'passenger') {
      getCached<Ride[]>(`rides_passenger_${user.uid}`).then((cached) => {
        if (cached && cached.length > 0) setPassengerRides(cached);
      });
    } else if (user.role === 'driver') {
      getCached<Ride[]>(`rides_driver_${user.uid}`).then((cached) => {
        if (cached && cached.length > 0) setDriverRides(cached);
      });
    }
  }, [user]);

  // Attach real-time Firestore listeners ONLY while the app is in foreground (saves battery & Firestore reads)
  useEffect(() => {
    if (!user || !isForeground) return;
    const unsubs: Array<() => void> = [
      subscribeUserNotifications(user.uid, setNotifications),
      subscribeUserPushTokens(user.uid, setPushTokens),
      subscribeOnlineDrivers(setOnlineDrivers),
    ];

    if (user.role === 'passenger') {
      unsubs.push(
        subscribePassengerRides(user.uid, (rides) => {
          setPassengerRides(rides);
          setCached(`rides_passenger_${user.uid}`, rides.slice(0, 15), CACHE_TTL.RIDES_SNAPSHOT);
        })
      );
    } else if (user.role === 'driver') {
      unsubs.push(subscribeDriverProfile(user.uid, setDriver));
      unsubs.push(subscribeDriverVehicle(user.uid, setVehicle));
      unsubs.push(
        subscribeDriverRides(user.uid, (rides) => {
          setDriverRides(rides);
          setCached(`rides_driver_${user.uid}`, rides.slice(0, 15), CACHE_TTL.RIDES_SNAPSHOT);
        })
      );
      unsubs.push(subscribeOpenRides(setOpenRides));
    } else if (user.role === 'admin' || user.email === ADMIN_EMAIL) {
      unsubs.push(
        subscribeAdminAllCollections({
          onUsers: setAdminUsers,
          onRides: setAdminRides,
          onRatings: setAdminRatings,
        })
      );
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [user, isForeground]);

  const value: PiraMobiContextValue = {
    ready,
    firebaseConnected,
    user,
    driver,
    vehicle,
    settings,
    passengerRides,
    driverRides,
    openRides,
    onlineDrivers,
    notifications,
    pushTokens,
    adminUsers,
    adminRides,
    adminRatings,
    login: loginWithEmailPassword,
    register: async (params) => {
      const uid = await registerWithEmailPassword(params.email, params.password, params.name);
      await createUserProfileDoc({
        uid,
        name: params.name,
        email: params.email,
        phone: params.phone,
        role: params.role,
      });
      if (params.role === 'driver' && params.vehicle) {
        await saveDriverAndVehicle({ uid, name: params.name, vehicle: params.vehicle });
      }
      const fresh = await fetchUserProfile(uid);
      setUser(fresh);
      if (fresh) {
        await setCached(`user_profile_${uid}`, fresh, CACHE_TTL.USER_PROFILE);
      }
    },
    recoverPassword: sendPasswordRecovery,
    logout: async () => {
      await logoutFirebase();
      await clearAppCache();
      setUser(null);
    },
    requestRide: async (params) => {
      if (!user) return;
      await createRideRequest({
        passengerId: user.uid,
        passengerName: user.name,
        origin: params.origin,
        destination: params.destination,
        distanceKm: params.distanceKm,
        estimatedPrice: params.estimatedPrice,
        paymentMethod: params.paymentMethod,
        vehicleType: params.vehicleType,
        expirationSeconds: settings.requestExpirationSeconds,
      });
    },
    acceptRide: async (rideId, location) => {
      if (!user || !vehicle) {
        return { accepted: false, reason: 'Cadastre seu veículo antes de aceitar corridas.' };
      }
      const res = await acceptRideAtomic({
        rideId,
        driverId: user.uid,
        driverName: user.name,
        driverPhone: user.phone,
        vehicle,
        driverLocation: location,
      });
      if (res.accepted) {
        const target = openRides.find((r) => r.id === rideId);
        if (target) {
          await createNotificationRecord({
            userId: target.passengerId,
            title: 'Motorista aceitou a corrida',
            body: `${user.name} (${vehicle.brand} ${vehicle.model} · ${vehicle.plate}) aceitou sua corrida.`,
            type: 'ride_accepted',
            rideId,
          });
        }
      }
      return res;
    },
    declineRide: async (rideId) => {
      if (!user) return;
      await declineRideRequest(rideId, user.uid);
    },
    advanceRide: async (ride, nextStatus, location) => {
      await advanceRideStatus({
        rideId: ride.id,
        currentStatus: ride.status,
        nextStatus,
        finalPrice: nextStatus === 'completed' ? ride.estimatedPrice : undefined,
        driverLocation: location,
      });
      await createNotificationRecord({
        userId: ride.passengerId,
        title: RIDE_STATUS_LABELS[nextStatus],
        body: `Atualização da corrida: ${RIDE_STATUS_LABELS[nextStatus]}.`,
        type:
          nextStatus === 'completed'
            ? 'ride_completed'
            : nextStatus === 'in_progress'
              ? 'ride_started'
              : nextStatus === 'driver_arrived'
                ? 'driver_arrived'
                : 'driver_arriving',
        rideId: ride.id,
      });
    },
    cancelRide: async (rideId, reason, by) => {
      await cancelRideRequest({ rideId, cancelledBy: by, reason });
    },
    toggleDriverOnline: async (online, location, gpsActive) => {
      if (!user) return;
      lastGpsSyncRef.current = { lat: location.lat, lng: location.lng, at: Date.now() };
      await setDriverOnlineStatus(user.uid, online, location);
      await syncActiveDriverPresence({
        uid: user.uid,
        online,
        available: online,
        gpsActive: online && gpsActive,
        lat: location.lat,
        lng: location.lng,
        vehicleType: vehicle?.vehicleType === 'moto' ? 'moto' : 'car',
        vehicleLabel: vehicle
          ? `${vehicle.vehicleType === 'moto' ? 'Moto' : 'Carro'} · ${vehicle.brand} ${vehicle.model} · ${vehicle.color}`
          : 'Motorista PiraMobi',
      });
    },
    syncDriverGps: async (location, gpsActive) => {
      if (!user || !driver?.online) return;
      const now = Date.now();
      const prev = lastGpsSyncRef.current;
      if (prev && now - prev.at < 20000 && roughDistanceMeters(prev, location) < 40) {
        return; // Skip redundant write to save Firestore quota & mobile data
      }
      lastGpsSyncRef.current = { lat: location.lat, lng: location.lng, at: now };
      await syncActiveDriverPresence({
        uid: user.uid,
        online: true,
        available: driver.available,
        gpsActive,
        lat: location.lat,
        lng: location.lng,
        vehicleType: vehicle?.vehicleType === 'moto' ? 'moto' : 'car',
        vehicleLabel: vehicle
          ? `${vehicle.vehicleType === 'moto' ? 'Moto' : 'Carro'} · ${vehicle.brand} ${vehicle.model} · ${vehicle.color}`
          : 'Motorista PiraMobi',
      });
    },
    saveVehicle: async (v) => {
      if (!user) return;
      await saveDriverAndVehicle({
        uid: user.uid,
        name: user.name,
        vehicle: v,
        existingVehicleId: vehicle?.id,
      });
    },
    updateProfile: async (updates) => {
      if (!user) return;
      await updateUserProfileDoc(user.uid, updates);
      const fresh = await fetchUserProfile(user.uid);
      setUser(fresh);
      if (fresh) {
        await setCached(`user_profile_${user.uid}`, fresh, CACHE_TTL.USER_PROFILE);
      }
    },
    markRead: markNotificationRead,
    enablePush: async () => {
      if (!user) return { token: null, message: 'Faça login para ativar notificações Push.' };
      return registerAndroidExpoPush(user.uid);
    },
    rateDriver: async (params) => {
      if (!user) return;
      await submitDriverRating({
        rideId: params.rideId,
        passengerId: user.uid,
        driverId: params.driverId,
        score: params.score,
        comment: params.comment,
      });
    },
    updateSettings: async (next) => {
      await saveTariffSettings(next);
      setSettings(next);
      await setCached('tariff_settings', next, CACHE_TTL.TARIFF_SETTINGS);
    },
    toggleUserActive: toggleUserActiveAdmin,
  };

  return <PiraMobiContext.Provider value={value}>{children}</PiraMobiContext.Provider>;
}

export function usePiraMobi(): PiraMobiContextValue {
  const ctx = useContext(PiraMobiContext);
  if (!ctx) {
    throw new Error('usePiraMobi deve ser usado dentro de PiraMobiProvider');
  }
  return ctx;
}
