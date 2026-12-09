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
  getCountFromServer,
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
  AdminAuditLog,
  AppNotification,
  CommissionPaymentStatus,
  DriverApprovalStatus,
  DriverCommissionRecord,
  DriverMonthlyStatement,
  DriverProfile,
  FirebaseCollectionCount,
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
  TariffSettings,
  UserModerationStatus,
  UserProfile,
  UserRatingSummary,
  UserRole,
  Vehicle,
  VehicleCategory,
} from '../types';
import {
  buildDriverMonthlyStatementsFromRecords,
  calculateRideFinancialSplit,
  DEFAULT_COMMISSION_PERCENT,
  formatCompetenceMonth,
  getCommissionRecordId,
} from '../utils/driverFinance';
import {
  canTransitionRideStatus,
  doesRideMatchDriverVehicle,
  generateSafeId,
  migrateLegacyDefaultTariffSettings,
  sanitizePixKey,
} from '../utils/rideEngine';
import {
  NOTIFICATION_RETENTION_MS,
  RIDE_HISTORY_RETENTION_MS,
} from '../utils/rideHistoryRetention';
import {
  buildRideAcceptPayload,
  buildRideCancelPayload,
  classifyAcceptPermissionDenied,
  classifyCancelPermissionDenied,
  formatRideActionErrorBR,
  isPermissionDeniedError,
  resolveEffectiveCancelledBy,
  sanitizeDriverCoordinates,
  sanitizeTrackingMetrics,
} from '../utils/rideResponseActions';
import {
  buildCommissionScalarPayload,
  computeNextDriverTotals,
  computeUpdatedUserRatingSummary,
  formatRatingErrorBR,
  formatRideCompletionErrorBR,
  resolveAtomicRideCompletionDecision,
  toDriverCommissionRecordFromScalar,
  validateBidirectionalRatingInput,
} from '../utils/rideCompletionAndRating';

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

function mapUserDoc(d: Record<string, unknown>): UserProfile {
  return {
    uid: String(d.uid),
    name: String(d.name),
    email: String(d.email),
    phone: String(d.phone),
    role: d.email === ADMIN_EMAIL ? 'admin' : (d.role as UserRole),
    photoURL: d.photoURL ? String(d.photoURL) : '',
    createdAt: tsToIso(d.createdAt),
    active: Boolean(d.active),
    moderationStatus: (d.moderationStatus as UserModerationStatus) || 'active',
    moderationReason: d.moderationReason ? String(d.moderationReason) : undefined,
    moderationStartsAt: d.moderationStartsAt ? tsToIso(d.moderationStartsAt) : undefined,
    moderationEndsAt: d.moderationEndsAt ? tsToIso(d.moderationEndsAt) : undefined,
    moderationUpdatedAt: d.moderationUpdatedAt ? tsToIso(d.moderationUpdatedAt) : undefined,
    moderationUpdatedBy: d.moderationUpdatedBy ? String(d.moderationUpdatedBy) : undefined,
  };
}

function mapDriverDoc(d: Record<string, unknown>): DriverProfile {
  return {
    uid: String(d.uid),
    name: String(d.name || 'Motorista'),
    photoURL: d.photoURL ? String(d.photoURL) : undefined,
    pixKey: d.pixKey ? String(d.pixKey) : undefined,
    online: Boolean(d.online),
    available: Boolean(d.available),
    currentLocation: d.currentLocation as DriverProfile['currentLocation'],
    vehicleId: d.vehicleId ? String(d.vehicleId) : undefined,
    carVehicleId: d.carVehicleId ? String(d.carVehicleId) : undefined,
    motoVehicleId: d.motoVehicleId ? String(d.motoVehicleId) : undefined,
    vanVehicleId: d.vanVehicleId ? String(d.vanVehicleId) : undefined,
    activeVehicleType:
      d.activeVehicleType === 'moto'
        ? 'moto'
        : d.activeVehicleType === 'van'
          ? 'van'
          : d.activeVehicleType === 'car'
            ? 'car'
            : undefined,
    vehicleSummary: d.vehicleSummary ? String(d.vehicleSummary) : undefined,
    approvalStatus: (d.approvalStatus as DriverApprovalStatus) || 'pending_approval',
    submittedAt: d.submittedAt ? tsToIso(d.submittedAt) : undefined,
    reviewedAt: d.reviewedAt ? tsToIso(d.reviewedAt) : undefined,
    reviewedBy: d.reviewedBy ? String(d.reviewedBy) : undefined,
    reviewedByName: d.reviewedByName ? String(d.reviewedByName) : undefined,
    reviewNotes: d.reviewNotes ? String(d.reviewNotes) : undefined,
    rating: Number(d.rating ?? 5),
    totalRides: Number(d.totalRides ?? 0),
    totalEarnings: Number(d.totalEarnings ?? 0),
    updatedAt: tsToIso(d.updatedAt),
  };
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return mapUserDoc(snap.data());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchDriverProfile(uid: string): Promise<DriverProfile | null> {
  const path = `drivers/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'drivers', uid));
    if (!snap.exists()) return null;
    return mapDriverDoc(snap.data());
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
  const vehicleType: VehicleCategory =
    params.vehicle.vehicleType === 'moto'
      ? 'moto'
      : params.vehicle.vehicleType === 'van'
        ? 'van'
        : 'car';
  const vehicleId = params.existingVehicleId || `veh_${vehicleType}_${params.uid}`;
  const vehiclePath = `vehicles/${vehicleId}`;
  const driverPath = `drivers/${params.uid}`;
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
    const categoryLabel =
      vehicleType === 'moto' ? 'Moto' : vehicleType === 'van' ? 'Van' : 'Carro';
    const summary = `${categoryLabel} · ${params.vehicle.brand} ${params.vehicle.model} · ${params.vehicle.color} · ${params.vehicle.plate.toUpperCase()}`.slice(
      0,
      160
    );
    const driverRef = doc(db, 'drivers', params.uid);
    const existing = await getDoc(driverRef);
    const categoryKeyField =
      vehicleType === 'moto'
        ? 'motoVehicleId'
        : vehicleType === 'van'
          ? 'vanVehicleId'
          : 'carVehicleId';
    if (existing.exists()) {
      const existingData = existing.data();
      const currentActiveType =
        existingData.activeVehicleType === 'moto' ||
        existingData.activeVehicleType === 'van' ||
        existingData.activeVehicleType === 'car'
          ? (existingData.activeVehicleType as VehicleCategory)
          : undefined;
      const shouldUpdateSummary = !currentActiveType || currentActiveType === vehicleType;
      const updatePayload: Record<string, unknown> = {
        name: params.name.trim().slice(0, 100),
        photoURL: (params.photoURL || '').slice(0, 500),
        [categoryKeyField]: vehicleId,
        updatedAt: serverTimestamp(),
      };
      if (!currentActiveType) {
        updatePayload.activeVehicleType = vehicleType;
      }
      if (shouldUpdateSummary) {
        updatePayload.vehicleId = vehicleId;
        updatePayload.vehicleSummary = summary;
      }
      if (!existingData.approvalStatus) {
        updatePayload.approvalStatus = 'pending_approval';
        updatePayload.submittedAt = serverTimestamp();
        updatePayload.online = false;
        updatePayload.available = false;
      }
      await updateDoc(driverRef, updatePayload);
    } else {
      await setDoc(driverRef, {
        uid: params.uid,
        name: params.name.trim().slice(0, 100),
        photoURL: (params.photoURL || '').slice(0, 500),
        online: false,
        available: false,
        vehicleId,
        [categoryKeyField]: vehicleId,
        activeVehicleType: vehicleType,
        vehicleSummary: summary,
        approvalStatus: 'pending_approval',
        submittedAt: serverTimestamp(),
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

export async function switchDriverActiveVehicle(params: {
  uid: string;
  targetType: VehicleCategory;
  vehicle: Vehicle;
  isOnline: boolean;
}): Promise<void> {
  const path = `drivers/${params.uid}`;
  const categoryLabel =
    params.targetType === 'moto' ? 'Moto' : params.targetType === 'van' ? 'Van' : 'Carro';
  const summary = `${categoryLabel} · ${params.vehicle.brand} ${params.vehicle.model} · ${params.vehicle.color} · ${params.vehicle.plate.toUpperCase()}`.slice(
    0,
    160
  );
  try {
    await updateDoc(doc(db, 'drivers', params.uid), {
      activeVehicleType: params.targetType,
      vehicleId: params.vehicle.id,
      vehicleSummary: summary,
      updatedAt: serverTimestamp(),
    });
    if (params.isOnline) {
      await updateDoc(doc(db, 'activeDrivers', params.uid), {
        vehicleType: params.targetType,
        vehicleLabel: `${params.vehicle.brand} ${params.vehicle.model} (${params.vehicle.plate})`.slice(0, 80),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resubmitDriverForApproval(uid: string): Promise<void> {
  const path = `drivers/${uid}`;
  try {
    await updateDoc(doc(db, 'drivers', uid), {
      approvalStatus: 'pending_approval',
      submittedAt: serverTimestamp(),
      online: false,
      available: false,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function reviewDriverApproval(params: {
  driverId: string;
  driverName: string;
  decision: Exclude<DriverApprovalStatus, 'pending_approval'>;
  adminId: string;
  adminEmail: string;
  adminName: string;
  notes?: string;
}): Promise<void> {
  const path = `drivers/${params.driverId}`;
  const logId = generateSafeId('aud');
  try {
    const updatePayload: Record<string, unknown> = {
      approvalStatus: params.decision,
      reviewedAt: serverTimestamp(),
      reviewedBy: params.adminId,
      reviewedByName: params.adminName.slice(0, 100),
      reviewNotes: (params.notes || '').trim().slice(0, 400),
      updatedAt: serverTimestamp(),
    };
    if (params.decision !== 'approved') {
      updatePayload.online = false;
      updatePayload.available = false;
    }
    await updateDoc(doc(db, 'drivers', params.driverId), updatePayload);
    if (params.decision !== 'approved') {
      await deleteDoc(doc(db, 'activeDrivers', params.driverId)).catch(() => {});
    }
    const actionType =
      params.decision === 'approved'
        ? 'driver_approved'
        : params.decision === 'rejected'
          ? 'driver_rejected'
          : 'driver_correction_requested';
    const summaryLabel =
      params.decision === 'approved'
        ? `Motorista ${params.driverName} aprovado para operar no PiraMobi.`
        : params.decision === 'rejected'
          ? `Cadastro do motorista ${params.driverName} rejeitado.`
          : `Solicitada correção de cadastro para ${params.driverName}.`;
    await setDoc(doc(db, 'adminAuditLogs', logId), {
      id: logId,
      actionType,
      targetUserId: params.driverId,
      targetUserName: params.driverName.slice(0, 100),
      relatedId: params.driverId,
      adminId: params.adminId,
      adminEmail: params.adminEmail.slice(0, 150),
      summary: summaryLabel.slice(0, 300),
      details: (params.notes || '').trim().slice(0, 600),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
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
  const safeLocation = sanitizeDriverCoordinates(location);
  try {
    const payload: Record<string, unknown> = {
      online,
      available: online,
      updatedAt: serverTimestamp(),
    };
    if (safeLocation) {
      payload.currentLocation = {
        lat: safeLocation.lat,
        lng: safeLocation.lng,
        updatedAt: new Date().toISOString(),
      };
    }
    await updateDoc(doc(db, 'drivers', uid), payload);
    if (!online) {
      await deleteDoc(doc(db, 'activeDrivers', uid)).catch(() => {});
    }
  } catch (error) {
    console.error(`Firestore online status error (${path}):`, error);
    throw new Error(formatRideActionErrorBR(error, 'online'));
  }
}

export async function clearActiveDriverPresence(uid: string): Promise<void> {
  if (!uid) return;
  await deleteDoc(doc(db, 'activeDrivers', uid)).catch(() => {});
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
      vehicleType:
        params.vehicleType === 'moto'
          ? 'moto'
          : params.vehicleType === 'van'
            ? 'van'
            : 'car',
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
  passengerRatingAverage?: number;
  passengerRatingCount?: number;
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
    const payload: Record<string, unknown> = {
      id: rideId,
      passengerId: params.passengerId,
      passengerName: (params.passengerName || '').trim().slice(0, 100) || 'Passageiro',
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
      passengerRated: false,
      driverRated: false,
      createdAt: serverTimestamp(),
    };
    if (typeof params.passengerRatingAverage === 'number' && params.passengerRatingAverage > 0) {
      payload.passengerRatingAverage = params.passengerRatingAverage;
    }
    if (typeof params.passengerRatingCount === 'number' && params.passengerRatingCount >= 0) {
      payload.passengerRatingCount = params.passengerRatingCount;
    }
    await setDoc(doc(db, 'rides', rideId), payload);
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
  driverRating?: number;
  vehicle: Vehicle;
  driverLocation?: { lat: number; lng: number };
}): Promise<{ accepted: boolean; reason?: string }> {
  const path = `rides/${params.rideId}`;
  const currentUid = auth.currentUser?.uid || '';
  if (!currentUid || currentUid !== params.driverId) {
    return {
      accepted: false,
      reason: 'Sua sessão de autenticação expirou. Faça login novamente para aceitar corridas.',
    };
  }

  let txStage: 'tx_get' | 'tx_update' = 'tx_get';
  try {
    return await runTransaction(db, async (tx) => {
      txStage = 'tx_get';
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
      if (typeof data.expiresAt === 'number' && Date.now() >= data.expiresAt) {
        return {
          accepted: false,
          reason: 'Solicitação cancelada automaticamente por falta de motorista dentro do tempo limite.',
        };
      }
      if (!doesRideMatchDriverVehicle(data.vehicleType, params.vehicle.vehicleType)) {
        const neededLabel = data.vehicleType === 'moto' ? 'Moto' : 'Carro';
        return {
          accepted: false,
          reason: `Esta solicitação exige modalidade ${neededLabel}. Alterne para ${neededLabel} para aceitar.`,
        };
      }

      const scalarPayload = buildRideAcceptPayload({
        driverId: params.driverId,
        driverName: params.driverName,
        driverPhone: params.driverPhone,
        driverPhotoURL: params.driverPhotoURL,
        driverPixKey: params.driverPixKey,
        driverRating: params.driverRating,
        paymentMethod: data.paymentMethod,
        vehicle: params.vehicle,
        driverLocation: params.driverLocation,
        fallbackOrigin: data.origin,
      });

      txStage = 'tx_update';
      tx.update(rideRef, {
        ...scalarPayload,
        acceptedAt: serverTimestamp(),
      });
      return { accepted: true };
    });
  } catch (error) {
    console.error(`Firestore accept error (${path}, stage=${txStage}):`, error);
    if (isPermissionDeniedError(error)) {
      try {
        const [driverSnap, userSnap] = await Promise.all([
          getDoc(doc(db, 'drivers', params.driverId)).catch(() => null),
          getDoc(doc(db, 'users', params.driverId)).catch(() => null),
        ]);
        const driverData = driverSnap?.exists() ? driverSnap.data() : null;
        const userData = userSnap?.exists() ? userSnap.data() : null;
        const userRestricted = Boolean(
          userData &&
            (userData.active === false ||
              userData.moderationStatus === 'banned' ||
              userData.moderationStatus === 'suspended' ||
              userData.moderationStatus === 'temporarily_blocked')
        );
        const isVerifiedAdmin = Boolean(
          auth.currentUser?.emailVerified &&
            auth.currentUser?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
        );
        return {
          accepted: false,
          reason: classifyAcceptPermissionDenied({
            stage: txStage,
            uidMatchesAuth: auth.currentUser?.uid === params.driverId,
            driverDocExists: Boolean(driverSnap?.exists()),
            driverApprovalStatus:
              typeof driverData?.approvalStatus === 'string' ? driverData.approvalStatus : null,
            userRestricted,
            isVerifiedAdmin,
          }),
        };
      } catch {
        // Fallback below if diagnostic read fails
      }
    }
    return {
      accepted: false,
      reason: formatRideActionErrorBR(error, 'accept'),
    };
  }
}

export async function declineRideRequest(rideId: string, driverId: string): Promise<void> {
  const path = `rides/${rideId}`;
  try {
    await updateDoc(doc(db, 'rides', rideId), {
      declinedBy: arrayUnion(driverId),
    });
  } catch (error) {
    console.error(`Firestore decline error (${path}):`, error);
    if (isPermissionDeniedError(error)) {
      const driverSnap = await getDoc(doc(db, 'drivers', driverId)).catch(() => null);
      if (driverSnap?.exists() && driverSnap.data()?.approvalStatus === 'approved') {
        throw new Error(
          'Esta corrida já foi encerrada ou aceita por outro motorista e não está mais disponível.'
        );
      }
    }
    throw new Error(formatRideActionErrorBR(error, 'decline'));
  }
}

export async function updateDriverApproachTracking(params: {
  rideId: string;
  driverLocation: { lat: number; lng: number };
  accuracyMeters: number;
  nextStatus?: 'driver_en_route' | 'driver_nearby' | 'driver_arriving' | 'driver_arrived';
  markProximityNotified?: boolean;
  markArrivedNotified?: boolean;
  trackingMetrics?: RideTrackingMetrics;
}): Promise<void> {
  const path = `rides/${params.rideId}`;
  try {
    const payload: Record<string, unknown> = {
      driverLocation: params.driverLocation,
      driverLocationUpdatedAt: serverTimestamp(),
      lastDriverGpsAccuracyMeters: Math.max(0, Math.round(params.accuracyMeters)),
    };
    if (params.nextStatus) {
      payload.status = params.nextStatus;
    }
    if (params.markProximityNotified) {
      payload.proximityNotifiedAt = serverTimestamp();
    }
    if (params.markArrivedNotified) {
      payload.arrivedNotifiedAt = serverTimestamp();
    }
    const safeMetrics = sanitizeTrackingMetrics(params.trackingMetrics);
    if (safeMetrics) {
      payload.trackingMetrics = safeMetrics;
    }
    await updateDoc(doc(db, 'rides', params.rideId), payload);
  } catch {
    // Non-blocking background GPS sync
  }
}

export async function upsertRideLiveTracking(params: {
  rideId: string;
  passengerId: string;
  driverId: string;
  lat: number;
  lng: number;
  accuracyMeters: number;
  speedMps?: number | null;
  heading?: number | null;
  status: RideStatus;
  trackingActive: boolean;
  distanceToPickupMeters?: number;
  distanceToDestMeters?: number;
  etaMinutes?: number | null;
  etaDistanceKm?: number | null;
  etaUnavailable?: boolean;
  etaUpdatedAt?: string;
  updatesCount: number;
  skippedStaticCount: number;
  skippedLowAccuracyCount: number;
  gpsFailuresCount: number;
  intervalSumMs: number;
  intervalCount: number;
  notificationsSentCount: number;
  consecutiveArrivalReadings: number;
}): Promise<void> {
  const path = `rideTracking/${params.rideId}`;
  try {
    const payload: Record<string, unknown> = {
      rideId: params.rideId,
      passengerId: params.passengerId,
      driverId: params.driverId,
      lat: Number(params.lat.toFixed(6)),
      lng: Number(params.lng.toFixed(6)),
      accuracyMeters: Math.max(0, Math.round(params.accuracyMeters)),
      speedMps:
        typeof params.speedMps === 'number' && Number.isFinite(params.speedMps)
          ? Math.max(0, Number(params.speedMps.toFixed(2)))
          : null,
      heading:
        typeof params.heading === 'number' && Number.isFinite(params.heading)
          ? Math.min(360, Math.max(0, Number(params.heading.toFixed(1))))
          : null,
      status: params.status,
      trackingActive: Boolean(params.trackingActive),
      updatesCount: Math.max(0, Math.round(params.updatesCount)),
      skippedStaticCount: Math.max(0, Math.round(params.skippedStaticCount)),
      skippedLowAccuracyCount: Math.max(0, Math.round(params.skippedLowAccuracyCount)),
      gpsFailuresCount: Math.max(0, Math.round(params.gpsFailuresCount)),
      intervalSumMs: Math.max(0, Math.round(params.intervalSumMs)),
      intervalCount: Math.max(0, Math.round(params.intervalCount)),
      notificationsSentCount: Math.max(0, Math.round(params.notificationsSentCount)),
      consecutiveArrivalReadings: Math.min(10, Math.max(0, Math.round(params.consecutiveArrivalReadings))),
      updatedAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + RIDE_HISTORY_RETENTION_MS),
    };
    if (typeof params.distanceToPickupMeters === 'number' && Number.isFinite(params.distanceToPickupMeters)) {
      payload.distanceToPickupMeters = Math.max(0, Math.round(params.distanceToPickupMeters));
    }
    if (typeof params.distanceToDestMeters === 'number' && Number.isFinite(params.distanceToDestMeters)) {
      payload.distanceToDestMeters = Math.max(0, Math.round(params.distanceToDestMeters));
    }
    if (params.etaMinutes !== undefined) {
      payload.etaMinutes =
        typeof params.etaMinutes === 'number' && Number.isFinite(params.etaMinutes)
          ? Math.max(0, Math.round(params.etaMinutes))
          : null;
    }
    if (params.etaDistanceKm !== undefined) {
      payload.etaDistanceKm =
        typeof params.etaDistanceKm === 'number' && Number.isFinite(params.etaDistanceKm)
          ? Math.max(0, Number(params.etaDistanceKm.toFixed(2)))
          : null;
    }
    if (typeof params.etaUnavailable === 'boolean') {
      payload.etaUnavailable = params.etaUnavailable;
    }
    if (params.etaUpdatedAt) {
      const parsed = new Date(params.etaUpdatedAt);
      if (!Number.isNaN(parsed.getTime())) {
        payload.etaUpdatedAt = Timestamp.fromDate(parsed);
      }
    }
    await setDoc(doc(db, 'rideTracking', params.rideId), payload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deactivateRideLiveTracking(params: {
  rideId: string;
  status: 'completed' | 'cancelled' | 'expired';
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'rideTracking', params.rideId), {
      trackingActive: false,
      status: params.status,
      updatedAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + RIDE_HISTORY_RETENTION_MS),
    });
  } catch {
    // Doc may not exist if ride ended before driver sent first GPS point
  }
}

function mapRideTrackingDoc(d: Record<string, unknown>): RideLiveTracking {
  return {
    rideId: String(d.rideId),
    passengerId: String(d.passengerId),
    driverId: String(d.driverId),
    lat: Number(d.lat),
    lng: Number(d.lng),
    accuracyMeters: Number(d.accuracyMeters ?? 0),
    speedMps: typeof d.speedMps === 'number' ? d.speedMps : null,
    heading: typeof d.heading === 'number' ? d.heading : null,
    status: d.status as RideStatus,
    trackingActive: Boolean(d.trackingActive),
    distanceToPickupMeters:
      d.distanceToPickupMeters !== undefined ? Number(d.distanceToPickupMeters) : undefined,
    distanceToDestMeters:
      d.distanceToDestMeters !== undefined ? Number(d.distanceToDestMeters) : undefined,
    etaMinutes: typeof d.etaMinutes === 'number' ? d.etaMinutes : null,
    etaDistanceKm: typeof d.etaDistanceKm === 'number' ? d.etaDistanceKm : null,
    etaUnavailable: Boolean(d.etaUnavailable),
    etaUpdatedAt: d.etaUpdatedAt ? tsToIso(d.etaUpdatedAt) : undefined,
    updatesCount: Number(d.updatesCount ?? 0),
    skippedStaticCount: Number(d.skippedStaticCount ?? 0),
    skippedLowAccuracyCount: Number(d.skippedLowAccuracyCount ?? 0),
    gpsFailuresCount: Number(d.gpsFailuresCount ?? 0),
    intervalSumMs: Number(d.intervalSumMs ?? 0),
    intervalCount: Number(d.intervalCount ?? 0),
    notificationsSentCount: Number(d.notificationsSentCount ?? 0),
    consecutiveArrivalReadings: Number(d.consecutiveArrivalReadings ?? 0),
    updatedAt: tsToIso(d.updatedAt),
    expiresAt: d.expiresAt ? tsToIso(d.expiresAt) : undefined,
  };
}

export function subscribeRideLiveTracking(
  rideId: string,
  cb: (tracking: RideLiveTracking | null) => void
): () => void {
  const path = `rideTracking/${rideId}`;
  return onSnapshot(
    doc(db, 'rideTracking', rideId),
    (snap) => {
      if (!snap.exists()) {
        cb(null);
      } else {
        cb(mapRideTrackingDoc(snap.data()));
      }
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        console.warn(`Firestore listener permission warning (${path}):`, error);
        cb(null);
        return;
      }
      console.warn(`Firestore listener transient warning (${path}):`, error);
    }
  );
}

export async function advanceRideStatus(params: {
  rideId: string;
  currentStatus: RideStatus;
  nextStatus: RideStatus;
  finalPrice?: number;
  driverLocation?: { lat: number; lng: number };
  trackingMetrics?: RideTrackingMetrics;
}): Promise<void> {
  if (!canTransitionRideStatus(params.currentStatus, params.nextStatus)) {
    throw new Error(`Transição inválida de ${params.currentStatus} para ${params.nextStatus}.`);
  }
  const path = `rides/${params.rideId}`;
  try {
    const payload: Record<string, unknown> = { status: params.nextStatus };
    if (params.driverLocation) {
      payload.driverLocation = params.driverLocation;
      payload.driverLocationUpdatedAt = serverTimestamp();
    }
    const safeMetrics = sanitizeTrackingMetrics(params.trackingMetrics);
    if (safeMetrics) {
      payload.trackingMetrics = safeMetrics;
    }
    if (params.nextStatus === 'in_progress') payload.startedAt = serverTimestamp();
    if (params.nextStatus === 'completed') {
      payload.completedAt = serverTimestamp();
      payload.historyExpiresAt = Timestamp.fromMillis(Date.now() + RIDE_HISTORY_RETENTION_MS);
      if (typeof params.finalPrice === 'number') payload.finalPrice = params.finalPrice;
      payload.paymentStatus = 'paid';
    }
    await updateDoc(doc(db, 'rides', params.rideId), payload);
    if (params.nextStatus === 'completed') {
      await deactivateRideLiveTracking({ rideId: params.rideId, status: 'completed' });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelRideRequest(params: {
  rideId: string;
  cancelledBy: 'passenger' | 'driver' | 'admin' | 'system';
  reason: string;
  trackingMetrics?: RideTrackingMetrics;
}): Promise<void> {
  const path = `rides/${params.rideId}`;
  const currentUid = auth.currentUser?.uid || '';
  if (!currentUid) {
    throw new Error('Sua sessão de autenticação expirou. Faça login novamente para cancelar a corrida.');
  }

  let txStage: 'tx_get' | 'tx_update' = 'tx_get';
  let effectiveCancelledBy: 'passenger' | 'driver' | 'admin' | 'system' = params.cancelledBy;

  try {
    const rideRef = doc(db, 'rides', params.rideId);
    const result = await runTransaction(db, async (tx) => {
      txStage = 'tx_get';
      const snap = await tx.get(rideRef);
      if (!snap.exists()) {
        throw new Error('Esta corrida não foi encontrada.');
      }

      const data = snap.data();
      if (data.status === 'cancelled') {
        return { alreadyCancelled: true as const };
      }
      if (data.status === 'completed' || data.status === 'expired') {
        throw new Error('Esta corrida já foi encerrada ou não está mais ativa para cancelamento.');
      }
      // Race guard: if auto-timeout fires just as a driver accepted, never overwrite an accepted/active ride
      if (
        params.cancelledBy === 'system' &&
        data.status !== 'requested' &&
        data.status !== 'searching_driver'
      ) {
        return { alreadyCancelled: true as const };
      }

      effectiveCancelledBy = resolveEffectiveCancelledBy({
        requestedCancelledBy: params.cancelledBy,
        callerUid: currentUid,
        passengerId: data.passengerId,
        driverId: data.driverId,
      });

      if (
        data.status === 'in_progress' &&
        (effectiveCancelledBy === 'passenger' || effectiveCancelledBy === 'system')
      ) {
        throw new Error(
          'Não é possível cancelar pelo aplicativo do passageiro depois que a viagem já foi iniciada.'
        );
      }

      const scalarPayload = buildRideCancelPayload({
        cancelledBy: effectiveCancelledBy,
        reason: params.reason,
        trackingMetrics: params.trackingMetrics,
      });

      txStage = 'tx_update';
      tx.update(rideRef, {
        ...scalarPayload,
        cancelledAt: serverTimestamp(),
        historyExpiresAt: Timestamp.fromMillis(Date.now() + RIDE_HISTORY_RETENTION_MS),
      });
      return { alreadyCancelled: false as const };
    });

    if (result.alreadyCancelled) {
      return;
    }
    await deactivateRideLiveTracking({ rideId: params.rideId, status: 'cancelled' });
  } catch (error) {
    console.error(
      `Firestore cancel error (${path}, stage=${txStage}, uid=${currentUid}, cancelledBy=${effectiveCancelledBy}):`,
      error
    );
    if (isPermissionDeniedError(error)) {
      try {
        const snap = await getDoc(doc(db, 'rides', params.rideId)).catch(() => null);
        const rideData = snap?.exists() ? snap.data() : null;
        const isParticipant = Boolean(
          rideData &&
            (rideData.passengerId === currentUid || rideData.driverId === currentUid)
        );
        const isVerifiedAdmin = Boolean(
          auth.currentUser?.emailVerified &&
            auth.currentUser?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
        );
        throw new Error(
          classifyCancelPermissionDenied({
            stage: txStage,
            uidMatchesAuth: auth.currentUser?.uid === currentUid,
            rideExists: Boolean(snap?.exists()),
            isParticipant,
            isVerifiedAdmin,
            rideStatus: typeof rideData?.status === 'string' ? rideData.status : null,
            cancelledBy: effectiveCancelledBy,
          })
        );
      } catch (diagErr) {
        if (
          diagErr instanceof Error &&
          !isPermissionDeniedError(diagErr) &&
          diagErr.message
        ) {
          throw diagErr;
        }
      }
    }
    throw new Error(formatRideActionErrorBR(error, 'cancel'));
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
  scheduledTripId?: string;
  scheduledBookingId?: string;
  scheduledTicketId?: string;
  scheduledChatId?: string;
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
      ...(params.scheduledTripId ? { scheduledTripId: params.scheduledTripId } : {}),
      ...(params.scheduledBookingId ? { scheduledBookingId: params.scheduledBookingId } : {}),
      ...(params.scheduledTicketId ? { scheduledTicketId: params.scheduledTicketId } : {}),
      ...(params.scheduledChatId ? { scheduledChatId: params.scheduledChatId } : {}),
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

export async function markAllNotificationsRead(notificationIds: string[]): Promise<void> {
  if (notificationIds.length === 0) return;
  const path = 'notifications';
  try {
    const batch = writeBatch(db);
    notificationIds.slice(0, 400).forEach((id) => {
      batch.update(doc(db, 'notifications', id), { read: true });
    });
    await batch.commit();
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

export async function submitBidirectionalRating(params: {
  rideId: string;
  passengerId: string;
  driverId: string;
  raterRole: 'passenger' | 'driver';
  raterName: string;
  score: number;
  comment: string;
}): Promise<void> {
  const callerUid = auth.currentUser?.uid || '';
  if (!callerUid) {
    throw new Error(
      'Sua sessão de autenticação expirou. Faça login novamente para enviar a avaliação.'
    );
  }
  if (!Number.isFinite(params.score) || params.score < 1 || params.score > 5) {
    throw new Error('Selecione uma nota válida entre 1 e 5 estrelas.');
  }

  const safeScore = Math.min(5, Math.max(1, Math.round(params.score)));
  const ratingId = `rat_${params.raterRole === 'driver' ? 'd' : 'p'}_${params.rideId.trim()}`;
  const rideRef = doc(db, 'rides', params.rideId.trim());
  const ratingRef = doc(db, 'ratings', ratingId);

  try {
    await runTransaction(db, async (tx) => {
      const rideSnap = await tx.get(rideRef);
      if (!rideSnap.exists()) {
        throw new Error('Corrida não encontrada para avaliação.');
      }
      const rideData = rideSnap.data();
      const validation = validateBidirectionalRatingInput({
        callerUid,
        rideId: params.rideId,
        raterRole: params.raterRole,
        passengerId: params.passengerId,
        driverId: params.driverId,
        rideStatus: rideData.status as RideStatus,
        ridePassengerId: String(rideData.passengerId || ''),
        rideDriverId: rideData.driverId ? String(rideData.driverId) : undefined,
        score: safeScore,
        alreadyRatedFlag: false,
      });

      if (!validation.allowed) {
        throw new Error(validation.reason || 'Não foi possível validar sua avaliação.');
      }

      const targetUserId = validation.targetUserId;
      const summaryRef = doc(db, 'userRatings', targetUserId);

      // Perform all remaining reads before any transaction writes
      const existingRatingSnap = await tx.get(ratingRef);
      const summarySnap = await tx.get(summaryRef);

      if (existingRatingSnap.exists()) {
        // Recover missing ride flag or summary if a legacy non-atomic submission left partial state
        if (params.raterRole === 'passenger') {
          if (!rideData.rated || !rideData.passengerRated) {
            tx.update(rideRef, { rated: true, passengerRated: true });
          }
        } else if (!rideData.driverRated) {
          tx.update(rideRef, { driverRated: true });
        }

        if (!summarySnap.exists()) {
          const existingScore = Math.min(
            5,
            Math.max(1, Math.round(Number(existingRatingSnap.data().score ?? safeScore)))
          );
          tx.set(summaryRef, {
            uid: targetUserId,
            averageRating: existingScore,
            totalRatings: 1,
            lastRatingId: ratingId,
            updatedAt: serverTimestamp(),
          });
        }
        return;
      }

      const nextSummary = computeUpdatedUserRatingSummary(
        summarySnap.exists() ? summarySnap.data() : null,
        {
          targetUserId,
          ratingId,
          score: safeScore,
        }
      );

      tx.set(ratingRef, {
        id: ratingId,
        rideId: params.rideId.trim(),
        passengerId: String(rideData.passengerId),
        driverId: String(rideData.driverId),
        raterRole: params.raterRole,
        targetUserId,
        raterName:
          params.raterName.trim().slice(0, 100) ||
          (params.raterRole === 'driver' ? 'Motorista' : 'Passageiro'),
        score: safeScore,
        comment: params.comment.trim().slice(0, 400),
        createdAt: serverTimestamp(),
      });

      tx.update(
        rideRef,
        params.raterRole === 'passenger'
          ? { rated: true, passengerRated: true }
          : { driverRated: true }
      );

      if (nextSummary.changed) {
        tx.set(summaryRef, {
          uid: nextSummary.uid,
          averageRating: nextSummary.averageRating,
          totalRatings: nextSummary.totalRatings,
          lastRatingId: nextSummary.lastRatingId,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    console.error(`Firestore rating error (ratings/${ratingId}, uid=${callerUid}):`, error);
    throw new Error(formatRatingErrorBR(error));
  }
}

export async function submitDriverRating(params: {
  rideId: string;
  passengerId: string;
  driverId: string;
  score: number;
  comment: string;
}): Promise<void> {
  return submitBidirectionalRating({
    ...params,
    raterRole: 'passenger',
    raterName: 'Passageiro',
  });
}

export async function fetchUserRatingSummary(uid: string): Promise<UserRatingSummary | null> {
  try {
    const snap = await getDoc(doc(db, 'userRatings', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      uid: String(d.uid),
      averageRating: Number(d.averageRating ?? 5),
      totalRatings: Number(d.totalRatings ?? 0),
      updatedAt: tsToIso(d.updatedAt),
    };
  } catch {
    return null;
  }
}

export function subscribeUserRatingSummary(
  uid: string,
  cb: (summary: UserRatingSummary | null) => void
): () => void {
  const path = `userRatings/${uid}`;
  return onSnapshot(
    doc(db, 'userRatings', uid),
    (snap) => {
      if (!snap.exists()) {
        cb(null);
        return;
      }
      const d = snap.data();
      cb({
        uid: String(d.uid),
        averageRating: Number(d.averageRating ?? 5),
        totalRatings: Number(d.totalRatings ?? 0),
        updatedAt: tsToIso(d.updatedAt),
      });
    },
    (error) => {
      console.warn(`Firestore listener warning (${path}):`, error);
    }
  );
}

export function subscribeUserReceivedRatings(params: {
  uid: string;
  role: 'passenger' | 'driver';
  cb: (ratings: RatingRecord[]) => void;
}): () => void {
  const path = 'ratings';
  const field = params.role === 'passenger' ? 'passengerId' : 'driverId';
  const expectedRaterRole = params.role === 'passenger' ? 'driver' : 'passenger';
  const q = query(collection(db, 'ratings'), where(field, '==', params.uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((s) => {
          const d = s.data();
          return {
            id: String(d.id),
            rideId: String(d.rideId),
            passengerId: String(d.passengerId),
            driverId: String(d.driverId),
            raterRole: (d.raterRole as 'passenger' | 'driver') || 'passenger',
            targetUserId: d.targetUserId ? String(d.targetUserId) : undefined,
            raterName: d.raterName ? String(d.raterName) : undefined,
            score: Number(d.score),
            comment: d.comment ? String(d.comment) : '',
            createdAt: tsToIso(d.createdAt),
          };
        })
        .filter((item) => item.raterRole === expectedRaterRole)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      params.cb(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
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
      proximityAlertMeters: Number(
        settings.proximityAlertMeters ?? DEFAULT_TARIFF_SETTINGS.proximityAlertMeters
      ),
      arrivalRadiusMeters: Number(
        settings.arrivalRadiusMeters ?? DEFAULT_TARIFF_SETTINGS.arrivalRadiusMeters
      ),
      maxGpsAccuracyMeters: Number(
        settings.maxGpsAccuracyMeters ?? DEFAULT_TARIFF_SETTINGS.maxGpsAccuracyMeters
      ),
      distantUpdateIntervalSeconds: Number(
        settings.distantUpdateIntervalSeconds ?? DEFAULT_TARIFF_SETTINGS.distantUpdateIntervalSeconds
      ),
      nearUpdateIntervalSeconds: Number(
        settings.nearUpdateIntervalSeconds ?? DEFAULT_TARIFF_SETTINGS.nearUpdateIntervalSeconds
      ),
      inProgressUpdateIntervalSeconds: Number(
        settings.inProgressUpdateIntervalSeconds ??
          DEFAULT_TARIFF_SETTINGS.inProgressUpdateIntervalSeconds
      ),
      minDisplacementMeters: Number(
        settings.minDisplacementMeters ?? DEFAULT_TARIFF_SETTINGS.minDisplacementMeters
      ),
      arrivalConsecutiveReadings: Number(
        settings.arrivalConsecutiveReadings ?? DEFAULT_TARIFF_SETTINGS.arrivalConsecutiveReadings
      ),
      staleLocationThresholdSeconds: Number(
        settings.staleLocationThresholdSeconds ??
          DEFAULT_TARIFF_SETTINGS.staleLocationThresholdSeconds
      ),
      maxPlausibleSpeedMps: Number(
        settings.maxPlausibleSpeedMps ?? DEFAULT_TARIFF_SETTINGS.maxPlausibleSpeedMps
      ),
      commissionPercent: Number(
        settings.commissionPercent ?? DEFAULT_TARIFF_SETTINGS.commissionPercent ?? 10
      ),
      companyPixKey: sanitizePixKey(
        settings.companyPixKey ?? DEFAULT_TARIFF_SETTINGS.companyPixKey ?? ''
      ).slice(0, 140),
      companyPixReceiverName: (
        settings.companyPixReceiverName ??
        DEFAULT_TARIFF_SETTINGS.companyPixReceiverName ??
        'PiraMobi Mobilidade Urbana'
      )
        .trim()
        .slice(0, 100),
      maintenanceMode: Boolean(settings.maintenanceMode),
      maintenanceMessage: (
        settings.maintenanceMessage ??
        DEFAULT_TARIFF_SETTINGS.maintenanceMessage ??
        ''
      )
        .trim()
        .slice(0, 300),
      maintenanceUpdatedBy: (settings.maintenanceUpdatedBy ?? '').trim().slice(0, 128),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateMaintenanceSettings(params: {
  enabled: boolean;
  message?: string;
  updatedBy?: string;
}): Promise<void> {
  const path = 'settings/default';
  const ref = doc(db, 'settings', 'default');
  const cleanMessage = (
    params.message ??
    DEFAULT_TARIFF_SETTINGS.maintenanceMessage ??
    ''
  )
    .trim()
    .slice(0, 300);
  const cleanUpdatedBy = (params.updatedBy ?? '').trim().slice(0, 128);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        maintenanceMode: Boolean(params.enabled),
        maintenanceMessage: cleanMessage,
        maintenanceUpdatedBy: cleanUpdatedBy,
        updatedAt: serverTimestamp(),
      });
    } else {
      await saveTariffSettings({
        ...DEFAULT_TARIFF_SETTINGS,
        maintenanceMode: Boolean(params.enabled),
        maintenanceMessage: cleanMessage,
        maintenanceUpdatedBy: cleanUpdatedBy,
      });
    }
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

export async function submitReport(params: {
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
}): Promise<string> {
  const reportId = generateSafeId('rep');
  const path = `reports/${reportId}`;
  try {
    const payload: Record<string, unknown> = {
      id: reportId,
      rideId: params.rideId,
      reporterId: params.reporterId,
      reporterName: params.reporterName.trim().slice(0, 100),
      reporterRole: params.reporterRole,
      reportedUserId: params.reportedUserId,
      reportedUserName: params.reportedUserName.trim().slice(0, 100),
      reportedUserRole: params.reportedUserRole,
      category: params.category,
      description: params.description.trim().slice(0, 1000),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.evidenceText?.trim()) {
      payload.evidenceText = params.evidenceText.trim().slice(0, 500);
    }
    if (params.evidenceDataUrl?.trim()) {
      payload.evidenceDataUrl = params.evidenceDataUrl.trim().slice(0, 195000);
    }
    await setDoc(doc(db, 'reports', reportId), payload);
    return reportId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateReportReview(params: {
  reportId: string;
  status: ReportStatus;
  adminNotes: string;
  adminId: string;
  adminEmail: string;
  adminName: string;
  targetUserId: string;
  targetUserName: string;
}): Promise<void> {
  const path = `reports/${params.reportId}`;
  const logId = generateSafeId('aud');
  try {
    await updateDoc(doc(db, 'reports', params.reportId), {
      status: params.status,
      adminNotes: params.adminNotes.trim().slice(0, 1000),
      reviewedBy: params.adminId,
      reviewedByName: params.adminName.trim().slice(0, 100),
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'adminAuditLogs', logId), {
      id: logId,
      actionType: 'report_status_updated',
      targetUserId: params.targetUserId,
      targetUserName: params.targetUserName.slice(0, 100),
      relatedId: params.reportId,
      adminId: params.adminId,
      adminEmail: params.adminEmail.slice(0, 150),
      summary: `Denúncia ${params.reportId} alterada para status "${params.status}".`.slice(0, 300),
      details: params.adminNotes.trim().slice(0, 600),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function applyUserModerationPenalty(params: {
  targetUserId: string;
  targetUserName: string;
  targetRole: UserRole;
  penaltyType: ModerationPenaltyType | 'reactivate';
  reason: string;
  startsAtIso?: string;
  endsAtIso?: string;
  relatedReportId?: string;
  adminId: string;
  adminEmail: string;
  adminName: string;
}): Promise<void> {
  const path = `users/${params.targetUserId}`;
  const logId = generateSafeId('aud');
  try {
    let nextModerationStatus: UserModerationStatus = 'active';
    let nextActive = true;
    if (params.penaltyType === 'warning') {
      nextModerationStatus = 'warned';
      nextActive = true;
    } else if (params.penaltyType === 'temporary_block') {
      nextModerationStatus = 'temporarily_blocked';
      nextActive = false;
    } else if (params.penaltyType === 'suspension') {
      nextModerationStatus = 'suspended';
      nextActive = false;
    } else if (params.penaltyType === 'permanent_ban') {
      nextModerationStatus = 'banned';
      nextActive = false;
    }

    const userUpdate: Record<string, unknown> = {
      active: nextActive,
      moderationStatus: nextModerationStatus,
      moderationReason: params.reason.trim().slice(0, 300),
      moderationUpdatedAt: serverTimestamp(),
      moderationUpdatedBy: params.adminId,
    };
    if (params.startsAtIso) {
      userUpdate.moderationStartsAt = Timestamp.fromDate(new Date(params.startsAtIso));
    }
    if (params.endsAtIso) {
      userUpdate.moderationEndsAt = Timestamp.fromDate(new Date(params.endsAtIso));
    }
    await updateDoc(doc(db, 'users', params.targetUserId), userUpdate);

    if (params.targetRole === 'driver' && !nextActive) {
      await updateDoc(doc(db, 'drivers', params.targetUserId), {
        online: false,
        available: false,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      await deleteDoc(doc(db, 'activeDrivers', params.targetUserId)).catch(() => {});
    }

    if (params.relatedReportId && params.penaltyType !== 'reactivate') {
      const reportUpdate: Record<string, unknown> = {
        status: 'upheld',
        penaltyApplied: params.penaltyType,
        reviewedBy: params.adminId,
        reviewedByName: params.adminName.trim().slice(0, 100),
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (params.startsAtIso) {
        reportUpdate.penaltyStartsAt = Timestamp.fromDate(new Date(params.startsAtIso));
      }
      if (params.endsAtIso) {
        reportUpdate.penaltyEndsAt = Timestamp.fromDate(new Date(params.endsAtIso));
      }
      await updateDoc(doc(db, 'reports', params.relatedReportId), reportUpdate);
    }

    await setDoc(doc(db, 'adminAuditLogs', logId), {
      id: logId,
      actionType: params.penaltyType === 'reactivate' ? 'account_reactivated' : 'penalty_applied',
      targetUserId: params.targetUserId,
      targetUserName: params.targetUserName.slice(0, 100),
      relatedId: params.relatedReportId || params.targetUserId,
      adminId: params.adminId,
      adminEmail: params.adminEmail.slice(0, 150),
      summary:
        params.penaltyType === 'reactivate'
          ? `Conta de ${params.targetUserName} reativada pelo administrador.`
          : `Medida "${params.penaltyType}" aplicada a ${params.targetUserName}.`,
      details: params.reason.trim().slice(0, 600),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchFirestoreCollectionCounts(): Promise<FirebaseCollectionCount[]> {
  const targets = [
    { collection: 'users', label: 'Usuários (users)' },
    { collection: 'drivers', label: 'Motoristas (drivers)' },
    { collection: 'vehicles', label: 'Veículos (vehicles)' },
    { collection: 'activeDrivers', label: 'Online agora (activeDrivers)' },
    { collection: 'rides', label: 'Corridas (rides)' },
    { collection: 'rideTracking', label: 'Rastreamento ativo (rideTracking)' },
    { collection: 'notifications', label: 'Notificações (notifications)' },
    { collection: 'ratings', label: 'Avaliações (ratings)' },
    { collection: 'reports', label: 'Denúncias (reports)' },
    { collection: 'adminAuditLogs', label: 'Trilha de Auditoria (adminAuditLogs)' },
    { collection: 'driverCommissions', label: 'Comissões (driverCommissions)' },
    { collection: 'driverMonthlyStatements', label: 'Fechamentos Mensais (driverMonthlyStatements)' },
  ];

  return Promise.all(
    targets.map(async (item) => {
      try {
        const snap = await getCountFromServer(collection(db, item.collection));
        return {
          collection: item.collection,
          label: item.label,
          count: snap.data().count,
          available: true,
        };
      } catch (err) {
        return {
          collection: item.collection,
          label: item.label,
          count: null,
          available: false,
          reason: err instanceof Error ? err.message : 'Métrica indisponível',
        };
      }
    })
  );
}

export function subscribeTariffSettings(cb: (settings: TariffSettings) => void): () => void {
  const path = 'settings/default';
  return onSnapshot(
    doc(db, 'settings', 'default'),
    (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        cb(
          migrateLegacyDefaultTariffSettings({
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
            proximityAlertMeters: Number(
              d.proximityAlertMeters ?? DEFAULT_TARIFF_SETTINGS.proximityAlertMeters
            ),
            arrivalRadiusMeters: Number(
              d.arrivalRadiusMeters ?? DEFAULT_TARIFF_SETTINGS.arrivalRadiusMeters
            ),
            maxGpsAccuracyMeters: Number(
              d.maxGpsAccuracyMeters ?? DEFAULT_TARIFF_SETTINGS.maxGpsAccuracyMeters
            ),
            distantUpdateIntervalSeconds: Number(
              d.distantUpdateIntervalSeconds ?? DEFAULT_TARIFF_SETTINGS.distantUpdateIntervalSeconds
            ),
            nearUpdateIntervalSeconds: Number(
              d.nearUpdateIntervalSeconds ?? DEFAULT_TARIFF_SETTINGS.nearUpdateIntervalSeconds
            ),
            inProgressUpdateIntervalSeconds: Number(
              d.inProgressUpdateIntervalSeconds ??
                DEFAULT_TARIFF_SETTINGS.inProgressUpdateIntervalSeconds
            ),
            minDisplacementMeters: Number(
              d.minDisplacementMeters ?? DEFAULT_TARIFF_SETTINGS.minDisplacementMeters
            ),
            arrivalConsecutiveReadings: Number(
              d.arrivalConsecutiveReadings ?? DEFAULT_TARIFF_SETTINGS.arrivalConsecutiveReadings
            ),
            staleLocationThresholdSeconds: Number(
              d.staleLocationThresholdSeconds ??
                DEFAULT_TARIFF_SETTINGS.staleLocationThresholdSeconds
            ),
            maxPlausibleSpeedMps: Number(
              d.maxPlausibleSpeedMps ?? DEFAULT_TARIFF_SETTINGS.maxPlausibleSpeedMps
            ),
            commissionPercent: Number(
              d.commissionPercent ?? DEFAULT_TARIFF_SETTINGS.commissionPercent ?? 10
            ),
            companyPixKey:
              typeof d.companyPixKey === 'string'
                ? d.companyPixKey
                : DEFAULT_TARIFF_SETTINGS.companyPixKey,
            companyPixReceiverName:
              typeof d.companyPixReceiverName === 'string'
                ? d.companyPixReceiverName
                : DEFAULT_TARIFF_SETTINGS.companyPixReceiverName,
            maintenanceMode: Boolean(d.maintenanceMode),
            maintenanceMessage:
              typeof d.maintenanceMessage === 'string' && d.maintenanceMessage.trim()
                ? d.maintenanceMessage
                : DEFAULT_TARIFF_SETTINGS.maintenanceMessage,
            maintenanceUpdatedBy:
              typeof d.maintenanceUpdatedBy === 'string' ? d.maintenanceUpdatedBy : undefined,
            updatedAt: d.updatedAt ? tsToIso(d.updatedAt) : undefined,
          })
        );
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
    passengerRatingAverage:
      d.passengerRatingAverage !== undefined ? Number(d.passengerRatingAverage) : undefined,
    passengerRatingCount:
      d.passengerRatingCount !== undefined ? Number(d.passengerRatingCount) : undefined,
    driverId: d.driverId ? String(d.driverId) : undefined,
    driverName: d.driverName ? String(d.driverName) : undefined,
    driverPhone: d.driverPhone ? String(d.driverPhone) : undefined,
    driverPhotoURL: d.driverPhotoURL ? String(d.driverPhotoURL) : undefined,
    driverPixKey: d.driverPixKey ? String(d.driverPixKey) : undefined,
    driverRating: d.driverRating !== undefined ? Number(d.driverRating) : undefined,
    vehicleType: d.vehicleType === 'moto' ? 'moto' : 'car',
    vehicleInfo: d.vehicleInfo as Ride['vehicleInfo'],
    driverLocation: d.driverLocation as Ride['driverLocation'],
    driverLocationUpdatedAt: d.driverLocationUpdatedAt
      ? tsToIso(d.driverLocationUpdatedAt)
      : undefined,
    lastDriverGpsAccuracyMeters:
      d.lastDriverGpsAccuracyMeters !== undefined
        ? Number(d.lastDriverGpsAccuracyMeters)
        : undefined,
    proximityNotifiedAt: d.proximityNotifiedAt ? tsToIso(d.proximityNotifiedAt) : undefined,
    arrivedNotifiedAt: d.arrivedNotifiedAt ? tsToIso(d.arrivedNotifiedAt) : undefined,
    trackingMetrics: d.trackingMetrics as Ride['trackingMetrics'],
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
    rated: Boolean(d.rated || d.passengerRated),
    passengerRated: Boolean(d.rated || d.passengerRated),
    driverRated: Boolean(d.driverRated),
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
    (error) => {
      if (isPermissionDeniedError(error)) {
        console.warn(`Firestore open rides listener restricted (${path}):`, error);
        cb([]);
        return;
      }
      console.warn(`Firestore open rides listener warning (${path}):`, error);
    }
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
            scheduledTripId: d.scheduledTripId ? String(d.scheduledTripId) : undefined,
            scheduledBookingId: d.scheduledBookingId ? String(d.scheduledBookingId) : undefined,
            scheduledTicketId: d.scheduledTicketId ? String(d.scheduledTicketId) : undefined,
            scheduledChatId: d.scheduledChatId ? String(d.scheduledChatId) : undefined,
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

export function subscribeDriverVehicles(
  uid: string,
  cb: (vehicles: Vehicle[]) => void
): () => void {
  const path = 'vehicles';
  const q = query(collection(db, 'vehicles'), where('driverId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      cb(
        snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id),
            driverId: String(d.driverId),
            vehicleType:
              d.vehicleType === 'moto' ? 'moto' : d.vehicleType === 'van' ? 'van' : 'car',
            brand: String(d.brand),
            model: String(d.model),
            color: String(d.color),
            plate: String(d.plate),
            year: Number(d.year),
          };
        })
      );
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
        cb(mapDriverDoc(snap.data()));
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
            vehicleType:
              d.vehicleType === 'moto' ? 'moto' : d.vehicleType === 'van' ? 'van' : 'car',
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
  onVehicles?: (vehicles: Vehicle[]) => void;
  onRides: (rides: Ride[]) => void;
  onRatings: (ratings: RatingRecord[]) => void;
  onReports?: (reports: ReportRecord[]) => void;
  onAuditLogs?: (logs: AdminAuditLog[]) => void;
  onLiveTrackings?: (trackings: RideLiveTracking[]) => void;
}): () => void {
  const unsubUsers = onSnapshot(
    collection(db, 'users'),
    (snap) => {
      callbacks.onUsers(snap.docs.map((s) => mapUserDoc(s.data())));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'users')
  );

  const unsubDrivers = onSnapshot(
    collection(db, 'drivers'),
    (snap) => {
      callbacks.onDrivers(snap.docs.map((s) => mapDriverDoc(s.data())));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'drivers')
  );

  const unsubVehicles = callbacks.onVehicles
    ? onSnapshot(
        collection(db, 'vehicles'),
        (snap) => {
          callbacks.onVehicles?.(
            snap.docs.map((s) => {
              const d = s.data();
              return {
                id: String(d.id),
                driverId: String(d.driverId),
                vehicleType:
                  d.vehicleType === 'moto' ? 'moto' : d.vehicleType === 'van' ? 'van' : 'car',
                brand: String(d.brand),
                model: String(d.model),
                color: String(d.color),
                plate: String(d.plate),
                year: Number(d.year),
              };
            })
          );
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'vehicles')
      )
    : () => {};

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
              raterRole: (d.raterRole as 'passenger' | 'driver') || 'passenger',
              targetUserId: d.targetUserId ? String(d.targetUserId) : undefined,
              raterName: d.raterName ? String(d.raterName) : undefined,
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

  const unsubReports = callbacks.onReports
    ? onSnapshot(
        collection(db, 'reports'),
        (snap) => {
          callbacks.onReports?.(
            snap.docs
              .map((s) => {
                const d = s.data();
                return {
                  id: String(d.id),
                  rideId: String(d.rideId),
                  reporterId: String(d.reporterId),
                  reporterName: String(d.reporterName),
                  reporterRole: d.reporterRole === 'driver' ? 'driver' : 'passenger',
                  reportedUserId: String(d.reportedUserId),
                  reportedUserName: String(d.reportedUserName),
                  reportedUserRole: d.reportedUserRole === 'driver' ? 'driver' : 'passenger',
                  category: d.category as ReportCategory,
                  description: String(d.description),
                  evidenceText: d.evidenceText ? String(d.evidenceText) : undefined,
                  evidenceDataUrl: d.evidenceDataUrl ? String(d.evidenceDataUrl) : undefined,
                  status: d.status as ReportStatus,
                  adminNotes: d.adminNotes ? String(d.adminNotes) : undefined,
                  reviewedBy: d.reviewedBy ? String(d.reviewedBy) : undefined,
                  reviewedByName: d.reviewedByName ? String(d.reviewedByName) : undefined,
                  reviewedAt: d.reviewedAt ? tsToIso(d.reviewedAt) : undefined,
                  penaltyApplied: d.penaltyApplied as ModerationPenaltyType | undefined,
                  penaltyStartsAt: d.penaltyStartsAt ? tsToIso(d.penaltyStartsAt) : undefined,
                  penaltyEndsAt: d.penaltyEndsAt ? tsToIso(d.penaltyEndsAt) : undefined,
                  createdAt: tsToIso(d.createdAt),
                  updatedAt: tsToIso(d.updatedAt),
                } as ReportRecord;
              })
              .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          );
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'reports')
      )
    : () => {};

  const unsubAudit = callbacks.onAuditLogs
    ? onSnapshot(
        collection(db, 'adminAuditLogs'),
        (snap) => {
          callbacks.onAuditLogs?.(
            snap.docs
              .map((s) => {
                const d = s.data();
                return {
                  id: String(d.id),
                  actionType: d.actionType as AdminAuditLog['actionType'],
                  targetUserId: String(d.targetUserId),
                  targetUserName: d.targetUserName ? String(d.targetUserName) : undefined,
                  relatedId: d.relatedId ? String(d.relatedId) : undefined,
                  adminId: String(d.adminId),
                  adminEmail: String(d.adminEmail),
                  summary: String(d.summary),
                  details: d.details ? String(d.details) : undefined,
                  createdAt: tsToIso(d.createdAt),
                };
              })
              .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          );
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'adminAuditLogs')
      )
    : () => {};

  const unsubLiveTrackings = callbacks.onLiveTrackings
    ? onSnapshot(
        collection(db, 'rideTracking'),
        (snap) => {
          callbacks.onLiveTrackings?.(snap.docs.map((s) => mapRideTrackingDoc(s.data())));
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'rideTracking')
      )
    : () => {};

  return () => {
    unsubUsers();
    unsubDrivers();
    unsubVehicles();
    unsubRides();
    unsubRatings();
    unsubReports();
    unsubAudit();
    unsubLiveTrackings();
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
    (error) => {
      if (isPermissionDeniedError(error)) {
        console.warn(`Firestore chat listener permission warning (${path}):`, error);
        params.cb([]);
        return;
      }
      console.warn(`Firestore chat listener warning (${path}):`, error);
    }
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
  await deleteDoc(doc(db, 'rideTracking', params.rideId)).catch(() => {});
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

function mapDriverCommissionDoc(d: Record<string, unknown>): DriverCommissionRecord {
  return {
    id: String(d.id),
    rideId: String(d.rideId),
    driverId: String(d.driverId),
    driverName: String(d.driverName || 'Motorista PiraMobi'),
    passengerName: d.passengerName ? String(d.passengerName) : undefined,
    originAddress: String(d.originAddress || 'Pirapemas - MA'),
    destinationAddress: String(d.destinationAddress || 'Destino'),
    vehicleType: d.vehicleType === 'moto' ? 'moto' : 'car',
    paymentMethod: d.paymentMethod === 'cash' ? 'cash' : 'pix',
    competenceMonth: String(d.competenceMonth || formatCompetenceMonth(tsToIso(d.rideCompletedAt))),
    rideCompletedAt: tsToIso(d.rideCompletedAt),
    grossAmount: Number(d.grossAmount ?? 0),
    commissionRate: Number(d.commissionRate ?? DEFAULT_COMMISSION_PERCENT),
    commissionAmount: Number(d.commissionAmount ?? 0),
    netAmount: Number(d.netAmount ?? 0),
    status: (d.status as CommissionPaymentStatus) || 'pending',
    driverReportedPaidAt: d.driverReportedPaidAt ? tsToIso(d.driverReportedPaidAt) : undefined,
    driverPaymentNote: d.driverPaymentNote ? String(d.driverPaymentNote) : undefined,
    paidAt: d.paidAt ? tsToIso(d.paidAt) : undefined,
    confirmedBy: d.confirmedBy ? String(d.confirmedBy) : undefined,
    confirmedByName: d.confirmedByName ? String(d.confirmedByName) : undefined,
    createdAt: tsToIso(d.createdAt),
    updatedAt: tsToIso(d.updatedAt),
  };
}

function mapDriverMonthlyStatementDoc(d: Record<string, unknown>): DriverMonthlyStatement {
  return {
    id: String(d.id),
    driverId: String(d.driverId),
    driverName: String(d.driverName || 'Motorista PiraMobi'),
    competenceMonth: String(d.competenceMonth || ''),
    closed: Boolean(d.closed),
    closedAt: d.closedAt ? tsToIso(d.closedAt) : undefined,
    completedRidesCount: Number(d.completedRidesCount ?? 0),
    grossTotal: Number(d.grossTotal ?? 0),
    commissionRateSnapshot: Number(d.commissionRateSnapshot ?? DEFAULT_COMMISSION_PERCENT),
    commissionTotal: Number(d.commissionTotal ?? 0),
    paidCommissionTotal: Number(d.paidCommissionTotal ?? 0),
    awaitingConfirmationTotal: Number(d.awaitingConfirmationTotal ?? 0),
    pendingCommissionTotal: Number(d.pendingCommissionTotal ?? 0),
    netTotal: Number(d.netTotal ?? 0),
    updatedAt: tsToIso(d.updatedAt),
  };
}

async function calculateValidatedSplit(params: {
  rideId: string;
  grossAmount: number;
  commissionRate: number;
  completedAtIso: string;
}) {
  const local = calculateRideFinancialSplit(params.grossAmount, params.commissionRate);
  try {
    const token = await auth.currentUser?.getIdToken().catch(() => null);
    if (!token || typeof fetch === 'undefined') {
      return {
        ...local,
        competenceMonth: formatCompetenceMonth(params.completedAtIso),
      };
    }
    const res = await fetch('/api/finance/calculate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        rideId: params.rideId,
        grossAmount: params.grossAmount,
        commissionRate: params.commissionRate,
        completedAt: params.completedAtIso,
      }),
    });
    if (!res.ok) {
      return {
        ...local,
        competenceMonth: formatCompetenceMonth(params.completedAtIso),
      };
    }
    const json = (await res.json()) as {
      ok?: boolean;
      grossAmount?: number;
      commissionRate?: number;
      commissionAmount?: number;
      netAmount?: number;
      competenceMonth?: string;
    };
    if (json.ok && typeof json.commissionAmount === 'number' && typeof json.netAmount === 'number') {
      return {
        grossAmount: json.grossAmount ?? local.grossAmount,
        commissionRate: json.commissionRate ?? local.commissionRate,
        commissionAmount: json.commissionAmount,
        netAmount: json.netAmount,
        competenceMonth: json.competenceMonth || formatCompetenceMonth(params.completedAtIso),
      };
    }
  } catch {
    // Fallback to deterministic local math when offline
  }
  return {
    ...local,
    competenceMonth: formatCompetenceMonth(params.completedAtIso),
  };
}

export async function syncDriverMonthlyStatementsInFirestore(params: {
  driverId: string;
  driverName: string;
  records: DriverCommissionRecord[];
  existingStatements?: DriverMonthlyStatement[];
  commissionRateDefault?: number;
  targetMonthsOnly?: string[];
  allowPaidUpdate?: boolean;
}): Promise<void> {
  let existingStatements = params.existingStatements;
  if (!existingStatements) {
    try {
      const stmtSnap = await getDocs(
        query(collection(db, 'driverMonthlyStatements'), where('driverId', '==', params.driverId))
      );
      existingStatements = stmtSnap.docs.map((d) => mapDriverMonthlyStatementDoc(d.data()));
    } catch {
      existingStatements = [];
    }
  }

  const computed = buildDriverMonthlyStatementsFromRecords({
    driverId: params.driverId,
    driverName: params.driverName,
    records: params.records,
    existingStatements,
    commissionRateDefault: params.commissionRateDefault,
  });

  const existingById = new Map<string, DriverMonthlyStatement>();
  for (const s of existingStatements || []) {
    existingById.set(s.id, s);
  }

  const targetSet = params.targetMonthsOnly ? new Set(params.targetMonthsOnly) : null;

  for (const stmt of computed) {
    if (targetSet && !targetSet.has(stmt.competenceMonth)) continue;
    const prev = existingById.get(stmt.id);
    const unchanged =
      prev &&
      prev.closed === stmt.closed &&
      prev.completedRidesCount === stmt.completedRidesCount &&
      prev.grossTotal === stmt.grossTotal &&
      prev.commissionTotal === stmt.commissionTotal &&
      prev.paidCommissionTotal === stmt.paidCommissionTotal &&
      prev.awaitingConfirmationTotal === stmt.awaitingConfirmationTotal &&
      prev.pendingCommissionTotal === stmt.pendingCommissionTotal &&
      prev.netTotal === stmt.netTotal;

    if (unchanged) continue;

    // Non-admin callers cannot modify paidCommissionTotal or reopen/alter a closed month
    if (prev && !params.allowPaidUpdate && prev.paidCommissionTotal !== stmt.paidCommissionTotal) {
      continue;
    }
    if (prev && prev.closed && !params.allowPaidUpdate) {
      continue;
    }

    const payload: Record<string, unknown> = {
      id: stmt.id,
      driverId: stmt.driverId,
      driverName: stmt.driverName.slice(0, 100) || 'Motorista PiraMobi',
      competenceMonth: stmt.competenceMonth,
      closed: stmt.closed,
      completedRidesCount: stmt.completedRidesCount,
      grossTotal: stmt.grossTotal,
      commissionRateSnapshot: stmt.commissionRateSnapshot,
      commissionTotal: stmt.commissionTotal,
      paidCommissionTotal: stmt.paidCommissionTotal,
      awaitingConfirmationTotal: stmt.awaitingConfirmationTotal,
      pendingCommissionTotal: stmt.pendingCommissionTotal,
      netTotal: stmt.netTotal,
      updatedAt: serverTimestamp(),
    };
    if (stmt.closedAt) {
      payload.closedAt = Timestamp.fromDate(new Date(stmt.closedAt));
    }

    try {
      await setDoc(doc(db, 'driverMonthlyStatements', stmt.id), payload);
    } catch (stmtErr) {
      console.warn(`Monthly statement sync warning (driverMonthlyStatements/${stmt.id}):`, stmtErr);
    }
  }
}

export async function completeRideWithFinanceAtomic(params: {
  ride: Ride;
  driverLocation?: { lat: number; lng: number };
  trackingMetrics?: RideTrackingMetrics;
  commissionRate?: number;
}): Promise<DriverCommissionRecord | null> {
  const { ride } = params;
  const callerUid = auth.currentUser?.uid || '';
  if (!callerUid) {
    throw new Error(
      'Sua sessão de autenticação expirou. Faça login novamente para finalizar a corrida.'
    );
  }

  const isVerifiedAdmin = Boolean(
    auth.currentUser?.emailVerified &&
      auth.currentUser?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );

  const completedAtIso = ride.completedAt || new Date().toISOString();
  const initialGross =
    ride.status === 'completed' &&
    typeof ride.finalPrice === 'number' &&
    Number.isFinite(ride.finalPrice) &&
    ride.finalPrice >= 0
      ? ride.finalPrice
      : ride.estimatedPrice;

  // Run API split calculation BEFORE entering Firestore runTransaction (no network inside tx)
  const preSplit = await calculateValidatedSplit({
    rideId: ride.id,
    grossAmount: initialGross,
    commissionRate: params.commissionRate ?? DEFAULT_COMMISSION_PERCENT,
    completedAtIso,
  });

  const safeLocation = sanitizeDriverCoordinates(params.driverLocation);
  const safeMetrics = sanitizeTrackingMetrics(params.trackingMetrics);
  const commId = getCommissionRecordId(ride.id);
  const rideRef = doc(db, 'rides', ride.id);
  const commRef = doc(db, 'driverCommissions', commId);
  let txStage: 'tx_get' | 'tx_update' = 'tx_get';

  try {
    const txOutcome = await runTransaction(db, async (tx) => {
      txStage = 'tx_get';
      const rideSnap = await tx.get(rideRef);
      if (!rideSnap.exists()) {
        throw new Error('Corrida não encontrada no servidor.');
      }

      const liveRide = rideSnap.data();
      const assignedDriverId = liveRide.driverId ? String(liveRide.driverId) : ride.driverId || '';
      const commSnap = await tx.get(commRef);
      const driverRef = assignedDriverId ? doc(db, 'drivers', assignedDriverId) : null;
      const driverSnap = driverRef ? await tx.get(driverRef) : null;

      const decision = resolveAtomicRideCompletionDecision({
        callerUid,
        isVerifiedAdmin,
        rideDriverId: assignedDriverId,
        rideStatus: liveRide.status as RideStatus,
        commissionExists: commSnap.exists(),
      });

      if (decision.action === 'noop_already_recorded' && commSnap.exists()) {
        const commData = commSnap.data();
        return {
          driverId: assignedDriverId,
          driverName: String(liveRide.driverName || ride.driverName || 'Motorista PiraMobi'),
          competenceMonth: String(commData.competenceMonth || preSplit.competenceMonth),
          commissionRate: Number(commData.commissionRate ?? preSplit.commissionRate),
          record: mapDriverCommissionDoc(commData),
          alreadyRecorded: true,
        };
      }

      const authoritativeGross =
        decision.action === 'complete_and_record'
          ? Number(liveRide.estimatedPrice ?? ride.estimatedPrice)
          : typeof liveRide.finalPrice === 'number' && Number.isFinite(liveRide.finalPrice)
            ? Number(liveRide.finalPrice)
            : Number(liveRide.estimatedPrice ?? ride.estimatedPrice);

      const scalar = buildCommissionScalarPayload({
        ride: {
          id: ride.id,
          driverId: assignedDriverId,
          driverName: String(liveRide.driverName || ride.driverName || 'Motorista PiraMobi'),
          passengerName: String(liveRide.passengerName || ride.passengerName || 'Passageiro'),
          origin: (liveRide.origin as GeoPointData) || ride.origin,
          destination: (liveRide.destination as GeoPointData) || ride.destination,
          vehicleType: liveRide.vehicleType === 'moto' ? 'moto' : ride.vehicleType || 'car',
          paymentMethod:
            liveRide.paymentMethod === 'cash' ? 'cash' : ride.paymentMethod || 'pix',
          estimatedPrice: Number(liveRide.estimatedPrice ?? ride.estimatedPrice),
          finalPrice: authoritativeGross,
        },
        authoritativeGrossAmount: authoritativeGross,
        commissionRate: preSplit.commissionRate,
        completedAtIso,
      });

      txStage = 'tx_update';
      if (decision.action === 'complete_and_record') {
        const rideUpdatePayload: Record<string, unknown> = {
          status: 'completed',
          completedAt: serverTimestamp(),
          historyExpiresAt: Timestamp.fromMillis(Date.now() + RIDE_HISTORY_RETENTION_MS),
          finalPrice: authoritativeGross,
          paymentStatus: 'paid',
        };
        if (safeLocation) {
          rideUpdatePayload.driverLocation = safeLocation;
          rideUpdatePayload.driverLocationUpdatedAt = serverTimestamp();
        }
        if (safeMetrics) {
          rideUpdatePayload.trackingMetrics = safeMetrics;
        }
        tx.update(rideRef, rideUpdatePayload);
      }

      if (!commSnap.exists()) {
        tx.set(commRef, {
          ...scalar,
          rideCompletedAt: Timestamp.fromDate(new Date(completedAtIso)),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (driverRef && driverSnap && driverSnap.exists()) {
          const nextTotals = computeNextDriverTotals(driverSnap.data(), scalar.netAmount);
          tx.update(driverRef, {
            totalRides: nextTotals.totalRides,
            totalEarnings: nextTotals.totalEarnings,
            updatedAt: serverTimestamp(),
          });
        }
      }

      return {
        driverId: assignedDriverId,
        driverName: scalar.driverName,
        competenceMonth: scalar.competenceMonth,
        commissionRate: scalar.commissionRate,
        record: toDriverCommissionRecordFromScalar(scalar, completedAtIso),
        alreadyRecorded: false,
      };
    });

    await deactivateRideLiveTracking({ rideId: ride.id, status: 'completed' });

    if (txOutcome.driverId) {
      try {
        const [commSnap, stmtSnap] = await Promise.all([
          getDocs(query(collection(db, 'driverCommissions'), where('driverId', '==', txOutcome.driverId))),
          getDocs(
            query(
              collection(db, 'driverMonthlyStatements'),
              where('driverId', '==', txOutcome.driverId)
            )
          ),
        ]);
        const records = commSnap.docs.map((s) => mapDriverCommissionDoc(s.data()));
        const existingStatements = stmtSnap.docs.map((s) => mapDriverMonthlyStatementDoc(s.data()));
        await syncDriverMonthlyStatementsInFirestore({
          driverId: txOutcome.driverId,
          driverName: txOutcome.driverName,
          records,
          existingStatements,
          commissionRateDefault: txOutcome.commissionRate,
          targetMonthsOnly: [txOutcome.competenceMonth],
        });
      } catch (postSyncErr) {
        console.warn('Post-completion monthly statement sync warning:', postSyncErr);
      }
    }

    return txOutcome.record;
  } catch (error) {
    console.error(
      `Firestore completion error (rides/${ride.id}, comm=driverCommissions/${commId}, stage=${txStage}, uid=${callerUid}):`,
      error
    );
    throw new Error(formatRideCompletionErrorBR(error));
  }
}

export async function recordRideCompletionFinance(params: {
  ride: Ride;
  commissionRate?: number;
}): Promise<DriverCommissionRecord | null> {
  if (!params.ride.driverId) return null;
  return completeRideWithFinanceAtomic({
    ride: params.ride,
    commissionRate: params.commissionRate,
  });
}

export function subscribeDriverCommissions(
  driverId: string,
  cb: (records: DriverCommissionRecord[]) => void
): () => void {
  const path = 'driverCommissions';
  const q = query(collection(db, 'driverCommissions'), where('driverId', '==', driverId));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((s) => mapDriverCommissionDoc(s.data()))
        .sort((a, b) => new Date(b.rideCompletedAt).getTime() - new Date(a.rideCompletedAt).getTime());
      cb(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeDriverMonthlyStatements(
  driverId: string,
  cb: (statements: DriverMonthlyStatement[]) => void
): () => void {
  const path = 'driverMonthlyStatements';
  const q = query(collection(db, 'driverMonthlyStatements'), where('driverId', '==', driverId));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((s) => mapDriverMonthlyStatementDoc(s.data()))
        .sort((a, b) => b.competenceMonth.localeCompare(a.competenceMonth));
      cb(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeAdminFinanceCollections(callbacks: {
  onCommissions: (records: DriverCommissionRecord[]) => void;
  onStatements: (statements: DriverMonthlyStatement[]) => void;
}): () => void {
  const unsubComm = onSnapshot(
    collection(db, 'driverCommissions'),
    (snap) => {
      const items = snap.docs
        .map((s) => mapDriverCommissionDoc(s.data()))
        .sort((a, b) => new Date(b.rideCompletedAt).getTime() - new Date(a.rideCompletedAt).getTime());
      callbacks.onCommissions(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'driverCommissions')
  );

  const unsubStmt = onSnapshot(
    collection(db, 'driverMonthlyStatements'),
    (snap) => {
      const items = snap.docs
        .map((s) => mapDriverMonthlyStatementDoc(s.data()))
        .sort((a, b) => b.competenceMonth.localeCompare(a.competenceMonth));
      callbacks.onStatements(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'driverMonthlyStatements')
  );

  return () => {
    unsubComm();
    unsubStmt();
  };
}

export async function reportDriverCommissionPayment(params: {
  commissionIds: string[];
  driverId: string;
  driverName: string;
  paymentNote?: string;
  allDriverRecords?: DriverCommissionRecord[];
  existingStatements?: DriverMonthlyStatement[];
}): Promise<number> {
  const uniqueIds = Array.from(new Set(params.commissionIds.filter(Boolean)));
  if (uniqueIds.length === 0) return 0;

  let updatedCount = 0;
  try {
    for (let i = 0; i < uniqueIds.length; i += 400) {
      const slice = uniqueIds.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const commId of slice) {
        const updatePayload: Record<string, unknown> = {
          status: 'awaiting_confirmation',
          driverReportedPaidAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (params.paymentNote && params.paymentNote.trim()) {
          updatePayload.driverPaymentNote = params.paymentNote.trim().slice(0, 240);
        }
        batch.update(doc(db, 'driverCommissions', commId), updatePayload);
        updatedCount += 1;
      }
      await batch.commit();
    }

    if (params.allDriverRecords && params.allDriverRecords.length > 0) {
      const idSet = new Set(uniqueIds);
      const nowIso = new Date().toISOString();
      const updatedRecords = params.allDriverRecords.map((r) =>
        idSet.has(r.id) && r.status === 'pending'
          ? {
              ...r,
              status: 'awaiting_confirmation' as CommissionPaymentStatus,
              driverReportedPaidAt: nowIso,
              driverPaymentNote: params.paymentNote?.trim() || r.driverPaymentNote,
              updatedAt: nowIso,
            }
          : r
      );
      await syncDriverMonthlyStatementsInFirestore({
        driverId: params.driverId,
        driverName: params.driverName,
        records: updatedRecords,
        existingStatements: params.existingStatements,
      });
    }
    return updatedCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'driverCommissions');
    return 0;
  }
}

export async function confirmCommissionPaymentAdmin(params: {
  commissionIds: string[];
  driverId: string;
  driverName: string;
  adminId: string;
  adminEmail: string;
  adminName: string;
  allDriverRecords: DriverCommissionRecord[];
  existingStatements?: DriverMonthlyStatement[];
}): Promise<number> {
  const uniqueIds = Array.from(new Set(params.commissionIds.filter(Boolean)));
  if (uniqueIds.length === 0) return 0;

  try {
    for (let i = 0; i < uniqueIds.length; i += 400) {
      const slice = uniqueIds.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const commId of slice) {
        batch.update(doc(db, 'driverCommissions', commId), {
          status: 'paid',
          paidAt: serverTimestamp(),
          confirmedBy: params.adminId,
          confirmedByName: params.adminName.trim().slice(0, 100),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    const idSet = new Set(uniqueIds);
    const nowIso = new Date().toISOString();
    let confirmedTotal = 0;
    const updatedRecords = params.allDriverRecords.map((r) => {
      if (idSet.has(r.id)) {
        confirmedTotal += r.commissionAmount;
        return {
          ...r,
          status: 'paid' as CommissionPaymentStatus,
          paidAt: nowIso,
          confirmedBy: params.adminId,
          confirmedByName: params.adminName,
          updatedAt: nowIso,
        };
      }
      return r;
    });

    await syncDriverMonthlyStatementsInFirestore({
      driverId: params.driverId,
      driverName: params.driverName,
      records: updatedRecords,
      existingStatements: params.existingStatements,
      allowPaidUpdate: true,
    });

    const logId = generateSafeId('aud');
    await setDoc(doc(db, 'adminAuditLogs', logId), {
      id: logId,
      actionType: 'commission_paid_confirmed',
      targetUserId: params.driverId,
      targetUserName: params.driverName.slice(0, 100),
      relatedId: uniqueIds[0],
      adminId: params.adminId,
      adminEmail: params.adminEmail.slice(0, 150),
      summary: `Recebimento Pix de comissão confirmado para ${params.driverName} (R$ ${confirmedTotal.toFixed(2)}).`.slice(
        0,
        300
      ),
      details: `${uniqueIds.length} lançamento(s) marcado(s) como pago(s).`,
      createdAt: serverTimestamp(),
    });

    return uniqueIds.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'driverCommissions');
    return 0;
  }
}

export async function createBatchAdminNotifications(params: {
  userIds: string[];
  title: string;
  body: string;
  type?: AppNotification['type'];
  rideId?: string;
}): Promise<number> {
  const uniqueUserIds = Array.from(
    new Set(params.userIds.map((u) => u.trim()).filter((u) => u.length > 0))
  );
  if (uniqueUserIds.length === 0) return 0;

  let created = 0;
  const expiresAt = Timestamp.fromMillis(Date.now() + NOTIFICATION_RETENTION_MS);

  for (let i = 0; i < uniqueUserIds.length; i += 450) {
    const chunk = uniqueUserIds.slice(i, i + 450);
    const batch = writeBatch(db);
    for (const userId of chunk) {
      const notifId = generateSafeId('notif');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId,
        title: params.title.trim().slice(0, 120),
        body: params.body.trim().slice(0, 400),
        type: params.type || 'admin_broadcast',
        rideId: params.rideId || '',
        read: false,
        createdAt: serverTimestamp(),
        expiresAt,
      });
      created += 1;
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'notifications');
    }
  }
  return created;
}

