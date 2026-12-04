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
  computeTripStateAfterSeatDelta,
  formatScheduledActionErrorBR,
  getScheduledBookingId,
  getScheduledChatId,
  partitionScheduledDataFor24hCleanup,
  SCHEDULED_HISTORY_RETENTION_MS,
  validateBookingEligibility,
  validateScheduledTripInput,
} from '../utils/scheduledTrips';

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
  try {
    await updateDoc(doc(db, 'scheduledTrips', tripId), {
      status: 'in_progress',
      startedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    throw new Error(formatScheduledActionErrorBR(error, 'start_trip'));
  }
}

export async function completeScheduledTrip(params: {
  tripId: string;
  driverId: string;
}): Promise<{ affectedBookings: ScheduledTripBooking[] }> {
  const activeUid = auth.currentUser?.uid;
  if (activeUid && activeUid !== params.driverId) {
    throw new Error('Apenas o motorista responsável autenticado pode encerrar esta viagem.');
  }

  const tripRef = doc(db, 'scheduledTrips', params.tripId);
  try {
    const tripSnap = await getDoc(tripRef);
    if (!tripSnap.exists()) {
      throw new Error('Viagem agendada não encontrada.');
    }
    const existingTrip = mapScheduledTripDoc(tripSnap.data());
    if (existingTrip.driverId !== params.driverId) {
      throw new Error('Apenas o motorista responsável pode encerrar esta viagem.');
    }
    if (existingTrip.status === 'cancelled' || existingTrip.status === 'expired') {
      throw new Error('Esta viagem já foi cancelada ou expirou.');
    }

    const [bookingsSnap, chatsSnap] = await Promise.all([
      getDocs(query(collection(db, 'scheduledTripBookings'), where('driverId', '==', params.driverId))),
      getDocs(query(collection(db, 'scheduledTripChats'), where('driverId', '==', params.driverId))),
    ]);

    const tripBookings = bookingsSnap.docs.filter((d) => String(d.data().tripId) === params.tripId);
    const tripChats = chatsSnap.docs.filter((d) => String(d.data().tripId) === params.tripId);
    const historyExpiresAt = Timestamp.fromMillis(Date.now() + SCHEDULED_HISTORY_RETENTION_MS);

    const affectedBookings: ScheduledTripBooking[] = [];
    const phase1Batch = writeBatch(db);
    let phase1Ops = 0;

    if (existingTrip.status !== 'completed') {
      phase1Batch.update(tripRef, {
        status: 'completed',
        completedAt: serverTimestamp(),
        historyExpiresAt,
        updatedAt: serverTimestamp(),
      });
      phase1Ops += 1;

      tripBookings.forEach((docSnap) => {
        const b = mapScheduledBookingDoc(docSnap.data());
        if (b.status === 'confirmed') {
          affectedBookings.push(b);
          phase1Batch.update(docSnap.ref, {
            status: 'completed',
            updatedAt: serverTimestamp(),
          });
          phase1Ops += 1;
        }
      });
    }

    if (phase1Ops > 0) {
      await phase1Batch.commit();
    }

    const activeChats = tripChats.filter((docSnap) => mapScheduledChatDoc(docSnap.data()).status === 'active');
    for (let i = 0; i < activeChats.length; i += 200) {
      const chatBatch = writeBatch(db);
      activeChats.slice(i, i + 200).forEach((docSnap) => {
        chatBatch.update(docSnap.ref, {
          status: 'closed',
          expiresAt: historyExpiresAt,
          updatedAt: serverTimestamp(),
        });
      });
      await chatBatch.commit();
    }

    return { affectedBookings };
  } catch (error) {
    throw new Error(formatScheduledActionErrorBR(error, 'complete_trip'));
  }
}

export async function cancelScheduledTrip(params: {
  tripId: string;
  driverId: string;
  reason: string;
}): Promise<{ affectedBookings: ScheduledTripBooking[] }> {
  const activeUid = auth.currentUser?.uid;
  if (!activeUid) {
    throw new Error('Sua sessão expirou. Faça login novamente para cancelar a viagem.');
  }
  if (activeUid !== params.driverId) {
    throw new Error('Apenas o motorista responsável autenticado pode cancelar esta viagem.');
  }

  const tripRef = doc(db, 'scheduledTrips', params.tripId);
  const cleanReason = (params.reason || 'Cancelada pelo motorista').trim().slice(0, 240);

  try {
    const tripSnap = await getDoc(tripRef);
    if (!tripSnap.exists()) {
      throw new Error('Esta viagem agendada não foi encontrada ou já foi removida.');
    }
    const existingTrip = mapScheduledTripDoc(tripSnap.data());
    if (existingTrip.driverId !== params.driverId) {
      throw new Error('Apenas o motorista responsável pode cancelar esta viagem.');
    }
    if (existingTrip.status === 'completed' || existingTrip.status === 'expired') {
      throw new Error('Esta viagem já foi encerrada ou expirou e não pode mais ser cancelada.');
    }

    const [bookingsSnap, chatsSnap] = await Promise.all([
      getDocs(query(collection(db, 'scheduledTripBookings'), where('driverId', '==', params.driverId))),
      getDocs(query(collection(db, 'scheduledTripChats'), where('driverId', '==', params.driverId))),
    ]);

    const tripBookings = bookingsSnap.docs.filter((d) => String(d.data().tripId) === params.tripId);
    const tripChats = chatsSnap.docs.filter((d) => String(d.data().tripId) === params.tripId);
    const historyExpiresAt = Timestamp.fromMillis(Date.now() + SCHEDULED_HISTORY_RETENTION_MS);

    const affectedBookings: ScheduledTripBooking[] = [];
    const confirmedDocs = tripBookings.filter(
      (docSnap) => mapScheduledBookingDoc(docSnap.data()).status === 'confirmed'
    );

    // Phase 1: Atomically update trip + confirmed bookings together (well below Firestore's 20-doc-access rule cap)
    if (existingTrip.status !== 'cancelled') {
      const phase1Batch = writeBatch(db);
      phase1Batch.update(tripRef, {
        status: 'cancelled',
        cancelReason: cleanReason,
        cancelledAt: serverTimestamp(),
        historyExpiresAt,
        updatedAt: serverTimestamp(),
      });

      confirmedDocs.forEach((docSnap) => {
        const b = mapScheduledBookingDoc(docSnap.data());
        affectedBookings.push(b);
        phase1Batch.update(docSnap.ref, {
          status: 'cancelled',
          cancelReason: cleanReason,
          cancelledBy: 'driver',
          cancelledAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      await phase1Batch.commit();
    }

    // Phase 2: Close active private 1-on-1 chats cleanly (best-effort chunked batch)
    const activeChats = tripChats.filter((docSnap) => mapScheduledChatDoc(docSnap.data()).status === 'active');
    for (let i = 0; i < activeChats.length; i += 200) {
      const chatBatch = writeBatch(db);
      activeChats.slice(i, i + 200).forEach((docSnap) => {
        chatBatch.update(docSnap.ref, {
          status: 'closed',
          expiresAt: historyExpiresAt,
          updatedAt: serverTimestamp(),
        });
      });
      await chatBatch.commit();
    }

    return { affectedBookings };
  } catch (error) {
    throw new Error(formatScheduledActionErrorBR(error, 'cancel_trip'));
  }
}

export async function expirePastScheduledTrip(tripId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'scheduledTrips', tripId), {
      status: 'expired',
      historyExpiresAt: Timestamp.fromMillis(Date.now() + SCHEDULED_HISTORY_RETENTION_MS),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Best-effort automatic expiration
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
  } catch {
    // Non-fatal background retention cleanup; will retry on next cycle
    return [];
  }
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
  const bookingId = getScheduledBookingId(params.tripId, params.passengerId);
  const chatId = getScheduledChatId(params.tripId, params.passengerId);
  const tripRef = doc(db, 'scheduledTrips', params.tripId);
  const bookingRef = doc(db, 'scheduledTripBookings', bookingId);
  const chatRef = doc(db, 'scheduledTripChats', chatId);

  try {
    let resolvedTrip!: ScheduledTrip;
    await runTransaction(db, async (tx) => {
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

      const check = validateBookingEligibility({
        trip,
        callerUid: params.passengerId,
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

      tx.update(tripRef, {
        availableSeats: deltaRes.nextAvailableSeats,
        status: deltaRes.nextStatus,
        updatedAt: serverTimestamp(),
      });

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
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(bookingRef, {
          id: bookingId,
          tripId: trip.id,
          driverId: trip.driverId,
          passengerId: params.passengerId,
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
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (chatSnap.exists()) {
        tx.update(chatRef, {
          status: 'active',
          expiresAt: null,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(chatRef, {
          id: chatId,
          tripId: trip.id,
          bookingId,
          driverId: trip.driverId,
          driverName: trip.driverName,
          passengerId: params.passengerId,
          passengerName: cleanName,
          tripOriginCity: trip.originCity,
          tripDestinationCity: trip.destinationCity,
          tripDepartureDate: trip.departureDate,
          tripDepartureTime: trip.departureTime,
          status: 'active',
          unreadByDriver: 0,
          unreadByPassenger: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });

    return { bookingId, chatId, trip: resolvedTrip };
  } catch (error) {
    throw new Error(formatScheduledActionErrorBR(error, 'reserve'));
  }
}

export async function cancelScheduledTripBookingAtomic(params: {
  bookingId: string;
  tripId: string;
  passengerId: string;
  reason: string;
}): Promise<{ trip: ScheduledTrip }> {
  const activeUid = auth.currentUser?.uid;
  if (!activeUid) {
    throw new Error('Sua sessão expirou. Faça login novamente para cancelar a reserva.');
  }
  if (activeUid !== params.passengerId) {
    throw new Error('Apenas o passageiro titular autenticado pode cancelar esta reserva.');
  }

  const canonicalBookingId = getScheduledBookingId(params.tripId, params.passengerId);
  if (params.bookingId !== canonicalBookingId) {
    throw new Error('Apenas o passageiro titular pode cancelar esta reserva.');
  }

  const chatId = getScheduledChatId(params.tripId, params.passengerId);
  const tripRef = doc(db, 'scheduledTrips', params.tripId);
  const bookingRef = doc(db, 'scheduledTripBookings', canonicalBookingId);
  const chatRef = doc(db, 'scheduledTripChats', chatId);
  const cleanReason = (params.reason || 'Cancelada pelo passageiro').trim().slice(0, 240);

  try {
    let resolvedTrip!: ScheduledTrip;
    await runTransaction(db, async (tx) => {
      const [tripSnap, bookingSnap, chatSnap] = await Promise.all([
        tx.get(tripRef),
        tx.get(bookingRef),
        tx.get(chatRef),
      ]);

      if (!tripSnap.exists() || !bookingSnap.exists()) {
        throw new Error('Reserva ou viagem não encontrada.');
      }

      const trip = mapScheduledTripDoc(tripSnap.data());
      resolvedTrip = trip;
      const booking = mapScheduledBookingDoc(bookingSnap.data());

      const check = canPassengerCancelBooking(booking, trip, params.passengerId);
      if (!check.allowed) {
        throw new Error(check.reason || 'Não foi possível cancelar esta reserva.');
      }

      const deltaRes = computeTripStateAfterSeatDelta(trip, 1);
      if (!deltaRes.valid) {
        throw new Error('Não foi possível atualizar a disponibilidade de vagas.');
      }

      tx.update(tripRef, {
        availableSeats: deltaRes.nextAvailableSeats,
        status: deltaRes.nextStatus,
        updatedAt: serverTimestamp(),
      });

      tx.update(bookingRef, {
        status: 'cancelled',
        cancelReason: cleanReason,
        cancelledBy: 'passenger',
        cancelledAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (chatSnap.exists() && mapScheduledChatDoc(chatSnap.data()).status !== 'closed') {
        tx.update(chatRef, {
          status: 'closed',
          expiresAt: Timestamp.fromMillis(Date.now() + SCHEDULED_HISTORY_RETENTION_MS),
          updatedAt: serverTimestamp(),
        });
      }
    });

    return { trip: resolvedTrip };
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      // Diagnose exact state on server so the user sees a clear business explanation
      try {
        const [latestTripSnap, latestBookingSnap] = await Promise.all([
          getDoc(tripRef),
          getDoc(bookingRef),
        ]);
        if (!latestBookingSnap.exists() || !latestTripSnap.exists()) {
          throw new Error('Esta reserva ou viagem não está mais disponível no servidor.');
        }
        const latestTrip = mapScheduledTripDoc(latestTripSnap.data());
        const latestBooking = mapScheduledBookingDoc(latestBookingSnap.data());
        const diag = canPassengerCancelBooking(latestBooking, latestTrip, params.passengerId);
        if (!diag.allowed && diag.reason) {
          throw new Error(diag.reason);
        }
      } catch (diagErr) {
        if (diagErr instanceof Error && !isPermissionDeniedError(diagErr)) {
          throw diagErr;
        }
      }
    }
    throw new Error(formatScheduledActionErrorBR(error, 'cancel_booking'));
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
    throw new Error(formatScheduledActionErrorBR(error, 'chat'));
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
