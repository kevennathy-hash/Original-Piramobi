import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { ADMIN_EMAIL, DEFAULT_TARIFF_SETTINGS } from '../constants';
import { auth, db, handleFirestoreError, OperationType } from '../firebase/config';
import type {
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
} from '../types';
import { canTransitionRideStatus, generateSafeId, sanitizePixKey } from '../utils/rideEngine';
import {
  NOTIFICATION_RETENTION_MS,
  RIDE_HISTORY_RETENTION_MS,
} from '../utils/rideHistoryRetention';

function tsToIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    return new Date((val as { seconds: number }).seconds * 1000).toISOString();
  }
  return new Date().toISOString();
}

export async function loginWithGoogle(): Promise<void> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await signInWithPopup(auth, provider);
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: string }).code)
        : '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      throw new Error(
        'O navegador bloqueou ou fechou a janela do Google. Se estiver no app instalado (PWA/Android) ou navegador interno, use a opção "Criar conta" ou "Entrar" com E-mail e Senha abaixo.'
      );
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        'Domínio ainda não autorizado no Firebase Authentication. Adicione este endereço em Authentication → Settings → Authorized domains.'
      );
    }
    throw err;
  }
}

export async function loginWithEmailPassword(email: string, password: string): Promise<void> {
  await signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function registerWithEmailPassword(
  email: string,
  password: string,
  name: string
): Promise<string> {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await updateProfile(cred.user, { displayName: name.trim() });
  try {
    await sendEmailVerification(cred.user);
  } catch {
    // Verification email optional if rate-limited
  }
  return cred.user.uid;
}

export async function sendPasswordRecovery(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function logoutFirebase(): Promise<void> {
  await signOut(auth);
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      uid: d.uid,
      name: d.name,
      email: d.email,
      phone: d.phone,
      role: d.email === ADMIN_EMAIL ? 'admin' : (d.role as UserRole),
      photoURL: d.photoURL || '',
      createdAt: tsToIso(d.createdAt),
      active: Boolean(d.active),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createUserProfileDoc(params: {
  uid: string;
  name: string;
  email: string;
  phone: string;
  role: 'passenger' | 'driver';
  photoURL?: string;
}): Promise<void> {
  const path = `users/${params.uid}`;
  const ref = doc(db, 'users', params.uid);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        name: params.name.trim().slice(0, 100),
        phone: params.phone.trim().slice(0, 25),
        photoURL: (params.photoURL || '').slice(0, 500),
      });
      return;
    }
    await setDoc(ref, {
      uid: params.uid,
      name: params.name.trim().slice(0, 100),
      email: params.email.trim().slice(0, 150),
      phone: params.phone.trim().slice(0, 25),
      role: params.role,
      photoURL: (params.photoURL || '').slice(0, 500),
      active: true,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateUserProfileDoc(
  uid: string,
  updates: { name: string; phone: string; photoURL?: string }
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      name: updates.name.trim().slice(0, 100),
      phone: updates.phone.trim().slice(0, 25),
      photoURL: (updates.photoURL || '').slice(0, 500),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveDriverAndVehicle(params: {
  uid: string;
  name: string;
  photoURL?: string;
  vehicle: Omit<Vehicle, 'id' | 'driverId'>;
  existingVehicleId?: string;
}): Promise<string> {
  const vehicleId = params.existingVehicleId || generateSafeId('veh');
  const vehiclePath = `vehicles/${vehicleId}`;
  const driverPath = `drivers/${params.uid}`;
  const vehicleType: VehicleCategory = params.vehicle.vehicleType === 'moto' ? 'moto' : 'car';
  try {
    await setDoc(doc(db, 'vehicles', vehicleId), {
      id: vehicleId,
      driverId: params.uid,
      vehicleType,
      brand: params.vehicle.brand.trim().slice(0, 60),
      model: params.vehicle.model.trim().slice(0, 60),
      color: params.vehicle.color.trim().slice(0, 40),
      plate: params.vehicle.plate.toUpperCase().trim().slice(0, 10),
      year: Number(params.vehicle.year),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, vehiclePath);
  }

  try {
    const categoryLabel = vehicleType === 'moto' ? 'Moto' : 'Carro';
    const summary = `${categoryLabel} · ${params.vehicle.brand} ${params.vehicle.model} · ${params.vehicle.color} · ${params.vehicle.plate.toUpperCase()}`.slice(
      0,
      160
    );
    const driverRef = doc(db, 'drivers', params.uid);
    const existing = await getDoc(driverRef);
    if (existing.exists()) {
      await updateDoc(driverRef, {
        name: params.name.trim().slice(0, 100),
        photoURL: (params.photoURL || '').slice(0, 500),
        vehicleId,
        vehicleSummary: summary,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(driverRef, {
        uid: params.uid,
        name: params.name.trim().slice(0, 100),
        photoURL: (params.photoURL || '').slice(0, 500),
        online: false,
        available: false,
        vehicleId,
        vehicleSummary: summary,
        rating: 5.0,
        totalRides: 0,
        totalEarnings: 0,
        updatedAt: serverTimestamp(),
      });
    }
    return vehicleId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, driverPath);
  }
}

export async function updateDriverPixKey(uid: string, pixKey: string): Promise<void> {
  const path = `drivers/${uid}`;
  const cleanKey = sanitizePixKey(pixKey);
  try {
    await updateDoc(doc(db, 'drivers', uid), {
      pixKey: cleanKey,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setDriverOnlineStatus(
  uid: string,
  online: boolean,
  location?: { lat: number; lng: number }
): Promise<void> {
  const path = `drivers/${uid}`;
  try {
    const payload: Record<string, unknown> = {
      online,
      available: online,
      updatedAt: serverTimestamp(),
    };
    if (location) {
      payload.currentLocation = {
        lat: location.lat,
        lng: location.lng,
        updatedAt: new Date().toISOString(),
      };
    }
    await updateDoc(doc(db, 'drivers', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncActiveDriverPresence(params: {
  uid: string;
  online: boolean;
  available: boolean;
  gpsActive: boolean;
  lat: number;
  lng: number;
  vehicleType?: VehicleCategory;
  vehicleLabel?: string;
}): Promise<void> {
  const path = `activeDrivers/${params.uid}`;
  try {
    await setDoc(doc(db, 'activeDrivers', params.uid), {
      uid: params.uid,
      online: params.online,
      available: params.available,
      gpsActive: params.gpsActive,
      lat: params.lat,
      lng: params.lng,
      vehicleType: params.vehicleType === 'moto' ? 'moto' : 'car',
      vehicleLabel: (params.vehicleLabel || 'Motorista PiraMobi').slice(0, 80),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createRideRequest(params: {
  passengerId: string;
  passengerName: string;
  origin: GeoPointData;
  destination: GeoPointData;
  distanceKm: number;
  passengerCount?: number;
  vehicleType?: VehicleCategory;
  estimatedPrice: number;
  paymentMethod: PaymentMethod;
  expirationSeconds: number;
}): Promise<string> {
  const rideId = generateSafeId('ride');
  const path = `rides/${rideId}`;
  const vehicleType: VehicleCategory = params.vehicleType === 'moto' ? 'moto' : 'car';
  const safePassengerCount =
    vehicleType === 'moto' ? 1 : Math.max(1, Math.min(6, Math.round(params.passengerCount ?? 1)));
  try {
    await setDoc(doc(db, 'rides', rideId), {
      id: rideId,
      passengerId: params.passengerId,
      passengerName: params.passengerName.slice(0, 100),
      driverId: '',
      vehicleType,
      origin: {
        address: params.origin.address.slice(0, 240),
        lat: params.origin.lat,
        lng: params.origin.lng,
      },
      destination: {
        address: params.destination.address.slice(0, 240),
        lat: params.destination.lat,
        lng: params.destination.lng,
      },
      distanceKm: params.distanceKm,
      passengerCount: safePassengerCount,
      estimatedPrice: params.estimatedPrice,
      paymentMethod: params.paymentMethod,
      paymentStatus: 'pending',
      status: 'searching_driver',
      declinedBy: [],
      expiresAt: Date.now() + params.expirationSeconds * 1000,
      rated: false,
      createdAt: serverTimestamp(),
    });
    return rideId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Atomic exclusive ride acceptance using Firestore runTransaction.
 * Guarantees that two drivers cannot accept the same ride simultaneously.
 */
export async function acceptRideAtomic(params: {
  rideId: string;
  driverId: string;
  driverName: string;
  driverPhone: string;
  driverPhotoURL?: string;
  driverPixKey?: string;
  vehicle: Vehicle;
  driverLocation?: { lat: number; lng: number };
}): Promise<{ accepted: boolean; reason?: string }> {
  const path = `rides/${params.rideId}`;
  try {
    return await runTransaction(db, async (tx) => {
      const rideRef = doc(db, 'rides', params.rideId);
      const snap = await tx.get(rideRef);
      if (!snap.exists()) {
        return { accepted: false, reason: 'Corrida não encontrada.' };
      }
      const data = snap.data();
      if (
        (data.status !== 'requested' && data.status !== 'searching_driver') ||
        (data.driverId && data.driverId !== '')
      ) {
        return {
          accepted: false,
          reason: 'Outro motorista já aceitou esta corrida ou ela não está mais disponível.',
        };
      }
      const vehicleType: VehicleCategory = params.vehicle.vehicleType === 'moto' ? 'moto' : 'car';
      tx.update(rideRef, {
        driverId: params.driverId,
        driverName: params.driverName.slice(0, 100),
        driverPhone: params.driverPhone.slice(0, 25),
        driverPhotoURL: (params.driverPhotoURL || '').slice(0, 500),
        driverPixKey: sanitizePixKey(params.driverPixKey || ''),
        vehicleInfo: {
          vehicleType,
          brand: params.vehicle.brand,
          model: params.vehicle.model,
          color: params.vehicle.color,
          plate: params.vehicle.plate,
          year: params.vehicle.year,
        },
        driverLocation: params.driverLocation || { lat: data.origin.lat, lng: data.origin.lng },
        status: 'accepted',
        acceptedAt: serverTimestamp(),
      });
      return { accepted: true };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function declineRideRequest(rideId: string, driverId: string): Promise<void> {
  const path = `rides/${rideId}`;
  try {
    await updateDoc(doc(db, 'rides', rideId), {
      declinedBy: arrayUnion(driverId),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function advanceRideStatus(params: {
  rideId: string;
  currentStatus: RideStatus;
  nextStatus: RideStatus;
  finalPrice?: number;
  driverLocation?: { lat: number; lng: number };
}): Promise<void> {
  if (!canTransitionRideStatus(params.currentStatus, params.nextStatus)) {
    throw new Error(`Transição inválida de ${params.currentStatus} para ${params.nextStatus}.`);
  }
  const path = `rides/${params.rideId}`;
  try {
    const payload: Record<string, unknown> = { status: params.nextStatus };
    if (params.driverLocation) payload.driverLocation = params.driverLocation;
    if (params.nextStatus === 'in_progress') payload.startedAt = serverTimestamp();
    if (params.nextStatus === 'completed') {
      payload.completedAt = serverTimestamp();
      payload.historyExpiresAt = Timestamp.fromMillis(Date.now() + RIDE_HISTORY_RETENTION_MS);
      if (typeof params.finalPrice === 'number') payload.finalPrice = params.finalPrice;
      payload.paymentStatus = 'paid';
    }
    await updateDoc(doc(db, 'rides', params.rideId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelRideRequest(params: {
  rideId: string;
  cancelledBy: 'passenger' | 'driver' | 'admin';
  reason: string;
}): Promise<void> {
  const path = `rides/${params.rideId}`;
  try {
    await updateDoc(doc(db, 'rides', params.rideId), {
      status: 'cancelled',
      cancelledBy: params.cancelledBy,
      cancelReason: params.reason.trim().slice(0, 240),
      cancelledAt: serverTimestamp(),
      historyExpiresAt: Timestamp.fromMillis(Date.now() + RIDE_HISTORY_RETENTION_MS),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function expireRideRequest(rideId: string): Promise<void> {
  const path = `rides/${rideId}`;
  try {
    await updateDoc(doc(db, 'rides', rideId), {
      status: 'expired',
      historyExpiresAt: Timestamp.fromMillis(Date.now() + RIDE_HISTORY_RETENTION_MS),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createNotificationRecord(params: {
  userId: string;
  title: string;
  body: string;
  type: AppNotification['type'];
  rideId?: string;
}): Promise<void> {
  const notifId = generateSafeId('notif');
  const path = `notifications/${notifId}`;
  try {
    await setDoc(doc(db, 'notifications', notifId), {
      id: notifId,
      userId: params.userId,
      title: params.title.slice(0, 120),
      body: params.body.slice(0, 400),
      type: params.type,
      rideId: params.rideId || '',
      read: false,
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + NOTIFICATION_RETENTION_MS),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function registerDevicePushToken(
  userId: string,
  token: string,
  platform: 'android' | 'ios' | 'web' = 'web'
): Promise<void> {
  const tokenId = generateSafeId('tok');
  const path = `pushTokens/${tokenId}`;
  try {
    await setDoc(doc(db, 'pushTokens', tokenId), {
      id: tokenId,
      userId,
      token: token.slice(0, 300),
      platform,
      active: true,
      registeredAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function submitDriverRating(params: {
  rideId: string;
  passengerId: string;
  driverId: string;
  score: number;
  comment: string;
}): Promise<void> {
  const ratingId = generateSafeId('rat');
  const path = `ratings/${ratingId}`;
  try {
    await setDoc(doc(db, 'ratings', ratingId), {
      id: ratingId,
      rideId: params.rideId,
      passengerId: params.passengerId,
      driverId: params.driverId,
      score: Math.min(5, Math.max(1, Math.round(params.score))),
      comment: params.comment.trim().slice(0, 400),
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'rides', params.rideId), { rated: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveTariffSettings(settings: TariffSettings): Promise<void> {
  const path = 'settings/default';
  try {
    await setDoc(doc(db, 'settings', 'default'), {
      baseFare: Number(settings.baseFare),
      pricePerKm: Number(settings.pricePerKm),
      pricePerMinute: Number(settings.pricePerMinute ?? DEFAULT_TARIFF_SETTINGS.pricePerMinute),
      extraPassengerFeePercent: Number(
        settings.extraPassengerFeePercent ?? DEFAULT_TARIFF_SETTINGS.extraPassengerFeePercent
      ),
      minimumFare: Number(settings.minimumFare),
      motoBaseFare: Number(settings.motoBaseFare ?? DEFAULT_TARIFF_SETTINGS.motoBaseFare),
      motoPricePerKm: Number(settings.motoPricePerKm ?? DEFAULT_TARIFF_SETTINGS.motoPricePerKm),
      motoPricePerMinute: Number(
        settings.motoPricePerMinute ?? DEFAULT_TARIFF_SETTINGS.motoPricePerMinute
      ),
      motoMinimumFare: Number(settings.motoMinimumFare ?? DEFAULT_TARIFF_SETTINGS.motoMinimumFare),
      currency: settings.currency || 'BRL',
      searchRadius: Number(settings.searchRadius),
      requestExpirationSeconds: Number(settings.requestExpirationSeconds),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleUserActiveAdmin(uid: string, active: boolean): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), { active });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeTariffSettings(cb: (settings: TariffSettings) => void): () => void {
  const path = 'settings/default';
  return onSnapshot(
    doc(db, 'settings', 'default'),
    (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        cb({
          baseFare: Number(d.baseFare ?? DEFAULT_TARIFF_SETTINGS.baseFare),
          pricePerKm: Number(d.pricePerKm ?? DEFAULT_TARIFF_SETTINGS.pricePerKm),
          pricePerMinute: Number(d.pricePerMinute ?? DEFAULT_TARIFF_SETTINGS.pricePerMinute),
          extraPassengerFeePercent: Number(
            d.extraPassengerFeePercent ?? DEFAULT_TARIFF_SETTINGS.extraPassengerFeePercent
          ),
          minimumFare: Number(d.minimumFare ?? DEFAULT_TARIFF_SETTINGS.minimumFare),
          motoBaseFare: Number(d.motoBaseFare ?? DEFAULT_TARIFF_SETTINGS.motoBaseFare),
          motoPricePerKm: Number(d.motoPricePerKm ?? DEFAULT_TARIFF_SETTINGS.motoPricePerKm),
          motoPricePerMinute: Number(
            d.motoPricePerMinute ?? DEFAULT_TARIFF_SETTINGS.motoPricePerMinute
          ),
          motoMinimumFare: Number(d.motoMinimumFare ?? DEFAULT_TARIFF_SETTINGS.motoMinimumFare),
          currency: d.currency || 'BRL',
          searchRadius: Number(d.searchRadius ?? DEFAULT_TARIFF_SETTINGS.searchRadius),
          requestExpirationSeconds: Number(
            d.requestExpirationSeconds ?? DEFAULT_TARIFF_SETTINGS.requestExpirationSeconds
          ),
          updatedAt: d.updatedAt ? tsToIso(d.updatedAt) : undefined,
        });
      } else {
        cb(DEFAULT_TARIFF_SETTINGS);
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

function mapRideDoc(d: Record<string, unknown>): Ride {
  return {
    id: String(d.id),
    passengerId: String(d.passengerId),
    passengerName: String(d.passengerName || 'Passageiro'),
    driverId: d.driverId ? String(d.driverId) : undefined,
    driverName: d.driverName ? String(d.driverName) : undefined,
    driverPhone: d.driverPhone ? String(d.driverPhone) : undefined,
    driverPhotoURL: d.driverPhotoURL ? String(d.driverPhotoURL) : undefined,
    driverPixKey: d.driverPixKey ? String(d.driverPixKey) : undefined,
    vehicleType: d.vehicleType === 'moto' ? 'moto' : 'car',
    vehicleInfo: d.vehicleInfo as Ride['vehicleInfo'],
    driverLocation: d.driverLocation as Ride['driverLocation'],
    origin: d.origin as GeoPointData,
    destination: d.destination as GeoPointData,
    distanceKm: Number(d.distanceKm ?? 0),
    passengerCount: d.passengerCount !== undefined ? Number(d.passengerCount) : 1,
    estimatedPrice: Number(d.estimatedPrice ?? 0),
    finalPrice: d.finalPrice !== undefined ? Number(d.finalPrice) : undefined,
    paymentMethod: (d.paymentMethod as PaymentMethod) || 'pix',
    paymentStatus: (d.paymentStatus as 'pending' | 'paid') || 'pending',
    status: d.status as RideStatus,
    cancelReason: d.cancelReason ? String(d.cancelReason) : undefined,
    cancelledBy: d.cancelledBy as Ride['cancelledBy'],
    declinedBy: Array.isArray(d.declinedBy) ? (d.declinedBy as string[]) : [],
    expiresAt: typeof d.expiresAt === 'number' ? d.expiresAt : undefined,
    rated: Boolean(d.rated),
    createdAt: tsToIso(d.createdAt),
    acceptedAt: d.acceptedAt ? tsToIso(d.acceptedAt) : undefined,
    startedAt: d.startedAt ? tsToIso(d.startedAt) : undefined,
    completedAt: d.completedAt ? tsToIso(d.completedAt) : undefined,
    cancelledAt: d.cancelledAt ? tsToIso(d.cancelledAt) : undefined,
    historyExpiresAt: d.historyExpiresAt ? tsToIso(d.historyExpiresAt) : undefined,
  };
}

export function subscribePassengerRides(uid: string, cb: (rides: Ride[]) => void): () => void {
  const path = 'rides';
  const q = query(collection(db, 'rides'), where('passengerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((docSnap) => mapRideDoc(docSnap.data()))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      cb(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeDriverRides(uid: string, cb: (rides: Ride[]) => void): () => void {
  const path = 'rides';
  const q = query(collection(db, 'rides'), where('driverId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((docSnap) => mapRideDoc(docSnap.data()))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      cb(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeOpenRides(cb: (rides: Ride[]) => void): () => void {
  const path = 'rides';
  const q = query(collection(db, 'rides'), where('status', 'in', ['requested', 'searching_driver']));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((docSnap) => mapRideDoc(docSnap.data()))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      cb(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeUserNotifications(
  uid: string,
  cb: (notifications: AppNotification[]) => void
): () => void {
  const path = 'notifications';
  const q = query(collection(db, 'notifications'), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id),
            userId: String(d.userId),
            title: String(d.title),
            body: String(d.body),
            type: d.type as AppNotification['type'],
            rideId: d.rideId ? String(d.rideId) : undefined,
            read: Boolean(d.read),
            createdAt: tsToIso(d.createdAt),
            expiresAt: d.expiresAt ? tsToIso(d.expiresAt) : undefined,
          };
        })
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      cb(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeDriverVehicle(uid: string, cb: (vehicle: Vehicle | null) => void): () => void {
  const path = 'vehicles';
  const q = query(collection(db, 'vehicles'), where('driverId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty) {
        cb(null);
      } else {
        const d = snap.docs[0].data();
        cb({
          id: String(d.id),
          driverId: String(d.driverId),
          vehicleType: d.vehicleType === 'moto' ? 'moto' : 'car',
          brand: String(d.brand),
          model: String(d.model),
          color: String(d.color),
          plate: String(d.plate),
          year: Number(d.year),
        });
      }
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeDriverProfile(
  uid: string,
  cb: (driver: DriverProfile | null) => void
): () => void {
  const path = `drivers/${uid}`;
  return onSnapshot(
    doc(db, 'drivers', uid),
    (snap) => {
      if (!snap.exists()) {
        cb(null);
      } else {
        const d = snap.data();
        cb({
          uid: String(d.uid),
          name: String(d.name || 'Motorista'),
          photoURL: d.photoURL ? String(d.photoURL) : undefined,
          pixKey: d.pixKey ? String(d.pixKey) : undefined,
          online: Boolean(d.online),
          available: Boolean(d.available),
          currentLocation: d.currentLocation,
          vehicleId: d.vehicleId,
          vehicleSummary: d.vehicleSummary,
          rating: Number(d.rating ?? 5),
          totalRides: Number(d.totalRides ?? 0),
          totalEarnings: Number(d.totalEarnings ?? 0),
          updatedAt: tsToIso(d.updatedAt),
        });
      }
    },
    (error) => handleFirestoreError(error, OperationType.GET, path)
  );
}

export function subscribeOnlineDrivers(
  cb: (drivers: OnlineDriverPresence[]) => void
): () => void {
  const path = 'activeDrivers';
  const q = query(
    collection(db, 'activeDrivers'),
    where('online', '==', true),
    where('gpsActive', '==', true)
  );
  return onSnapshot(
    q,
    (snap) => {
      cb(
        snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            uid: String(d.uid),
            online: Boolean(d.online),
            available: Boolean(d.available),
            gpsActive: Boolean(d.gpsActive),
            lat: Number(d.lat),
            lng: Number(d.lng),
            vehicleType: d.vehicleType === 'moto' ? 'moto' : 'car',
            vehicleLabel: d.vehicleLabel ? String(d.vehicleLabel) : undefined,
            updatedAt: tsToIso(d.updatedAt),
          };
        })
      );
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeUserPushTokens(
  uid: string,
  cb: (tokens: PushTokenRecord[]) => void
): () => void {
  const path = 'pushTokens';
  const q = query(collection(db, 'pushTokens'), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      cb(
        snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id),
            userId: String(d.userId),
            token: String(d.token),
            platform: d.platform as PushTokenRecord['platform'],
            active: Boolean(d.active),
            registeredAt: tsToIso(d.registeredAt),
          };
        })
      );
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeAdminAllCollections(callbacks: {
  onUsers: (users: UserProfile[]) => void;
  onDrivers: (drivers: DriverProfile[]) => void;
  onRides: (rides: Ride[]) => void;
  onRatings: (ratings: RatingRecord[]) => void;
}): () => void {
  const unsubUsers = onSnapshot(
    collection(db, 'users'),
    (snap) => {
      callbacks.onUsers(
        snap.docs.map((s) => {
          const d = s.data();
          return {
            uid: String(d.uid),
            name: String(d.name),
            email: String(d.email),
            phone: String(d.phone),
            role: d.role as UserRole,
            photoURL: d.photoURL,
            createdAt: tsToIso(d.createdAt),
            active: Boolean(d.active),
          };
        })
      );
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'users')
  );

  const unsubDrivers = onSnapshot(
    collection(db, 'drivers'),
    (snap) => {
      callbacks.onDrivers(
        snap.docs.map((s) => {
          const d = s.data();
          return {
            uid: String(d.uid),
            name: String(d.name || 'Motorista'),
            photoURL: d.photoURL,
            pixKey: d.pixKey ? String(d.pixKey) : undefined,
            online: Boolean(d.online),
            available: Boolean(d.available),
            currentLocation: d.currentLocation,
            vehicleId: d.vehicleId,
            vehicleSummary: d.vehicleSummary,
            rating: Number(d.rating ?? 5),
            totalRides: Number(d.totalRides ?? 0),
            totalEarnings: Number(d.totalEarnings ?? 0),
            updatedAt: tsToIso(d.updatedAt),
          };
        })
      );
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'drivers')
  );

  const unsubRides = onSnapshot(
    collection(db, 'rides'),
    (snap) => {
      callbacks.onRides(
        snap.docs
          .map((s) => mapRideDoc(s.data()))
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      );
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'rides')
  );

  const unsubRatings = onSnapshot(
    collection(db, 'ratings'),
    (snap) => {
      callbacks.onRatings(
        snap.docs
          .map((s) => {
            const d = s.data();
            return {
              id: String(d.id),
              rideId: String(d.rideId),
              passengerId: String(d.passengerId),
              driverId: String(d.driverId),
              score: Number(d.score),
              comment: d.comment ? String(d.comment) : '',
              createdAt: tsToIso(d.createdAt),
            };
          })
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      );
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'ratings')
  );

  return () => {
    unsubUsers();
    unsubDrivers();
    unsubRides();
    unsubRatings();
  };
}

export function subscribeRideChatMessages(params: {
  rideId: string;
  role: 'passenger' | 'driver';
  uid: string;
  cb: (messages: RideChatMessage[]) => void;
}): () => void {
  const path = `rides/${params.rideId}/messages`;
  const filterField = params.role === 'driver' ? 'driverId' : 'passengerId';
  const q = query(
    collection(db, 'rides', params.rideId, 'messages'),
    where(filterField, '==', params.uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id),
            rideId: String(d.rideId),
            passengerId: String(d.passengerId),
            driverId: String(d.driverId),
            senderId: String(d.senderId),
            senderName: String(d.senderName || 'Usuário'),
            senderRole: (d.senderRole === 'driver' ? 'driver' : 'passenger') as
              | 'passenger'
              | 'driver',
            text: String(d.text || ''),
            createdAt: tsToIso(d.createdAt),
          };
        })
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      params.cb(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function sendRideChatMessage(params: {
  rideId: string;
  passengerId: string;
  driverId: string;
  senderId: string;
  senderName: string;
  senderRole: 'passenger' | 'driver';
  text: string;
}): Promise<string> {
  const messageId = generateSafeId('msg');
  const path = `rides/${params.rideId}/messages/${messageId}`;
  try {
    await setDoc(doc(db, 'rides', params.rideId, 'messages', messageId), {
      id: messageId,
      rideId: params.rideId,
      passengerId: params.passengerId,
      driverId: params.driverId,
      senderId: params.senderId,
      senderName: params.senderName.trim().slice(0, 100),
      senderRole: params.senderRole,
      text: params.text.trim().slice(0, 400),
      createdAt: serverTimestamp(),
    });
    return messageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteRideChatMessages(params: {
  rideId: string;
  role: 'passenger' | 'driver';
  uid: string;
}): Promise<void> {
  const filterField = params.role === 'driver' ? 'driverId' : 'passengerId';
  try {
    const q = query(
      collection(db, 'rides', params.rideId, 'messages'),
      where(filterField, '==', params.uid)
    );
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((docSnap) => {
      batch.delete(docSnap.ref);
    });
    await batch.commit();
  } catch {
    // Cleanup errors after terminal state must not block ride completion/cancellation UX
  }
}

export async function deleteExpiredRideRecord(params: {
  rideId: string;
  role: 'passenger' | 'driver';
  uid: string;
}): Promise<void> {
  await deleteRideChatMessages(params);
  try {
    await deleteDoc(doc(db, 'rides', params.rideId));
  } catch {
    // Ignore benign races if the other participant already deleted the expired ride
  }
}

export async function deleteExpiredNotificationRecord(notificationId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'notifications', notificationId));
  } catch {
    // Ignore benign not-found/race errors during 24h notification cleanup
  }
}

