import {
  collection,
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
  type DocumentData,
  type DocumentReference,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase/config';
import type {
  RideVehicleInfo,
  ScheduledTrip,
  ScheduledTripBooking,
  ScheduledTripChat,
  ScheduledTripMessage,
  ScheduledTripStatus,
  VehicleCategory,
} from '../types';
import { validateChatMessageText } from '../utils/rideChat';
import { generateSafeId } from '../utils/rideEngine';
import { isPermissionDeniedError } from '../utils/rideResponseActions';
import {
  canPassengerCancelBooking,
  computeTripExpirationHistoryMs,
  computeTripStateAfterSeatDelta,
  createScheduledDiagnosticError,
  extractFirebaseErrorCode,
  getScheduledBookingId,
  getScheduledChatId,
  isScheduledDiagnosticError,
  parseDepartureDateTimeMs,
  partitionScheduledDataFor24hCleanup,
  SCHEDULED_HISTORY_RETENTION_MS,
  type ScheduledActionKind,
  validateBookingEligibility,
  validateScheduledTripInput,
} from '../utils/scheduledTrips';

function logScheduledFirestoreError(params: {
  action: ScheduledActionKind;
  stage: string;
  path?: string;
  error: unknown;
  tripId?: string;
  bookingId?: string;
  chatId?: string;
  driverId?: string;
  passengerId?: string;
}): string | undefined {
  const code = extractFirebaseErrorCode(params.error);
  const originalMessage =
    params.error instanceof Error ? params.error.message : String(params.error ?? '');
  console.error('[PiraMobi Scheduled Firestore Error]', {
    action: params.action,
    stage: params.stage,
    code: code || null,
    originalMessage,
    path: params.path || null,
    authUid: auth.currentUser?.uid || null,
    tripId: params.tripId || null,
    bookingId: params.bookingId || null,
    chatId: params.chatId || null,
    driverId: params.driverId || null,
    passengerId: params.passengerId || null,
  });
  return code;
}

function tsToIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    return new Date((val as { seconds: number }).seconds * 1000).toISOString();
  }
  return new Date().toISOString();
}

function sanitizeVehicleInfo(v?: RideVehicleInfo | null): RideVehicleInfo | undefined {
  if (!v) return undefined;
  return {
    ...(v.vehicleType ? { vehicleType: v.vehicleType } : {}),
    brand: String(v.brand || '').trim().slice(0, 60) || 'Veículo',
    model: String(v.model || '').trim().slice(0, 60) || 'Padrão',
    color: String(v.color || '').trim().slice(0, 40) || 'Prata',
    plate: String(v.plate || '').trim().slice(0, 10) || 'PIR0A00',
    year: Number.isFinite(v.year) ? Math.min(2030, Math.max(1995, Math.round(v.year))) : 2023,
  };
}

export function mapScheduledTripDoc(d: DocumentData): ScheduledTrip {
  return {
    id: String(d.id),
    driverId: String(d.driverId),
    driverName: String(d.driverName || 'Motorista'),
    driverPhotoURL: d.driverPhotoURL ? String(d.driverPhotoURL) : undefined,
    driverRating: typeof d.driverRating === 'number' ? d.driverRating : undefined,
    vehicleType: d.vehicleType === 'moto' ? 'moto' : 'car',
    vehicleInfo: d.vehicleInfo ? (d.vehicleInfo as RideVehicleInfo) : undefined,
    originCity: String(d.originCity || ''),
    destinationCity: String(d.destinationCity || ''),
    departureDate: String(d.departureDate || ''),
    departureTime: String(d.departureTime || ''),
    departureTimestamp: Number(d.departureTimestamp || 0),
    departureLocation: String(d.departureLocation || ''),
    pricePerSeat: Number(d.pricePerSeat || 0),
    totalSeats: Number(d.totalSeats || 1),
    availableSeats: Number(d.availableSeats ?? 0),
    description: d.description ? String(d.description) : undefined,
    additionalInfo: d.additionalInfo ? String(d.additionalInfo) : undefined,
    status: (d.status || 'available') as ScheduledTripStatus,
    cancelReason: d.cancelReason ? String(d.cancelReason) : undefined,
    cancelledAt: d.cancelledAt ? tsToIso(d.cancelledAt) : undefined,
    startedAt: d.startedAt ? tsToIso(d.startedAt) : undefined,
    completedAt: d.completedAt ? tsToIso(d.completedAt) : undefined,
    createdAt: tsToIso(d.createdAt),
    updatedAt: tsToIso(d.updatedAt),
    historyExpiresAt: d.historyExpiresAt ? tsToIso(d.historyExpiresAt) : undefined,
    ttlDeleteAt: d.ttlDeleteAt ? tsToIso(d.ttlDeleteAt) : undefined,
  };
}

export function mapScheduledBookingDoc(d: DocumentData): ScheduledTripBooking {
  return {
    id: String(d.id),
    tripId: String(d.tripId),
    driverId: String(d.driverId),
    passengerId: String(d.passengerId),
    passengerName: String(d.passengerName || 'Passageiro'),
    passengerPhotoURL: d.passengerPhotoURL ? String(d.passengerPhotoURL) : undefined,
    passengerPhone: d.passengerPhone ? String(d.passengerPhone) : undefined,
    pickupAddress: String(d.pickupAddress || ''),
    pickupReference: d.pickupReference ? String(d.pickupReference) : undefined,
    pickupNotes: d.pickupNotes ? String(d.pickupNotes) : undefined,
    seatsReserved: Number(d.seatsReserved || 1),
    pricePerSeat: Number(d.pricePerSeat || 0),
    tripOriginCity: String(d.tripOriginCity || ''),
    tripDestinationCity: String(d.tripDestinationCity || ''),
    tripDepartureDate: String(d.tripDepartureDate || ''),
    tripDepartureTime: String(d.tripDepartureTime || ''),
    tripDepartureTimestamp: Number(d.tripDepartureTimestamp || 0),
    tripDepartureLocation: String(d.tripDepartureLocation || ''),
    driverName: String(d.driverName || 'Motorista'),
    driverPhotoURL: d.driverPhotoURL ? String(d.driverPhotoURL) : undefined,
    driverRating: typeof d.driverRating === 'number' ? d.driverRating : undefined,
    vehicleInfo: d.vehicleInfo ? (d.vehicleInfo as RideVehicleInfo) : undefined,
    status: (d.status || 'confirmed') as ScheduledTripBooking['status'],
    cancelReason: d.cancelReason ? String(d.cancelReason) : undefined,
    cancelledBy: d.cancelledBy || undefined,
    cancelledAt: d.cancelledAt ? tsToIso(d.cancelledAt) : undefined,
    createdAt: tsToIso(d.createdAt),
    updatedAt: tsToIso(d.updatedAt),
    ttlDeleteAt: d.ttlDeleteAt ? tsToIso(d.ttlDeleteAt) : undefined,
  };
}

export function mapScheduledChatDoc(d: DocumentData): ScheduledTripChat {
  return {
    id: String(d.id),
    tripId: String(d.tripId),
    bookingId: String(d.bookingId),
    driverId: String(d.driverId),
    driverName: String(d.driverName || 'Motorista'),
    passengerId: String(d.passengerId),
    passengerName: String(d.passengerName || 'Passageiro'),
    tripOriginCity: String(d.tripOriginCity || ''),
    tripDestinationCity: String(d.tripDestinationCity || ''),
    tripDepartureDate: String(d.tripDepartureDate || ''),
    tripDepartureTime: String(d.tripDepartureTime || ''),
    status: d.status === 'closed' ? 'closed' : 'active',
    lastMessageText: d.lastMessageText ? String(d.lastMessageText) : undefined,
    lastMessageAt: d.lastMessageAt ? tsToIso(d.lastMessageAt) : undefined,
    lastMessageSenderId: d.lastMessageSenderId ? String(d.lastMessageSenderId) : undefined,
    unreadByDriver: Number(d.unreadByDriver || 0),
    unreadByPassenger: Number(d.unreadByPassenger || 0),
    createdAt: tsToIso(d.createdAt),
    updatedAt: tsToIso(d.updatedAt),
    expiresAt: d.expiresAt ? tsToIso(d.expiresAt) : undefined,
    ttlDeleteAt: d.ttlDeleteAt ? tsToIso(d.ttlDeleteAt) : undefined,
  };
}

export function mapScheduledMessageDoc(d: DocumentData): ScheduledTripMessage {
  return {
    id: String(d.id),
    chatId: String(d.chatId),
    tripId: String(d.tripId),
    bookingId: String(d.bookingId),
    driverId: String(d.driverId),
    passengerId: String(d.passengerId),
    senderId: String(d.senderId),
    senderName: String(d.senderName || ''),
    senderRole: d.senderRole === 'driver' ? 'driver' : 'passenger',
    text: String(d.text || ''),
    createdAt: tsToIso(d.createdAt),
    ttlDeleteAt: d.ttlDeleteAt ? tsToIso(d.ttlDeleteAt) : undefined,
  };
}

export function subscribeScheduledTrips(
  cb: (trips: ScheduledTrip[]) => void
): () => void {
  const path = 'scheduledTrips';
  return onSnapshot(
    collection(db, 'scheduledTrips'),
    (snap) => {
      const items = snap.docs
        .map((docSnap) => mapScheduledTripDoc(docSnap.data()))
        .sort((a, b) => a.departureTimestamp - b.departureTimestamp);
      cb(items);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        console.warn(`Firestore scheduledTrips listener restricted (${path}):`, error);
        cb([]);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribePassengerScheduledBookings(
  uid: string,
  cb: (bookings: ScheduledTripBooking[]) => void
): () => void {
  const path = 'scheduledTripBookings';
  const q = query(collection(db, 'scheduledTripBookings'), where('passengerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((docSnap) => mapScheduledBookingDoc(docSnap.data()))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      cb(items);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        cb([]);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeDriverScheduledBookings(
  uid: string,
  cb: (bookings: ScheduledTripBooking[]) => void
): () => void {
  const path = 'scheduledTripBookings';
  const q = query(collection(db, 'scheduledTripBookings'), where('driverId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((docSnap) => mapScheduledBookingDoc(docSnap.data()))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      cb(items);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        cb([]);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeUserScheduledChats(
  uid: string,
  role: 'passenger' | 'driver',
  cb: (chats: ScheduledTripChat[]) => void
): () => void {
  const path = 'scheduledTripChats';
  const fieldName = role === 'driver' ? 'driverId' : 'passengerId';
  const q = query(collection(db, 'scheduledTripChats'), where(fieldName, '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((docSnap) => mapScheduledChatDoc(docSnap.data()))
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      cb(items);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        cb([]);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeScheduledChatMessages(params: {
  chatId: string;
  role: 'passenger' | 'driver';
  uid: string;
  cb: (messages: ScheduledTripMessage[]) => void;
}): () => void {
  const path = 'scheduledTripMessages';
  const roleField = params.role === 'driver' ? 'driverId' : 'passengerId';
  const q = query(
    collection(db, 'scheduledTripMessages'),
    where('chatId', '==', params.chatId),
    where(roleField, '==', params.uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((docSnap) => mapScheduledMessageDoc(docSnap.data()))
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      params.cb(items);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        params.cb([]);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function createScheduledTrip(params: {
  driverId: string;
  driverName: string;
  driverPhotoURL?: string;
  driverRating?: number;
  vehicleType: VehicleCategory;
  vehicleInfo?: RideVehicleInfo;
  originCity: string;
  destinationCity: string;
  departureDate: string;
  departureTime: string;
  departureLocation: string;
  pricePerSeat: number;
  totalSeats: number;
  description?: string;
  additionalInfo?: string;
  existingDriverTrips: ScheduledTrip[];
}): Promise<ScheduledTrip> {
  const validation = validateScheduledTripInput({
    driverId: params.driverId,
    existingDriverTrips: params.existingDriverTrips,
    originCity: params.originCity,
    destinationCity: params.destinationCity,
    departureDate: params.departureDate,
    departureTime: params.departureTime,
    totalSeats: params.totalSeats,
    pricePerSeat: params.pricePerSeat,
    departureLocation: params.departureLocation,
    vehicleType: params.vehicleType,
  });

  if (!validation.valid || !validation.departureTimestamp) {
    throw new Error(validation.error || 'Dados inválidos para criar viagem agendada.');
  }

  const tripId = generateSafeId('sch');
  const path = `scheduledTrips/${tripId}`;
  const vehicleInfo = sanitizeVehicleInfo(params.vehicleInfo);
  const nowIso = new Date().toISOString();
  const ttlMs = computeTripExpirationHistoryMs(validation.departureTimestamp);

  try {
    await setDoc(doc(db, 'scheduledTrips', tripId), {
      id: tripId,
      driverId: params.driverId,
      driverName: params.driverName.trim().slice(0, 100),
      ...(params.driverPhotoURL ? { driverPhotoURL: params.driverPhotoURL.slice(0, 500) } : {}),
      ...(typeof params.driverRating === 'number' ? { driverRating: params.driverRating } : {}),
      vehicleType: params.vehicleType,
      ...(vehicleInfo ? { vehicleInfo } : {}),
      originCity: params.originCity.trim().slice(0, 120),
      destinationCity: params.destinationCity.trim().slice(0, 120),
      departureDate: params.departureDate.trim(),
      departureTime: params.departureTime.trim(),
      departureTimestamp: validation.departureTimestamp,
      departureAt: Timestamp.fromMillis(validation.departureTimestamp),
      departureLocation: params.departureLocation.trim().slice(0, 240),
      pricePerSeat: Number(params.pricePerSeat),
      totalSeats: params.totalSeats,
      availableSeats: params.totalSeats,
      ...(params.description?.trim() ? { description: params.description.trim().slice(0, 500) } : {}),
      ...(params.additionalInfo?.trim() ? { additionalInfo: params.additionalInfo.trim().slice(0, 500) } : {}),
      status: 'available',
      ttlDeleteAt: Timestamp.fromMillis(ttlMs),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    id: tripId,
    driverId: params.driverId,
    driverName: params.driverName.trim(),
    driverPhotoURL: params.driverPhotoURL,
    driverRating: params.driverRating,
    vehicleType: params.vehicleType,
    vehicleInfo,
    originCity: params.originCity.trim(),
    destinationCity: params.destinationCity.trim(),
    departureDate: params.departureDate.trim(),
    departureTime: params.departureTime.trim(),
    departureTimestamp: validation.departureTimestamp,
    departureLocation: params.departureLocation.trim(),
    pricePerSeat: Number(params.pricePerSeat),
    totalSeats: params.totalSeats,
    availableSeats: params.totalSeats,
    description: params.description?.trim() || undefined,
    additionalInfo: params.additionalInfo?.trim() || undefined,
    status: 'available',
    ttlDeleteAt: new Date(ttlMs).toISOString(),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function updateScheduledTrip(params: {
  tripId: string;
  driverId: string;
  originCity: string;
  destinationCity: string;
  departureDate: string;
  departureTime: string;
  departureLocation: string;
  pricePerSeat: number;
  totalSeats: number;
  vehicleType: VehicleCategory;
  description?: string;
  additionalInfo?: string;
}): Promise<void> {
  const tripRef = doc(db, 'scheduledTrips', params.tripId);
  const path = `scheduledTrips/${params.tripId}`;

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(tripRef);
      if (!snap.exists()) {
        throw new Error('Viagem agendada não encontrada.');
      }
      const existing = mapScheduledTripDoc(snap.data());
      if (existing.driverId !== params.driverId) {
        throw new Error('Apenas o motorista responsável pode editar esta viagem.');
      }
      const bookedSeats = Math.max(0, existing.totalSeats - existing.availableSeats);

      const validation = validateScheduledTripInput({
        driverId: params.driverId,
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
        vehicleType: params.vehicleType,
      });

      if (!validation.valid || !validation.departureTimestamp) {
        throw new Error(validation.error || 'Dados inválidos para atualizar a viagem.');
      }

      const nextAvailable = params.totalSeats - bookedSeats;
      const nextStatus: ScheduledTripStatus =
        nextAvailable === 0
          ? 'full'
          : nextAvailable < params.totalSeats
            ? 'partially_reserved'
            : 'available';

      tx.update(tripRef, {
        originCity: params.originCity.trim().slice(0, 120),
        destinationCity: params.destinationCity.trim().slice(0, 120),
        departureDate: params.departureDate.trim(),
        departureTime: params.departureTime.trim(),
        departureTimestamp: validation.departureTimestamp,
        departureAt: Timestamp.fromMillis(validation.departureTimestamp),
        departureLocation: params.departureLocation.trim().slice(0, 240),
        pricePerSeat: Number(params.pricePerSeat),
        totalSeats: params.totalSeats,
        availableSeats: nextAvailable,
        status: nextStatus,
        description: params.description?.trim() ? params.description.trim().slice(0, 500) : null,
        additionalInfo: params.additionalInfo?.trim() ? params.additionalInfo.trim().slice(0, 500) : null,
        ttlDeleteAt: Timestamp.fromMillis(computeTripExpirationHistoryMs(validation.departureTimestamp)),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && !isPermissionDeniedError(error)) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function startScheduledTrip(tripId: string): Promise<void> {
  const path = `scheduledTrips/${tripId}`;
  try {
    await updateDoc(doc(db, 'scheduledTrips', tripId), {
      status: 'in_progress',
      startedAt: serverTimestamp(),
      ttlDeleteAt: null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    logScheduledFirestoreError({
      action: 'start_trip',
      stage: 'update_trip_in_progress',
      path,
      error,
      tripId,
    });
    throw createScheduledDiagnosticError({
      error,
      action: 'start_trip',
      stage: 'update_trip_in_progress',
      path,
    });
  }
}

export async function completeScheduledTrip(params: {
  tripId: string;
  driverId: string;
}): Promise<{ affectedBookings: ScheduledTripBooking[] }> {
  const activeUid = auth.currentUser?.uid;
  const tripRef = doc(db, 'scheduledTrips', params.tripId);
  let stage = 'auth_check';
  let failingPath = `scheduledTrips/${params.tripId}`;

  if (!activeUid) {
    const err = new Error('unauthenticated');
    logScheduledFirestoreError({
      action: 'complete_trip',
      stage,
      path: failingPath,
      error: err,
      tripId: params.tripId,
      driverId: params.driverId,
    });
    throw createScheduledDiagnosticError({
      error: err,
      action: 'complete_trip',
      stage,
      path: failingPath,
      userMessageOverride: 'Sua sessão expirou. Faça login novamente para encerrar esta viagem.',
    });
  }

  if (activeUid !== params.driverId) {
    const err = new Error('auth-uid-mismatch');
    logScheduledFirestoreError({
      action: 'complete_trip',
      stage,
      path: failingPath,
      error: err,
      tripId: params.tripId,
      driverId: params.driverId,
    });
    throw createScheduledDiagnosticError({
      error: err,
      action: 'complete_trip',
      stage,
      path: failingPath,
      userMessageOverride: 'Apenas o motorista responsável autenticado pode encerrar esta viagem.',
    });
  }

  try {
    stage = 'get_trip';
    const tripSnap = await getDoc(tripRef);
    if (!tripSnap.exists()) {
      throw new Error('Viagem agendada não encontrada.');
    }
    const existingTrip = mapScheduledTripDoc(tripSnap.data());
    if (existingTrip.driverId !== activeUid) {
      throw new Error('Apenas o motorista responsável pode encerrar esta viagem.');
    }
    if (existingTrip.status === 'cancelled' || existingTrip.status === 'expired') {
      throw new Error('Esta viagem já foi cancelada ou expirou.');
    }

    stage = 'list_bookings_and_chats';
    failingPath = `scheduledTripBookings & scheduledTripChats (driverId=${activeUid})`;
    const [bookingsSnap, chatsSnap] = await Promise.all([
      getDocs(query(collection(db, 'scheduledTripBookings'), where('driverId', '==', activeUid))),
      getDocs(query(collection(db, 'scheduledTripChats'), where('driverId', '==', activeUid))),
    ]);

    const tripBookings = bookingsSnap.docs.filter((d) => String(d.data().tripId) === params.tripId);
    const tripChats = chatsSnap.docs.filter((d) => String(d.data().tripId) === params.tripId);
    const historyExpiresAt = Timestamp.fromMillis(Date.now() + SCHEDULED_HISTORY_RETENTION_MS);

    const affectedBookings: ScheduledTripBooking[] = [];
    const confirmedDocs = tripBookings.filter(
      (docSnap) => mapScheduledBookingDoc(docSnap.data()).status === 'confirmed'
    );
    const phase1Batch = writeBatch(db);
    let phase1Ops = 0;

    if (existingTrip.status !== 'completed') {
      phase1Batch.update(tripRef, {
        status: 'completed',
        completedAt: serverTimestamp(),
        historyExpiresAt,
        ttlDeleteAt: historyExpiresAt,
        updatedAt: serverTimestamp(),
      });
      phase1Ops += 1;
    }

    confirmedDocs.forEach((docSnap) => {
      const b = mapScheduledBookingDoc(docSnap.data());
      affectedBookings.push(b);
      phase1Batch.update(docSnap.ref, {
        status: 'completed',
        ttlDeleteAt: historyExpiresAt,
        updatedAt: serverTimestamp(),
      });
      phase1Ops += 1;
    });

    if (phase1Ops > 0) {
      stage = 'batch_phase1_trip_bookings';
      failingPath = `scheduledTrips/${params.tripId}`;
      await phase1Batch.commit();
    }

    const activeChats = tripChats.filter((docSnap) => mapScheduledChatDoc(docSnap.data()).status === 'active');
    if (activeChats.length > 0) {
      stage = 'batch_phase2_chats';
      failingPath = `scheduledTripChats (tripId=${params.tripId})`;
      for (let i = 0; i < activeChats.length; i += 200) {
        const chatBatch = writeBatch(db);
        activeChats.slice(i, i + 200).forEach((docSnap) => {
          chatBatch.update(docSnap.ref, {
            status: 'closed',
            expiresAt: historyExpiresAt,
            ttlDeleteAt: historyExpiresAt,
            updatedAt: serverTimestamp(),
          });
        });
        await chatBatch.commit();
      }
    }

    return { affectedBookings };
  } catch (error) {
    if (isScheduledDiagnosticError(error)) throw error;
    const code = logScheduledFirestoreError({
      action: 'complete_trip',
      stage,
      path: failingPath,
      error,
      tripId: params.tripId,
      driverId: params.driverId,
    });
    if (!code && error instanceof Error && !isPermissionDeniedError(error)) {
      throw error;
    }
    throw createScheduledDiagnosticError({
      error,
      action: 'complete_trip',
      stage,
      path: failingPath,
    });
  }
}

export async function cancelScheduledTrip(params: {
  tripId: string;
  driverId: string;
  reason: string;
}): Promise<{ affectedBookings: ScheduledTripBooking[] }> {
  const activeUid = auth.currentUser?.uid;
  const tripRef = doc(db, 'scheduledTrips', params.tripId);
  const cleanReason = (params.reason || 'Cancelada pelo motorista').trim().slice(0, 240);
  let stage = 'auth_check';
  let failingPath = `scheduledTrips/${params.tripId}`;

  if (!activeUid) {
    const err = new Error('unauthenticated');
    logScheduledFirestoreError({
      action: 'cancel_trip',
      stage,
      path: failingPath,
      error: err,
      tripId: params.tripId,
      driverId: params.driverId,
    });
    throw createScheduledDiagnosticError({
      error: err,
      action: 'cancel_trip',
      stage,
      path: failingPath,
      userMessageOverride: 'Sua sessão expirou. Faça login novamente para cancelar a viagem.',
    });
  }
  if (activeUid !== params.driverId) {
    const err = new Error('auth-uid-mismatch');
    logScheduledFirestoreError({
      action: 'cancel_trip',
      stage,
      path: failingPath,
      error: err,
      tripId: params.tripId,
      driverId: params.driverId,
    });
    throw createScheduledDiagnosticError({
      error: err,
      action: 'cancel_trip',
      stage,
      path: failingPath,
      userMessageOverride: 'Apenas o motorista responsável autenticado pode cancelar esta viagem.',
    });
  }

  try {
    stage = 'get_trip';
    failingPath = `scheduledTrips/${params.tripId}`;
    const tripSnap = await getDoc(tripRef);
    if (!tripSnap.exists()) {
      throw new Error('Esta viagem agendada não foi encontrada ou já foi removida.');
    }
    const existingTrip = mapScheduledTripDoc(tripSnap.data());
    if (existingTrip.driverId !== activeUid) {
      const err = new Error('permission-denied');
      logScheduledFirestoreError({
        action: 'cancel_trip',
        stage: 'verify_trip_driver',
        path: failingPath,
        error: err,
        tripId: params.tripId,
        driverId: existingTrip.driverId,
      });
      throw createScheduledDiagnosticError({
        error: err,
        action: 'cancel_trip',
        stage: 'verify_trip_driver',
        path: failingPath,
        userMessageOverride: 'Apenas o motorista responsável pode cancelar esta viagem.',
      });
    }
    if (existingTrip.status === 'completed' || existingTrip.status === 'expired') {
      throw new Error('Esta viagem já foi encerrada ou expirou e não pode mais ser cancelada.');
    }

    stage = 'list_bookings_and_chats';
    failingPath = `scheduledTripBookings & scheduledTripChats (driverId=${activeUid})`;
    const [bookingsSnap, chatsSnap] = await Promise.all([
      getDocs(query(collection(db, 'scheduledTripBookings'), where('driverId', '==', activeUid))),
      getDocs(query(collection(db, 'scheduledTripChats'), where('driverId', '==', activeUid))),
    ]);

    const tripBookings = bookingsSnap.docs.filter((d) => String(d.data().tripId) === params.tripId);
    const tripChats = chatsSnap.docs.filter((d) => String(d.data().tripId) === params.tripId);
    const historyExpiresAt = Timestamp.fromMillis(Date.now() + SCHEDULED_HISTORY_RETENTION_MS);

    const affectedBookings: ScheduledTripBooking[] = [];
    const confirmedDocs = tripBookings.filter(
      (docSnap) => mapScheduledBookingDoc(docSnap.data()).status === 'confirmed'
    );

    // Phase 1: Atomically cancel trip (if not already cancelled) and ALL remaining confirmed bookings
    if (existingTrip.status !== 'cancelled' || confirmedDocs.length > 0) {
      stage = 'batch_phase1_trip_bookings';
      failingPath =
        confirmedDocs.length > 0
          ? `scheduledTrips/${params.tripId} (+${confirmedDocs.length} reservas)`
          : `scheduledTrips/${params.tripId}`;
      const phase1Batch = writeBatch(db);

      if (existingTrip.status !== 'cancelled') {
        phase1Batch.update(tripRef, {
          status: 'cancelled',
          cancelReason: cleanReason,
          cancelledAt: serverTimestamp(),
          historyExpiresAt,
          ttlDeleteAt: historyExpiresAt,
          updatedAt: serverTimestamp(),
        });
      }

      confirmedDocs.forEach((docSnap) => {
        const b = mapScheduledBookingDoc(docSnap.data());
        affectedBookings.push(b);
        phase1Batch.update(docSnap.ref, {
          status: 'cancelled',
          cancelReason: cleanReason,
          cancelledBy: 'driver',
          cancelledAt: serverTimestamp(),
          ttlDeleteAt: historyExpiresAt,
          updatedAt: serverTimestamp(),
        });
      });

      await phase1Batch.commit();
    }

    // Phase 2: Close active private 1-on-1 chats cleanly (chunked batch)
    const activeChats = tripChats.filter((docSnap) => mapScheduledChatDoc(docSnap.data()).status === 'active');
    if (activeChats.length > 0) {
      stage = 'batch_phase2_chats';
      failingPath = `scheduledTripChats/${activeChats[0].id}`;
      for (let i = 0; i < activeChats.length; i += 200) {
        const chatBatch = writeBatch(db);
        activeChats.slice(i, i + 200).forEach((docSnap) => {
          chatBatch.update(docSnap.ref, {
            status: 'closed',
            expiresAt: historyExpiresAt,
            ttlDeleteAt: historyExpiresAt,
            updatedAt: serverTimestamp(),
          });
        });
        await chatBatch.commit();
      }
    }

    return { affectedBookings };
  } catch (error) {
    if (isScheduledDiagnosticError(error)) throw error;
    const code = logScheduledFirestoreError({
      action: 'cancel_trip',
      stage,
      path: failingPath,
      error,
      tripId: params.tripId,
      driverId: params.driverId,
    });
    if (!code && error instanceof Error && !isPermissionDeniedError(error)) {
      throw error;
    }
    throw createScheduledDiagnosticError({
      error,
      action: 'cancel_trip',
      stage,
      path: failingPath,
    });
  }
}

export async function expirePastScheduledTrip(
  tripOrId: string | Pick<ScheduledTrip, 'id' | 'driverId' | 'departureTimestamp'>,
  options?: { isAdmin?: boolean }
): Promise<boolean> {
  const tripId = typeof tripOrId === 'string' ? tripOrId : tripOrId.id;
  try {
    let departureTimestamp =
      typeof tripOrId === 'string' ? undefined : tripOrId.departureTimestamp;
    let driverId = typeof tripOrId === 'string' ? undefined : tripOrId.driverId;

    if (!Number.isFinite(departureTimestamp) || !driverId) {
      const snap = await getDoc(doc(db, 'scheduledTrips', tripId));
      if (!snap.exists()) return false;
      const mapped = mapScheduledTripDoc(snap.data());
      departureTimestamp = mapped.departureTimestamp;
      driverId = mapped.driverId;
    }

    const expirationMs = computeTripExpirationHistoryMs(departureTimestamp);
    const historyExpiresAt = Timestamp.fromMillis(expirationMs);

    await updateDoc(doc(db, 'scheduledTrips', tripId), {
      status: 'expired',
      historyExpiresAt,
      ttlDeleteAt: historyExpiresAt,
      updatedAt: serverTimestamp(),
    });

    const activeUid = auth.currentUser?.uid;
    if (activeUid && (activeUid === driverId || options?.isAdmin)) {
      const chatsQuery = options?.isAdmin
        ? query(collection(db, 'scheduledTripChats'), where('tripId', '==', tripId))
        : query(collection(db, 'scheduledTripChats'), where('driverId', '==', driverId));
      const chatsSnap = await getDocs(chatsQuery);
      const activeTripChats = chatsSnap.docs.filter((d) => {
        const data = d.data();
        return String(data.tripId) === tripId && data.status === 'active';
      });
      for (let i = 0; i < activeTripChats.length; i += 200) {
        const chatBatch = writeBatch(db);
        activeTripChats.slice(i, i + 200).forEach((d) => {
          chatBatch.update(d.ref, {
            status: 'closed',
            expiresAt: historyExpiresAt,
            ttlDeleteAt: historyExpiresAt,
            updatedAt: serverTimestamp(),
          });
        });
        await chatBatch.commit();
      }
    }

    return true;
  } catch (error) {
    console.warn('[PiraMobi Scheduled Expire Warning]', { tripId, error });
    return false;
  }
}

async function commitDeleteDocRefsInBatches(refs: DocumentReference[]): Promise<void> {
  for (let i = 0; i < refs.length; i += 350) {
    const batch = writeBatch(db);
    refs.slice(i, i + 350).forEach((ref) => batch.delete(ref));
    await batch.commit();
  }
}

/**
 * Permanently deletes scheduled trips (and their linked bookings, chats, and messages)
 * belonging to the authenticated driver once 24 hours have passed after expiration or cancellation.
 * Never deletes future, active, or <24h trips, and never touches on-demand `rides`.
 */
export async function purgeExpiredScheduledTripsForDriver(params: {
  driverId: string;
  trips: ScheduledTrip[];
  bookings: ScheduledTripBooking[];
  chats: ScheduledTripChat[];
  nowMs?: number;
}): Promise<string[]> {
  const activeUid = auth.currentUser?.uid;
  if (!activeUid || activeUid !== params.driverId) return [];

  const nowMs = params.nowMs ?? Date.now();
  const driverTrips = params.trips.filter((t) => t.driverId === params.driverId);
  if (driverTrips.length === 0 && params.chats.every((c) => c.driverId !== params.driverId)) {
    return [];
  }

  const partition = partitionScheduledDataFor24hCleanup({
    trips: driverTrips,
    bookings: params.bookings.filter((b) => b.driverId === params.driverId),
    chats: params.chats.filter((c) => c.driverId === params.driverId),
    messages: [],
    nowMs,
  });

  if (partition.tripsToDelete.length === 0 && partition.chatsToDelete.length === 0) {
    return [];
  }

  const deletedTripIds = new Set(partition.tripsToDelete.map((t) => t.id));
  const deletedChatIds = new Set(partition.chatsToDelete.map((c) => c.id));

  try {
    // Query fresh server children owned by driverId so no orphaned messages or bookings survive
    const [bookingsSnap, chatsSnap, messagesSnap] = await Promise.all([
      getDocs(query(collection(db, 'scheduledTripBookings'), where('driverId', '==', params.driverId))),
      getDocs(query(collection(db, 'scheduledTripChats'), where('driverId', '==', params.driverId))),
      getDocs(query(collection(db, 'scheduledTripMessages'), where('driverId', '==', params.driverId))),
    ]);

    const messageRefs = messagesSnap.docs
      .filter((d) => {
        const data = d.data();
        return deletedTripIds.has(String(data.tripId)) || deletedChatIds.has(String(data.chatId));
      })
      .map((d) => d.ref);

    const chatRefs = chatsSnap.docs
      .filter((d) => deletedTripIds.has(String(d.data().tripId)) || deletedChatIds.has(d.id))
      .map((d) => d.ref);

    const bookingRefs = bookingsSnap.docs
      .filter((d) => deletedTripIds.has(String(d.data().tripId)))
      .map((d) => d.ref);

    const tripRefs = partition.tripsToDelete.map((t) => doc(db, 'scheduledTrips', t.id));

    await commitDeleteDocRefsInBatches(messageRefs);
    await commitDeleteDocRefsInBatches(chatRefs);
    await commitDeleteDocRefsInBatches(bookingRefs);
    await commitDeleteDocRefsInBatches(tripRefs);

    return Array.from(deletedTripIds);
  } catch (error) {
    console.warn('[PiraMobi Scheduled Purge Warning]', {
      driverId: params.driverId,
      tripIds: Array.from(deletedTripIds),
      error,
    });
    return [];
  }
}

/**
 * Verified administrator sweep: removes any scheduled trips >24h past expiration/cancellation
 * across ALL drivers (along with linked bookings, chats, and messages) even if that driver
 * has not reopened the app yet.
 */
export async function purgeExpiredScheduledTripsForAdmin(params: {
  trips: ScheduledTrip[];
  nowMs?: number;
}): Promise<string[]> {
  if (!auth.currentUser?.uid) return [];
  const nowMs = params.nowMs ?? Date.now();
  const partition = partitionScheduledDataFor24hCleanup({
    trips: params.trips,
    bookings: [],
    chats: [],
    messages: [],
    nowMs,
  });

  if (partition.tripsToDelete.length === 0) {
    return [];
  }

  const deletedTripIds: string[] = [];
  for (const trip of partition.tripsToDelete) {
    try {
      const [bookingsSnap, chatsSnap, messagesSnap] = await Promise.all([
        getDocs(query(collection(db, 'scheduledTripBookings'), where('tripId', '==', trip.id))),
        getDocs(query(collection(db, 'scheduledTripChats'), where('tripId', '==', trip.id))),
        getDocs(query(collection(db, 'scheduledTripMessages'), where('tripId', '==', trip.id))),
      ]);

      await commitDeleteDocRefsInBatches(messagesSnap.docs.map((d) => d.ref));
      await commitDeleteDocRefsInBatches(chatsSnap.docs.map((d) => d.ref));
      await commitDeleteDocRefsInBatches(bookingsSnap.docs.map((d) => d.ref));
      await commitDeleteDocRefsInBatches([doc(db, 'scheduledTrips', trip.id)]);
      deletedTripIds.push(trip.id);
    } catch (error) {
      console.warn('[PiraMobi Admin Scheduled Purge Warning]', { tripId: trip.id, error });
    }
  }

  return deletedTripIds;
}

export async function bookScheduledTripSeatAtomic(params: {
  tripId: string;
  passengerId: string;
  passengerName: string;
  passengerPhone?: string;
  passengerPhotoURL?: string;
  pickupAddress: string;
  pickupReference?: string;
  pickupNotes?: string;
}): Promise<{ bookingId: string; chatId: string; trip: ScheduledTrip }> {
  const activeUid = auth.currentUser?.uid;
  const bookingId = getScheduledBookingId(params.tripId, params.passengerId);
  const chatId = getScheduledChatId(params.tripId, params.passengerId);
  const tripRef = doc(db, 'scheduledTrips', params.tripId);
  const bookingRef = doc(db, 'scheduledTripBookings', bookingId);
  const chatRef = doc(db, 'scheduledTripChats', chatId);
  let stage = 'auth_check';
  let failingPath = `scheduledTripBookings/${bookingId}`;

  if (!activeUid || activeUid !== params.passengerId) {
    const err = new Error(activeUid ? 'auth-uid-mismatch' : 'unauthenticated');
    logScheduledFirestoreError({
      action: 'reserve',
      stage,
      path: failingPath,
      error: err,
      tripId: params.tripId,
      bookingId,
      chatId,
      passengerId: params.passengerId,
    });
    throw createScheduledDiagnosticError({
      error: err,
      action: 'reserve',
      stage,
      path: failingPath,
      userMessageOverride: !activeUid
        ? 'Sua sessão expirou. Faça login novamente para reservar uma vaga.'
        : 'Sessão de passageiro divergente. Atualize a página e tente novamente.',
    });
  }

  try {
    let resolvedTrip!: ScheduledTrip;
    await runTransaction(db, async (tx) => {
      stage = 'tx_get';
      failingPath = `scheduledTrips/${params.tripId}`;
      const [tripSnap, bookingSnap, chatSnap] = await Promise.all([
        tx.get(tripRef),
        tx.get(bookingRef),
        tx.get(chatRef),
      ]);

      if (!tripSnap.exists()) {
        throw new Error('Viagem agendada não encontrada.');
      }

      const trip = mapScheduledTripDoc(tripSnap.data());
      resolvedTrip = trip;
      const existingBooking = bookingSnap.exists()
        ? mapScheduledBookingDoc(bookingSnap.data())
        : null;

      stage = 'tx_validate';
      const check = validateBookingEligibility({
        trip,
        callerUid: activeUid,
        existingBooking,
        pickupAddress: params.pickupAddress,
      });

      if (!check.allowed) {
        throw new Error(check.reason || 'Não foi possível confirmar sua reserva.');
      }

      const deltaRes = computeTripStateAfterSeatDelta(trip, -1);
      if (!deltaRes.valid) {
        throw new Error('Não há mais vagas disponíveis nesta viagem.');
      }

      const cleanName = params.passengerName.trim().slice(0, 100);
      const cleanPhone = params.passengerPhone?.trim().slice(0, 25) || null;
      const cleanPhoto = params.passengerPhotoURL?.trim().slice(0, 500) || null;
      const cleanPickup = params.pickupAddress.trim().slice(0, 240);
      const cleanRef = params.pickupReference?.trim().slice(0, 180) || null;
      const cleanNotes = params.pickupNotes?.trim().slice(0, 300) || null;
      const safeVehicleInfo = sanitizeVehicleInfo(trip.vehicleInfo) || null;
      const tripTtlAt = Timestamp.fromMillis(
        computeTripExpirationHistoryMs(trip.departureTimestamp)
      );

      stage = 'tx_update_trip';
      failingPath = `scheduledTrips/${params.tripId}`;
      tx.update(tripRef, {
        availableSeats: deltaRes.nextAvailableSeats,
        status: deltaRes.nextStatus,
        updatedAt: serverTimestamp(),
      });

      stage = 'tx_write_booking';
      failingPath = `scheduledTripBookings/${bookingId}`;
      if (bookingSnap.exists()) {
        tx.update(bookingRef, {
          status: 'confirmed',
          pickupAddress: cleanPickup,
          pickupReference: cleanRef,
          pickupNotes: cleanNotes,
          passengerName: cleanName,
          passengerPhone: cleanPhone,
          passengerPhotoURL: cleanPhoto,
          pricePerSeat: trip.pricePerSeat,
          tripOriginCity: trip.originCity,
          tripDestinationCity: trip.destinationCity,
          tripDepartureDate: trip.departureDate,
          tripDepartureTime: trip.departureTime,
          tripDepartureTimestamp: trip.departureTimestamp,
          tripDepartureLocation: trip.departureLocation,
          driverName: trip.driverName,
          driverPhotoURL: trip.driverPhotoURL || null,
          driverRating: typeof trip.driverRating === 'number' ? trip.driverRating : null,
          vehicleInfo: safeVehicleInfo,
          cancelReason: null,
          cancelledBy: null,
          cancelledAt: null,
          ttlDeleteAt: tripTtlAt,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(bookingRef, {
          id: bookingId,
          tripId: trip.id,
          driverId: trip.driverId,
          passengerId: activeUid,
          passengerName: cleanName,
          ...(cleanPhoto ? { passengerPhotoURL: cleanPhoto } : {}),
          ...(cleanPhone ? { passengerPhone: cleanPhone } : {}),
          pickupAddress: cleanPickup,
          ...(cleanRef ? { pickupReference: cleanRef } : {}),
          ...(cleanNotes ? { pickupNotes: cleanNotes } : {}),
          seatsReserved: 1,
          pricePerSeat: trip.pricePerSeat,
          tripOriginCity: trip.originCity,
          tripDestinationCity: trip.destinationCity,
          tripDepartureDate: trip.departureDate,
          tripDepartureTime: trip.departureTime,
          tripDepartureTimestamp: trip.departureTimestamp,
          tripDepartureLocation: trip.departureLocation,
          driverName: trip.driverName,
          ...(trip.driverPhotoURL ? { driverPhotoURL: trip.driverPhotoURL } : {}),
          ...(typeof trip.driverRating === 'number' ? { driverRating: trip.driverRating } : {}),
          ...(safeVehicleInfo ? { vehicleInfo: safeVehicleInfo } : {}),
          status: 'confirmed',
          ttlDeleteAt: tripTtlAt,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      stage = 'tx_write_chat';
      failingPath = `scheduledTripChats/${chatId}`;
      if (chatSnap.exists()) {
        tx.update(chatRef, {
          status: 'active',
          expiresAt: null,
          ttlDeleteAt: tripTtlAt,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(chatRef, {
          id: chatId,
          tripId: trip.id,
          bookingId,
          driverId: trip.driverId,
          driverName: trip.driverName,
          passengerId: activeUid,
          passengerName: cleanName,
          tripOriginCity: trip.originCity,
          tripDestinationCity: trip.destinationCity,
          tripDepartureDate: trip.departureDate,
          tripDepartureTime: trip.departureTime,
          status: 'active',
          unreadByDriver: 0,
          unreadByPassenger: 0,
          ttlDeleteAt: tripTtlAt,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      stage = 'tx_commit';
      failingPath = `scheduledTrips/${params.tripId} + scheduledTripBookings/${bookingId}`;
    });

    return { bookingId, chatId, trip: resolvedTrip };
  } catch (error) {
    if (isScheduledDiagnosticError(error)) throw error;
    const code = logScheduledFirestoreError({
      action: 'reserve',
      stage,
      path: failingPath,
      error,
      tripId: params.tripId,
      bookingId,
      chatId,
      passengerId: params.passengerId,
    });
    if (!code && error instanceof Error && !isPermissionDeniedError(error)) {
      throw error;
    }
    throw createScheduledDiagnosticError({
      error,
      action: 'reserve',
      stage,
      path: failingPath,
    });
  }
}

export async function cancelScheduledTripBookingAtomic(params: {
  bookingId: string;
  tripId: string;
  passengerId: string;
  reason: string;
}): Promise<{ trip: ScheduledTrip }> {
  const activeUid = auth.currentUser?.uid;
  const canonicalBookingId = getScheduledBookingId(params.tripId, params.passengerId);
  const chatId = getScheduledChatId(params.tripId, params.passengerId);
  const tripRef = doc(db, 'scheduledTrips', params.tripId);
  const bookingRef = doc(db, 'scheduledTripBookings', canonicalBookingId);
  const chatRef = doc(db, 'scheduledTripChats', chatId);
  const cleanReason = (params.reason || 'Cancelada pelo passageiro').trim().slice(0, 240);
  let stage = 'auth_check';
  let failingPath = `scheduledTripBookings/${params.bookingId}`;

  if (!activeUid) {
    const err = new Error('unauthenticated');
    logScheduledFirestoreError({
      action: 'cancel_booking',
      stage,
      path: failingPath,
      error: err,
      tripId: params.tripId,
      bookingId: params.bookingId,
      chatId,
      passengerId: params.passengerId,
    });
    throw createScheduledDiagnosticError({
      error: err,
      action: 'cancel_booking',
      stage,
      path: failingPath,
      userMessageOverride: 'Sua sessão expirou. Faça login novamente para cancelar a reserva.',
    });
  }
  if (activeUid !== params.passengerId) {
    const err = new Error('auth-uid-mismatch');
    logScheduledFirestoreError({
      action: 'cancel_booking',
      stage,
      path: failingPath,
      error: err,
      tripId: params.tripId,
      bookingId: params.bookingId,
      chatId,
      passengerId: params.passengerId,
    });
    throw createScheduledDiagnosticError({
      error: err,
      action: 'cancel_booking',
      stage,
      path: failingPath,
      userMessageOverride: 'Apenas o passageiro titular autenticado pode cancelar esta reserva.',
    });
  }

  if (params.bookingId !== canonicalBookingId) {
    const err = new Error('booking-id-mismatch');
    stage = 'validate_booking_id';
    logScheduledFirestoreError({
      action: 'cancel_booking',
      stage,
      path: failingPath,
      error: err,
      tripId: params.tripId,
      bookingId: params.bookingId,
      chatId,
      passengerId: params.passengerId,
    });
    throw createScheduledDiagnosticError({
      error: err,
      action: 'cancel_booking',
      stage,
      path: failingPath,
      userMessageOverride: 'Apenas o passageiro titular pode cancelar esta reserva.',
    });
  }

  try {
    let resolvedTrip!: ScheduledTrip;
    await runTransaction(db, async (tx) => {
      stage = 'tx_get';
      failingPath = `scheduledTrips/${params.tripId} & scheduledTripBookings/${canonicalBookingId}`;
      const [tripSnap, bookingSnap, chatSnap] = await Promise.all([
        tx.get(tripRef),
        tx.get(bookingRef),
        tx.get(chatRef),
      ]);

      stage = 'tx_validate';
      if (!tripSnap.exists() || !bookingSnap.exists()) {
        failingPath = !bookingSnap.exists()
          ? `scheduledTripBookings/${canonicalBookingId}`
          : `scheduledTrips/${params.tripId}`;
        throw new Error('Reserva ou viagem não encontrada.');
      }

      const trip = mapScheduledTripDoc(tripSnap.data());
      resolvedTrip = trip;
      const booking = mapScheduledBookingDoc(bookingSnap.data());

      const check = canPassengerCancelBooking(booking, trip, activeUid);
      if (!check.allowed) {
        throw new Error(check.reason || 'Não foi possível cancelar esta reserva.');
      }

      const deltaRes = computeTripStateAfterSeatDelta(trip, 1);
      if (!deltaRes.valid) {
        throw new Error('Não foi possível atualizar a disponibilidade de vagas.');
      }

      stage = 'tx_update_trip';
      failingPath = `scheduledTrips/${params.tripId}`;
      tx.update(tripRef, {
        availableSeats: deltaRes.nextAvailableSeats,
        status: deltaRes.nextStatus,
        updatedAt: serverTimestamp(),
      });

      const cancelRetentionAt = Timestamp.fromMillis(Date.now() + SCHEDULED_HISTORY_RETENTION_MS);

      stage = 'tx_update_booking';
      failingPath = `scheduledTripBookings/${canonicalBookingId}`;
      tx.update(bookingRef, {
        status: 'cancelled',
        cancelReason: cleanReason,
        cancelledBy: 'passenger',
        cancelledAt: serverTimestamp(),
        ttlDeleteAt: cancelRetentionAt,
        updatedAt: serverTimestamp(),
      });

      if (chatSnap.exists() && mapScheduledChatDoc(chatSnap.data()).status !== 'closed') {
        stage = 'tx_update_chat';
        failingPath = `scheduledTripChats/${chatId}`;
        tx.update(chatRef, {
          status: 'closed',
          expiresAt: cancelRetentionAt,
          ttlDeleteAt: cancelRetentionAt,
          updatedAt: serverTimestamp(),
        });
      }

      stage = 'tx_commit';
      failingPath = `scheduledTrips/${params.tripId} + scheduledTripBookings/${canonicalBookingId}`;
    });

    return { trip: resolvedTrip };
  } catch (error) {
    if (isScheduledDiagnosticError(error)) throw error;
    const code = logScheduledFirestoreError({
      action: 'cancel_booking',
      stage,
      path: failingPath,
      error,
      tripId: params.tripId,
      bookingId: canonicalBookingId,
      chatId,
      passengerId: params.passengerId,
    });

    if (isPermissionDeniedError(error)) {
      // Diagnose exact server state individually so we never lose visibility on which doc/condition failed
      const [latestTripSnap, latestBookingSnap] = await Promise.all([
        getDoc(tripRef).catch(() => null),
        getDoc(bookingRef).catch(() => null),
      ]);

      if (latestBookingSnap && !latestBookingSnap.exists()) {
        throw createScheduledDiagnosticError({
          error,
          action: 'cancel_booking',
          stage: `${stage}:booking_missing`,
          path: `scheduledTripBookings/${canonicalBookingId}`,
          userMessageOverride: 'Esta reserva não foi encontrada no servidor.',
        });
      }
      if (latestTripSnap && !latestTripSnap.exists()) {
        throw createScheduledDiagnosticError({
          error,
          action: 'cancel_booking',
          stage: `${stage}:trip_missing`,
          path: `scheduledTrips/${params.tripId}`,
          userMessageOverride: 'Esta viagem não está mais disponível no servidor.',
        });
      }
      if (latestBookingSnap?.exists() && latestTripSnap?.exists()) {
        const latestTrip = mapScheduledTripDoc(latestTripSnap.data());
        const latestBooking = mapScheduledBookingDoc(latestBookingSnap.data());
        const diag = canPassengerCancelBooking(latestBooking, latestTrip, activeUid);
        if (!diag.allowed && diag.reason) {
          throw new Error(diag.reason);
        }
      }
    }

    if (!code && error instanceof Error && !isPermissionDeniedError(error)) {
      throw error;
    }

    throw createScheduledDiagnosticError({
      error,
      action: 'cancel_booking',
      stage,
      path: failingPath,
    });
  }
}

export async function sendScheduledChatMessage(params: {
  chat: ScheduledTripChat;
  senderId: string;
  senderName: string;
  senderRole: 'passenger' | 'driver';
  text: string;
}): Promise<string> {
  const check = validateChatMessageText(params.text);
  if (!check.valid) {
    throw new Error(check.error || 'Digite uma mensagem válida.');
  }
  if (params.chat.status !== 'active') {
    throw new Error('Esta conversa já foi encerrada.');
  }

  const msgId = generateSafeId('smsg');
  const stage = 'batch_commit_message';
  const failingPath = `scheduledTripMessages/${msgId} + scheduledTripChats/${params.chat.id}`;
  const depMs = parseDepartureDateTimeMs(
    params.chat.tripDepartureDate,
    params.chat.tripDepartureTime
  );
  const msgTtlMs = computeTripExpirationHistoryMs(depMs);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'scheduledTripMessages', msgId), {
      id: msgId,
      chatId: params.chat.id,
      tripId: params.chat.tripId,
      bookingId: params.chat.bookingId,
      driverId: params.chat.driverId,
      passengerId: params.chat.passengerId,
      senderId: params.senderId,
      senderName: params.senderName.trim().slice(0, 100),
      senderRole: params.senderRole,
      text: check.sanitized,
      ttlDeleteAt: Timestamp.fromMillis(msgTtlMs),
      createdAt: serverTimestamp(),
    });

    batch.update(doc(db, 'scheduledTripChats', params.chat.id), {
      lastMessageText: check.sanitized,
      lastMessageAt: serverTimestamp(),
      lastMessageSenderId: params.senderId,
      ...(params.senderRole === 'passenger'
        ? { unreadByDriver: Math.min(9999, (params.chat.unreadByDriver || 0) + 1) }
        : { unreadByPassenger: Math.min(9999, (params.chat.unreadByPassenger || 0) + 1) }),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return msgId;
  } catch (error) {
    const code = logScheduledFirestoreError({
      action: 'chat',
      stage,
      path: failingPath,
      error,
      tripId: params.chat.tripId,
      bookingId: params.chat.bookingId,
      chatId: params.chat.id,
      driverId: params.chat.driverId,
      passengerId: params.chat.passengerId,
    });
    if (!code && error instanceof Error && !isPermissionDeniedError(error)) {
      throw error;
    }
    throw createScheduledDiagnosticError({
      error,
      action: 'chat',
      stage,
      path: failingPath,
    });
  }
}

export async function markScheduledChatRead(
  chatId: string,
  role: 'passenger' | 'driver'
): Promise<void> {
  const path = `scheduledTripChats/${chatId}`;
  try {
    await updateDoc(doc(db, 'scheduledTripChats', chatId), {
      ...(role === 'driver' ? { unreadByDriver: 0 } : { unreadByPassenger: 0 }),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore transient read-sync errors
  }
}
