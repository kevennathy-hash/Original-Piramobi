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
  BoardingModality,
  RideVehicleInfo,
  ScheduledSeatHistoryEntry,
  ScheduledTicketStatus,
  ScheduledTrip,
  ScheduledTripBooking,
  ScheduledTripChat,
  ScheduledTripMessage,
  ScheduledTripStatus,
  ScheduledTripTicket,
  SeatStatus,
  VehicleCategory,
} from '../types';
import { validateChatMessageText } from '../utils/rideChat';
import { generateSafeId } from '../utils/rideEngine';
import { isPermissionDeniedError } from '../utils/rideResponseActions';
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
} from '../utils/scheduledSeats';
import {
  canPassengerCancelBooking,
  computeTripExpirationHistoryMs,
  computeTripStateAfterSeatDelta,
  createScheduledDiagnosticError,
  deriveScheduledTripStatusFromSeats,
  extractFirebaseErrorCode,
  getScheduledBookingId,
  getScheduledChatId,
  isScheduledDiagnosticError,
  isScheduledTripDepartureReached,
  isScheduledTripReservationsClosed,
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
  const totalSeats = Number(d.totalSeats || 1);
  const availableSeats = Number(d.availableSeats ?? 0);
  const rawBlockedSeatNumbers = Array.isArray(d.blockedSeatNumbers)
    ? d.blockedSeatNumbers.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 1)
    : undefined;
  const rawSeatStatuses =
    d.seatStatuses && typeof d.seatStatuses === 'object'
      ? (d.seatStatuses as Record<string, SeatStatus>)
      : undefined;
  const resolvedSeatStatuses = resolveTripSeatStatuses({
    totalSeats,
    availableSeats,
    seatStatuses: rawSeatStatuses,
    blockedSeatNumbers: rawBlockedSeatNumbers,
  });
  const summary = summarizeSeatStatuses(resolvedSeatStatuses, totalSeats);
  const seatHistory: ScheduledSeatHistoryEntry[] | undefined = Array.isArray(d.seatHistory)
    ? d.seatHistory
        .filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null)
        .map((entry) => ({
          at: String(entry.at || new Date().toISOString()),
          seatNumber: Number(entry.seatNumber || 0),
          action: (entry.action || 'configured') as ScheduledSeatHistoryEntry['action'],
          actorId: String(entry.actorId || ''),
          actorRole: (entry.actorRole || 'driver') as ScheduledSeatHistoryEntry['actorRole'],
          ...(entry.note ? { note: String(entry.note) } : {}),
        }))
    : undefined;

  return {
    id: String(d.id),
    driverId: String(d.driverId),
    driverName: String(d.driverName || 'Motorista'),
    driverPhotoURL: d.driverPhotoURL ? String(d.driverPhotoURL) : undefined,
    driverRating: typeof d.driverRating === 'number' ? d.driverRating : undefined,
    vehicleType: normalizeScheduledVehicleType(d.vehicleType, totalSeats),
    vehicleInfo: d.vehicleInfo ? (d.vehicleInfo as RideVehicleInfo) : undefined,
    originCity: String(d.originCity || ''),
    destinationCity: String(d.destinationCity || ''),
    departureDate: String(d.departureDate || ''),
    departureTime: String(d.departureTime || ''),
    departureTimestamp: Number(d.departureTimestamp || 0),
    departureLocation: String(d.departureLocation || ''),
    pricePerSeat: Number(d.pricePerSeat || 0),
    totalSeats,
    availableSeats,
    seatNumbers: summary.seatNumbers,
    availableSeatNumbers: summary.availableSeatNumbers,
    blockedSeatNumbers: summary.blockedSeatNumbers,
    seatStatuses: resolvedSeatStatuses,
    ...(seatHistory && seatHistory.length > 0 ? { seatHistory } : {}),
    description: d.description ? String(d.description) : undefined,
    additionalInfo: d.additionalInfo ? String(d.additionalInfo) : undefined,
    status: (d.status || 'available') as ScheduledTripStatus,
    ...(d.reservationsClosed === true ? { reservationsClosed: true } : {}),
    bookingsClosedAt: d.bookingsClosedAt ? tsToIso(d.bookingsClosedAt) : undefined,
    autoStartedAt: d.autoStartedAt ? tsToIso(d.autoStartedAt) : undefined,
    autoStartPushSentAt: d.autoStartPushSentAt ? tsToIso(d.autoStartPushSentAt) : undefined,
    cancelReason: d.cancelReason ? String(d.cancelReason) : undefined,
    cancelledAt: d.cancelledAt ? tsToIso(d.cancelledAt) : undefined,
    startedAt: d.startedAt ? tsToIso(d.startedAt) : undefined,
    completedAt: d.completedAt ? tsToIso(d.completedAt) : undefined,
    completedBy: d.completedBy ? String(d.completedBy) : undefined,
    completedByName: d.completedByName ? String(d.completedByName) : undefined,
    createdAt: tsToIso(d.createdAt),
    updatedAt: tsToIso(d.updatedAt),
    historyExpiresAt: d.historyExpiresAt ? tsToIso(d.historyExpiresAt) : undefined,
    ttlDeleteAt: d.ttlDeleteAt ? tsToIso(d.ttlDeleteAt) : undefined,
  };
}

export function mapScheduledBookingDoc(d: DocumentData): ScheduledTripBooking {
  const seatsReserved = Number(d.seatsReserved || 1);
  const pricePerSeat = Number(d.pricePerSeat || 0);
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
    boardingModality:
      d.boardingModality === 'meeting_point'
        ? 'meeting_point'
        : d.boardingModality === 'door_to_door'
          ? 'door_to_door'
          : undefined,
    dropoffLocation: d.dropoffLocation ? String(d.dropoffLocation) : undefined,
    seatsReserved,
    seatNumbers: Array.isArray(d.seatNumbers)
      ? d.seatNumbers.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 1)
      : undefined,
    ticketIds: Array.isArray(d.ticketIds) ? d.ticketIds.map((t) => String(t)) : undefined,
    pricePerSeat,
    totalPrice:
      typeof d.totalPrice === 'number'
        ? d.totalPrice
        : Number((pricePerSeat * seatsReserved).toFixed(2)),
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

export function mapScheduledTicketDoc(d: DocumentData): ScheduledTripTicket {
  return {
    id: String(d.id),
    ticketNumber: String(d.ticketNumber || ''),
    qrToken: String(d.qrToken || ''),
    bookingId: String(d.bookingId || ''),
    tripId: String(d.tripId || ''),
    driverId: String(d.driverId || ''),
    driverName: String(d.driverName || 'Motorista'),
    driverPhotoURL: d.driverPhotoURL ? String(d.driverPhotoURL) : undefined,
    passengerId: String(d.passengerId || ''),
    passengerName: String(d.passengerName || 'Passageiro'),
    passengerPhone: d.passengerPhone ? String(d.passengerPhone) : undefined,
    vehicleType: normalizeScheduledVehicleType(d.vehicleType),
    vehicleInfo: d.vehicleInfo ? (d.vehicleInfo as RideVehicleInfo) : undefined,
    originCity: String(d.originCity || ''),
    destinationCity: String(d.destinationCity || ''),
    departureDate: String(d.departureDate || ''),
    departureTime: String(d.departureTime || ''),
    departureTimestamp: Number(d.departureTimestamp || 0),
    departureLocation: String(d.departureLocation || ''),
    pickupAddress: String(d.pickupAddress || ''),
    pickupReference: d.pickupReference ? String(d.pickupReference) : undefined,
    dropoffLocation: d.dropoffLocation ? String(d.dropoffLocation) : undefined,
    boardingModality: d.boardingModality === 'meeting_point' ? 'meeting_point' : 'door_to_door',
    seatNumber: Number(d.seatNumber || 1),
    totalSeatsInBooking: Number(d.totalSeatsInBooking || 1),
    unitPrice: Number(d.unitPrice || 0),
    totalBookingValue: Number(d.totalBookingValue || 0),
    status: (d.status || 'reserved') as ScheduledTicketStatus,
    purchasedAt: tsToIso(d.purchasedAt || d.createdAt),
    validatedAt: d.validatedAt ? tsToIso(d.validatedAt) : undefined,
    validatedBy: d.validatedBy ? String(d.validatedBy) : undefined,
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

export function subscribePassengerScheduledTickets(
  uid: string,
  cb: (tickets: ScheduledTripTicket[]) => void
): () => void {
  const path = 'scheduledTripTickets';
  const q = query(collection(db, 'scheduledTripTickets'), where('passengerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((docSnap) => mapScheduledTicketDoc(docSnap.data()))
        .sort((a, b) => {
          const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
          return diff !== 0 ? diff : a.seatNumber - b.seatNumber;
        });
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

export function subscribeDriverScheduledTickets(
  uid: string,
  cb: (tickets: ScheduledTripTicket[]) => void
): () => void {
  const path = 'scheduledTripTickets';
  const q = query(collection(db, 'scheduledTripTickets'), where('driverId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((docSnap) => mapScheduledTicketDoc(docSnap.data()))
        .sort((a, b) => a.seatNumber - b.seatNumber);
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
  blockedSeatNumbers?: number[];
  seatStatuses?: Record<string, SeatStatus>;
  description?: string;
  additionalInfo?: string;
  existingDriverTrips: ScheduledTrip[];
}): Promise<ScheduledTrip> {
  const configuredStatuses = params.seatStatuses
    ? resolveTripSeatStatuses({
        totalSeats: params.totalSeats,
        availableSeats: params.totalSeats,
        seatStatuses: params.seatStatuses,
        blockedSeatNumbers: params.blockedSeatNumbers,
      })
    : createConfiguredSeatStatuses(params.totalSeats, params.blockedSeatNumbers || []);
  const summary = summarizeSeatStatuses(configuredStatuses, params.totalSeats);

  const validation = validateScheduledTripInput({
    driverId: params.driverId,
    existingDriverTrips: params.existingDriverTrips,
    originCity: params.originCity,
    destinationCity: params.destinationCity,
    departureDate: params.departureDate,
    departureTime: params.departureTime,
    totalSeats: summary.totalSeats,
    availableSeats: summary.availableCount,
    pricePerSeat: params.pricePerSeat,
    departureLocation: params.departureLocation,
    vehicleType: params.vehicleType,
    requireVehicleSelection: true,
  });

  if (!validation.valid || !validation.departureTimestamp) {
    throw new Error(validation.error || 'Dados inválidos para criar viagem agendada.');
  }

  const tripId = generateSafeId('sch');
  const path = `scheduledTrips/${tripId}`;
  const vehicleInfo = sanitizeVehicleInfo(params.vehicleInfo);
  const nowIso = new Date().toISOString();
  const ttlMs = computeTripExpirationHistoryMs(validation.departureTimestamp);
  const safeDriverName =
    params.driverName.trim().length >= 2 ? params.driverName.trim().slice(0, 100) : 'Motorista';

  const seatHistory = appendSeatHistory(
    undefined,
    [
      {
        at: nowIso,
        seatNumber: 0,
        action: 'configured',
        actorId: params.driverId,
        actorRole: 'driver',
        note: `${summary.availableCount} de ${summary.totalSeats} assentos liberados na publicação`,
      },
      ...summary.blockedSeatNumbers.map((seatNumber) => ({
        at: nowIso,
        seatNumber,
        action: 'blocked' as const,
        actorId: params.driverId,
        actorRole: 'driver' as const,
        note: 'Bloqueado na criação da viagem',
      })),
    ],
    60
  );

  try {
    await setDoc(doc(db, 'scheduledTrips', tripId), {
      id: tripId,
      driverId: params.driverId,
      driverName: safeDriverName,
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
      totalSeats: summary.totalSeats,
      availableSeats: summary.availableCount,
      seatNumbers: summary.seatNumbers,
      availableSeatNumbers: summary.availableSeatNumbers,
      blockedSeatNumbers: summary.blockedSeatNumbers,
      seatStatuses: configuredStatuses,
      seatHistory,
      ...(params.description?.trim() ? { description: params.description.trim().slice(0, 500) } : {}),
      ...(params.additionalInfo?.trim() ? { additionalInfo: params.additionalInfo.trim().slice(0, 500) } : {}),
      status: 'available',
      reservationsClosed: false,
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
    driverName: safeDriverName,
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
    reservationsClosed: false,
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
}): Promise<{ affectedBookings: ScheduledTripBooking[] }> {
  const tripRef = doc(db, 'scheduledTrips', params.tripId);
  const path = `scheduledTrips/${params.tripId}`;

  try {
    let nextTtlMs = Date.now() + SCHEDULED_HISTORY_RETENTION_MS;
    let nextDepTimestamp = 0;

    await runTransaction(db, async (tx) => {
      const snap = await tx.get(tripRef);
      if (!snap.exists()) {
        throw new Error('Viagem agendada não encontrada.');
      }
      const existing = mapScheduledTripDoc(snap.data());
      if (existing.driverId !== params.driverId) {
        throw new Error('Apenas o motorista responsável pode editar esta viagem.');
      }
      const currentStatuses = resolveTripSeatStatuses(existing);
      const existingSummary = summarizeSeatStatuses(currentStatuses, existing.totalSeats);
      const bookedSeats = existingSummary.reservedCount + existingSummary.validatedCount;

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

      let highestOccupiedSeat = 0;
      for (const [k, st] of Object.entries(currentStatuses)) {
        const num = Number(k);
        if ((st === 'reserved' || st === 'validated') && Number.isInteger(num) && num > highestOccupiedSeat) {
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

      nextDepTimestamp = validation.departureTimestamp;
      nextTtlMs = computeTripExpirationHistoryMs(validation.departureTimestamp);

      tx.update(tripRef, {
        originCity: params.originCity.trim().slice(0, 120),
        destinationCity: params.destinationCity.trim().slice(0, 120),
        departureDate: params.departureDate.trim(),
        departureTime: params.departureTime.trim(),
        departureTimestamp: validation.departureTimestamp,
        departureAt: Timestamp.fromMillis(validation.departureTimestamp),
        departureLocation: params.departureLocation.trim().slice(0, 240),
        pricePerSeat: Number(params.pricePerSeat),
        totalSeats: nextSummary.totalSeats,
        availableSeats: nextSummary.availableCount,
        seatNumbers: nextSummary.seatNumbers,
        availableSeatNumbers: nextSummary.availableSeatNumbers,
        blockedSeatNumbers: nextSummary.blockedSeatNumbers,
        seatStatuses: nextSeatStatuses,
        status: nextStatus,
        description: params.description?.trim() ? params.description.trim().slice(0, 500) : null,
        additionalInfo: params.additionalInfo?.trim() ? params.additionalInfo.trim().slice(0, 500) : null,
        ttlDeleteAt: Timestamp.fromMillis(nextTtlMs),
        updatedAt: serverTimestamp(),
      });
    });

    const [bookingsSnap, ticketsSnap] = await Promise.all([
      getDocs(query(collection(db, 'scheduledTripBookings'), where('driverId', '==', params.driverId))),
      getDocs(query(collection(db, 'scheduledTripTickets'), where('driverId', '==', params.driverId))),
    ]);

    const confirmedBookings = bookingsSnap.docs.filter((d) => {
      const b = mapScheduledBookingDoc(d.data());
      return b.tripId === params.tripId && b.status === 'confirmed';
    });
    const activeTickets = ticketsSnap.docs.filter((d) => {
      const t = mapScheduledTicketDoc(d.data());
      return t.tripId === params.tripId && (t.status === 'reserved' || t.status === 'validated');
    });

    const affectedBookings: ScheduledTripBooking[] = [];
    const nextTtlTs = Timestamp.fromMillis(nextTtlMs);
    const batch = writeBatch(db);
    let batchOps = 0;

    confirmedBookings.forEach((docSnap) => {
      const b = mapScheduledBookingDoc(docSnap.data());
      affectedBookings.push(b);
      const nextTotal = Number((Number(params.pricePerSeat) * Math.max(1, b.seatsReserved)).toFixed(2));
      batch.update(docSnap.ref, {
        pricePerSeat: Number(params.pricePerSeat),
        totalPrice: nextTotal,
        tripOriginCity: params.originCity.trim().slice(0, 120),
        tripDestinationCity: params.destinationCity.trim().slice(0, 120),
        tripDepartureDate: params.departureDate.trim(),
        tripDepartureTime: params.departureTime.trim(),
        tripDepartureTimestamp: nextDepTimestamp,
        tripDepartureLocation: params.departureLocation.trim().slice(0, 240),
        ttlDeleteAt: nextTtlTs,
        updatedAt: serverTimestamp(),
      });
      batchOps += 1;
    });

    activeTickets.forEach((docSnap) => {
      const t = mapScheduledTicketDoc(docSnap.data());
      const nextTotal = Number(
        (Number(params.pricePerSeat) * Math.max(1, t.totalSeatsInBooking)).toFixed(2)
      );
      batch.update(docSnap.ref, {
        originCity: params.originCity.trim().slice(0, 120),
        destinationCity: params.destinationCity.trim().slice(0, 120),
        departureDate: params.departureDate.trim(),
        departureTime: params.departureTime.trim(),
        departureTimestamp: nextDepTimestamp,
        departureLocation: params.departureLocation.trim().slice(0, 240),
        unitPrice: Number(params.pricePerSeat),
        totalBookingValue: nextTotal,
        ttlDeleteAt: nextTtlTs,
        updatedAt: serverTimestamp(),
      });
      batchOps += 1;
    });

    if (batchOps > 0) {
      await batch.commit();
    }

    return { affectedBookings };
  } catch (error) {
    if (error instanceof Error && !isPermissionDeniedError(error)) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateScheduledTripSeatAvailabilityAtomic(params: {
  tripId: string;
  driverId: string;
  seatNumber: number;
}): Promise<{
  trip: ScheduledTrip;
  seatNumber: number;
  nextStatus: 'available' | 'blocked';
}> {
  const activeUid = auth.currentUser?.uid;
  const tripRef = doc(db, 'scheduledTrips', params.tripId);
  const path = `scheduledTrips/${params.tripId}`;

  if (!activeUid) {
    throw new Error('Sua sessão expirou. Faça login novamente para gerenciar os assentos.');
  }
  if (activeUid !== params.driverId) {
    throw new Error('Apenas o motorista responsável pode gerenciar os assentos desta viagem.');
  }

  let updatedTrip!: ScheduledTrip;
  let nextSeatStatus: 'available' | 'blocked' = 'blocked';

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(tripRef);
      if (!snap.exists()) {
        throw new Error('Viagem agendada não encontrada.');
      }
      const existing = mapScheduledTripDoc(snap.data());
      if (existing.driverId !== activeUid) {
        throw new Error('Apenas o motorista responsável pode gerenciar os assentos desta viagem.');
      }
      if (
        existing.status !== 'available' &&
        existing.status !== 'partially_reserved' &&
        existing.status !== 'full'
      ) {
        throw new Error('Os assentos só podem ser bloqueados ou liberados antes do início da viagem.');
      }

      const toggleRes = toggleDriverSeatBlockStatus({
        currentStatuses: resolveTripSeatStatuses(existing),
        seatNumber: params.seatNumber,
        totalSeats: existing.totalSeats,
      });

      if (!toggleRes.valid || !toggleRes.nextStatus || !toggleRes.action) {
        throw new Error(toggleRes.error || 'Não foi possível atualizar este assento.');
      }

      nextSeatStatus = toggleRes.nextStatus;
      const nextTripStatus = deriveScheduledTripStatusFromSeats({
        availableSeats: toggleRes.summary.availableCount,
        totalSeats: toggleRes.summary.totalSeats,
        seatStatuses: toggleRes.nextSeatStatuses,
      });
      const nowIso = new Date().toISOString();
      const nextHistory = appendSeatHistory(
        existing.seatHistory,
        [
          {
            at: nowIso,
            seatNumber: params.seatNumber,
            action: toggleRes.action,
            actorId: activeUid,
            actorRole: 'driver',
            note:
              toggleRes.action === 'blocked'
                ? 'Assento bloqueado pelo motorista (indisponível para reserva)'
                : 'Assento liberado pelo motorista para reservas',
          },
        ],
        60
      );

      updatedTrip = {
        ...existing,
        availableSeats: toggleRes.summary.availableCount,
        seatNumbers: toggleRes.summary.seatNumbers,
        availableSeatNumbers: toggleRes.summary.availableSeatNumbers,
        blockedSeatNumbers: toggleRes.summary.blockedSeatNumbers,
        seatStatuses: toggleRes.nextSeatStatuses,
        seatHistory: nextHistory,
        status: nextTripStatus,
        updatedAt: nowIso,
      };

      tx.update(tripRef, {
        availableSeats: toggleRes.summary.availableCount,
        availableSeatNumbers: toggleRes.summary.availableSeatNumbers,
        blockedSeatNumbers: toggleRes.summary.blockedSeatNumbers,
        seatStatuses: toggleRes.nextSeatStatuses,
        seatHistory: nextHistory,
        status: nextTripStatus,
        updatedAt: serverTimestamp(),
      });
    });

    return { trip: updatedTrip, seatNumber: params.seatNumber, nextStatus: nextSeatStatus };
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
      reservationsClosed: true,
      bookingsClosedAt: serverTimestamp(),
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

/**
 * Atomically transitions an eligible due trip to `in_progress` with `reservationsClosed: true`
 * when the scheduled departure time in America/Fortaleza is reached.
 * Preserves seat allocations and confirmed bookings intact and is strictly idempotent.
 */
export async function autoStartDueScheduledTripAtomic(params: {
  tripId: string;
  nowMs?: number;
}): Promise<{ transitioned: boolean; trip?: ScheduledTrip }> {
  const tripRef = doc(db, 'scheduledTrips', params.tripId);
  const nowMs = params.nowMs ?? Date.now();
  try {
    let transitioned = false;
    let latestTrip: ScheduledTrip | undefined;

    await runTransaction(db, async (tx) => {
      const snap = await tx.get(tripRef);
      if (!snap.exists()) return;
      const existing = mapScheduledTripDoc(snap.data());
      latestTrip = existing;

      if (
        existing.status === 'completed' ||
        existing.status === 'cancelled' ||
        existing.status === 'expired' ||
        existing.status === 'in_progress'
      ) {
        return;
      }

      if (!isScheduledTripDepartureReached(existing, nowMs)) {
        return;
      }

      tx.update(tripRef, {
        status: 'in_progress',
        reservationsClosed: true,
        bookingsClosedAt: serverTimestamp(),
        autoStartedAt: serverTimestamp(),
        startedAt: serverTimestamp(),
        ttlDeleteAt: null,
        updatedAt: serverTimestamp(),
      });
      transitioned = true;
      latestTrip = {
        ...existing,
        status: 'in_progress',
        reservationsClosed: true,
      };
    });

    return { transitioned, trip: latestTrip };
  } catch (error) {
    console.warn('[PiraMobi Scheduled AutoStart Warning]', { tripId: params.tripId, error });
    return { transitioned: false };
  }
}

export async function markScheduledTripAutoStartPushSent(tripId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'scheduledTrips', tripId), {
      autoStartPushSentAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Best-effort dedupe stamp
  }
}

export async function triggerServerScheduledReconcile(): Promise<void> {
  try {
    const token = await auth.currentUser?.getIdToken().catch(() => '');
    if (!token) return;
    await fetch('/api/scheduled-trips/reconcile', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });
  } catch {
    // Non-blocking reconciliation hint
  }
}

export async function completeScheduledTrip(params: {
  tripId: string;
  driverId: string;
  completedByName?: string;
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
      userMessageOverride: 'Sua sessão expirou. Faça login novamente para finalizar esta viagem.',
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
      userMessageOverride: 'Apenas o motorista responsável autenticado pode finalizar esta viagem.',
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
      throw new Error('Apenas o motorista responsável pode finalizar esta viagem.');
    }
    if (existingTrip.status === 'cancelled' || existingTrip.status === 'expired') {
      throw new Error('Esta viagem já foi cancelada ou expirou.');
    }

    stage = 'list_bookings_and_chats';
    failingPath = `scheduledTripBookings & scheduledTripChats (driverId=${activeUid})`;
    const [bookingsSnap, chatsSnap, ticketsSnap] = await Promise.all([
      getDocs(query(collection(db, 'scheduledTripBookings'), where('driverId', '==', activeUid))),
      getDocs(query(collection(db, 'scheduledTripChats'), where('driverId', '==', activeUid))),
      getDocs(query(collection(db, 'scheduledTripTickets'), where('driverId', '==', activeUid))),
    ]);

    const tripBookings = bookingsSnap.docs.filter((d) => String(d.data().tripId) === params.tripId);
    const tripChats = chatsSnap.docs.filter((d) => String(d.data().tripId) === params.tripId);
    const tripTickets = ticketsSnap.docs.filter((d) => {
      const td = d.data();
      return String(td.tripId) === params.tripId && (td.status === 'reserved' || td.status === 'validated');
    });
    const historyExpiresAt = Timestamp.fromMillis(Date.now() + SCHEDULED_HISTORY_RETENTION_MS);
    const cleanCompletedByName =
      params.completedByName?.trim().slice(0, 100) ||
      existingTrip.driverName.trim().slice(0, 100) ||
      'Motorista';

    const affectedBookings: ScheduledTripBooking[] = [];
    const confirmedDocs = tripBookings.filter(
      (docSnap) => mapScheduledBookingDoc(docSnap.data()).status === 'confirmed'
    );
    const phase1Batch = writeBatch(db);
    let phase1Ops = 0;

    if (existingTrip.status !== 'completed') {
      phase1Batch.update(tripRef, {
        status: 'completed',
        reservationsClosed: true,
        completedAt: serverTimestamp(),
        completedBy: activeUid,
        completedByName: cleanCompletedByName,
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

    tripTickets.forEach((docSnap) => {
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
    const [bookingsSnap, chatsSnap, ticketsSnap] = await Promise.all([
      getDocs(query(collection(db, 'scheduledTripBookings'), where('driverId', '==', activeUid))),
      getDocs(query(collection(db, 'scheduledTripChats'), where('driverId', '==', activeUid))),
      getDocs(query(collection(db, 'scheduledTripTickets'), where('driverId', '==', activeUid))),
    ]);

    const tripBookings = bookingsSnap.docs.filter((d) => String(d.data().tripId) === params.tripId);
    const tripChats = chatsSnap.docs.filter((d) => String(d.data().tripId) === params.tripId);
    const tripTickets = ticketsSnap.docs.filter((d) => {
      const td = d.data();
      return String(td.tripId) === params.tripId && (td.status === 'reserved' || td.status === 'validated');
    });
    const historyExpiresAt = Timestamp.fromMillis(Date.now() + SCHEDULED_HISTORY_RETENTION_MS);

    const affectedBookings: ScheduledTripBooking[] = [];
    const confirmedDocs = tripBookings.filter(
      (docSnap) => mapScheduledBookingDoc(docSnap.data()).status === 'confirmed'
    );

    // Phase 1: Atomically cancel trip (if not already cancelled), ALL remaining confirmed bookings, and active tickets
    if (existingTrip.status !== 'cancelled' || confirmedDocs.length > 0 || tripTickets.length > 0) {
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

      tripTickets.forEach((docSnap) => {
        phase1Batch.update(docSnap.ref, {
          status: 'cancelled',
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
    // Query fresh server children owned by driverId so no orphaned messages, tickets, or bookings survive
    const [bookingsSnap, chatsSnap, messagesSnap, ticketsSnap] = await Promise.all([
      getDocs(query(collection(db, 'scheduledTripBookings'), where('driverId', '==', params.driverId))),
      getDocs(query(collection(db, 'scheduledTripChats'), where('driverId', '==', params.driverId))),
      getDocs(query(collection(db, 'scheduledTripMessages'), where('driverId', '==', params.driverId))),
      getDocs(query(collection(db, 'scheduledTripTickets'), where('driverId', '==', params.driverId))),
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

    const ticketRefs = ticketsSnap.docs
      .filter((d) => deletedTripIds.has(String(d.data().tripId)))
      .map((d) => d.ref);

    const bookingRefs = bookingsSnap.docs
      .filter((d) => deletedTripIds.has(String(d.data().tripId)))
      .map((d) => d.ref);

    const tripRefs = partition.tripsToDelete.map((t) => doc(db, 'scheduledTrips', t.id));

    await commitDeleteDocRefsInBatches(messageRefs);
    await commitDeleteDocRefsInBatches(chatRefs);
    await commitDeleteDocRefsInBatches(ticketRefs);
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
 * across ALL drivers (along with linked bookings, tickets, chats, and messages) even if that driver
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
      const [bookingsSnap, chatsSnap, messagesSnap, ticketsSnap] = await Promise.all([
        getDocs(query(collection(db, 'scheduledTripBookings'), where('tripId', '==', trip.id))),
        getDocs(query(collection(db, 'scheduledTripChats'), where('tripId', '==', trip.id))),
        getDocs(query(collection(db, 'scheduledTripMessages'), where('tripId', '==', trip.id))),
        getDocs(query(collection(db, 'scheduledTripTickets'), where('tripId', '==', trip.id))),
      ]);

      await commitDeleteDocRefsInBatches(messagesSnap.docs.map((d) => d.ref));
      await commitDeleteDocRefsInBatches(chatsSnap.docs.map((d) => d.ref));
      await commitDeleteDocRefsInBatches(ticketsSnap.docs.map((d) => d.ref));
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
  boardingModality: BoardingModality;
  dropoffLocation?: string;
  seatNumbers: number[];
}): Promise<{
  bookingId: string;
  chatId: string;
  trip: ScheduledTrip;
  tickets: ScheduledTripTicket[];
}> {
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
    let issuedTickets: ScheduledTripTicket[] = [];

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
      const existingBooking = bookingSnap.exists()
        ? mapScheduledBookingDoc(bookingSnap.data())
        : null;

      stage = 'tx_validate';
      const txNowMs = Date.now();
      if (isScheduledTripReservationsClosed(trip, txNowMs)) {
        throw new Error('As reservas para esta viagem foram encerradas no horário de partida.');
      }
      const check = validateBookingEligibility({
        trip,
        callerUid: activeUid,
        existingBooking,
        pickupAddress: params.pickupAddress,
        nowMs: txNowMs,
      });

      if (!check.allowed) {
        throw new Error(check.reason || 'Não foi possível confirmar sua reserva.');
      }

      const currentSeatStatuses = resolveTripSeatStatuses(trip);
      const seatCheck = applySeatsBookingToSeatStatuses({
        currentStatuses: currentSeatStatuses,
        seatNumbers: params.seatNumbers,
        totalSeats: trip.totalSeats,
      });

      if (!seatCheck.valid) {
        throw new Error(seatCheck.error || 'Escolha ao menos um assento disponível.');
      }

      const seatsCount = seatCheck.normalizedSeats.length;
      const deltaRes = computeTripStateAfterSeatDelta(trip, -seatsCount, seatCheck.nextSeatStatuses);
      if (!deltaRes.valid) {
        throw new Error('Não há vagas suficientes disponíveis nesta viagem.');
      }

      const nextSummary = summarizeSeatStatuses(seatCheck.nextSeatStatuses, trip.totalSeats);
      const nowIso = new Date().toISOString();
      const nextSeatHistory = appendSeatHistory(
        trip.seatHistory,
        seatCheck.normalizedSeats.map((seatNum) => ({
          at: nowIso,
          seatNumber: seatNum,
          action: 'reserved' as const,
          actorId: activeUid,
          actorRole: 'passenger' as const,
        })),
        60
      );

      resolvedTrip = {
        ...trip,
        availableSeats: deltaRes.nextAvailableSeats,
        availableSeatNumbers: nextSummary.availableSeatNumbers,
        blockedSeatNumbers: nextSummary.blockedSeatNumbers,
        seatStatuses: seatCheck.nextSeatStatuses,
        seatHistory: nextSeatHistory,
        status: deltaRes.nextStatus,
      };

      const rawName = params.passengerName.trim().slice(0, 100);
      const cleanName = rawName.length >= 2 ? rawName : 'Passageiro PiraMobi';
      const cleanDriverName =
        trip.driverName.trim().length >= 2 ? trip.driverName.trim().slice(0, 100) : 'Motorista PiraMobi';
      const cleanPhone = params.passengerPhone?.trim().slice(0, 25) || null;
      const cleanPhoto = params.passengerPhotoURL?.trim().slice(0, 500) || null;
      const cleanPickup = params.pickupAddress.trim().slice(0, 240);
      const cleanRef = params.pickupReference?.trim().slice(0, 180) || null;
      const cleanNotes = params.pickupNotes?.trim().slice(0, 300) || null;
      const cleanDropoff = params.dropoffLocation?.trim().slice(0, 240) || null;
      const modality: BoardingModality =
        params.boardingModality === 'meeting_point' ? 'meeting_point' : 'door_to_door';
      const safeVehicleInfo = sanitizeVehicleInfo(trip.vehicleInfo) || null;
      const tripTtlAt = Timestamp.fromMillis(
        computeTripExpirationHistoryMs(trip.departureTimestamp)
      );
      const totalBookingValue = Number((trip.pricePerSeat * seatsCount).toFixed(2));

      const ticketIds: string[] = [];
      const builtTickets: ScheduledTripTicket[] = seatCheck.normalizedSeats.map((seatNum) => {
        const ticketId = getScheduledTicketId(bookingId, seatNum);
        const ticketNumber = generateScheduledTicketNumber();
        const qrToken = generateScheduledQrToken();
        ticketIds.push(ticketId);
        return {
          id: ticketId,
          ticketNumber,
          qrToken,
          bookingId,
          tripId: trip.id,
          driverId: trip.driverId,
          driverName: cleanDriverName,
          driverPhotoURL: trip.driverPhotoURL,
          passengerId: activeUid,
          passengerName: cleanName,
          passengerPhone: cleanPhone || undefined,
          vehicleType: trip.vehicleType,
          vehicleInfo: safeVehicleInfo || undefined,
          originCity: trip.originCity,
          destinationCity: trip.destinationCity,
          departureDate: trip.departureDate,
          departureTime: trip.departureTime,
          departureTimestamp: trip.departureTimestamp,
          departureLocation: trip.departureLocation,
          pickupAddress: cleanPickup,
          pickupReference: cleanRef || undefined,
          dropoffLocation: cleanDropoff || undefined,
          boardingModality: modality,
          seatNumber: seatNum,
          totalSeatsInBooking: seatsCount,
          unitPrice: trip.pricePerSeat,
          totalBookingValue,
          status: 'reserved',
          purchasedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
          ttlDeleteAt: new Date(computeTripExpirationHistoryMs(trip.departureTimestamp)).toISOString(),
        };
      });
      issuedTickets = builtTickets;

      stage = 'tx_update_trip';
      failingPath = `scheduledTrips/${params.tripId}`;
      tx.update(tripRef, {
        availableSeats: deltaRes.nextAvailableSeats,
        availableSeatNumbers: nextSummary.availableSeatNumbers,
        seatStatuses: seatCheck.nextSeatStatuses,
        seatHistory: nextSeatHistory,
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
          boardingModality: modality,
          dropoffLocation: cleanDropoff,
          seatsReserved: seatsCount,
          seatNumbers: seatCheck.normalizedSeats,
          ticketIds,
          passengerName: cleanName,
          passengerPhone: cleanPhone,
          passengerPhotoURL: cleanPhoto,
          pricePerSeat: trip.pricePerSeat,
          totalPrice: totalBookingValue,
          tripOriginCity: trip.originCity,
          tripDestinationCity: trip.destinationCity,
          tripDepartureDate: trip.departureDate,
          tripDepartureTime: trip.departureTime,
          tripDepartureTimestamp: trip.departureTimestamp,
          tripDepartureLocation: trip.departureLocation,
          driverName: cleanDriverName,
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
          boardingModality: modality,
          ...(cleanDropoff ? { dropoffLocation: cleanDropoff } : {}),
          seatsReserved: seatsCount,
          seatNumbers: seatCheck.normalizedSeats,
          ticketIds,
          pricePerSeat: trip.pricePerSeat,
          totalPrice: totalBookingValue,
          tripOriginCity: trip.originCity,
          tripDestinationCity: trip.destinationCity,
          tripDepartureDate: trip.departureDate,
          tripDepartureTime: trip.departureTime,
          tripDepartureTimestamp: trip.departureTimestamp,
          tripDepartureLocation: trip.departureLocation,
          driverName: cleanDriverName,
          ...(trip.driverPhotoURL ? { driverPhotoURL: trip.driverPhotoURL } : {}),
          ...(typeof trip.driverRating === 'number' ? { driverRating: trip.driverRating } : {}),
          ...(safeVehicleInfo ? { vehicleInfo: safeVehicleInfo } : {}),
          status: 'confirmed',
          ttlDeleteAt: tripTtlAt,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      stage = 'tx_write_tickets';
      for (const ticket of builtTickets) {
        failingPath = `scheduledTripTickets/${ticket.id}`;
        tx.set(doc(db, 'scheduledTripTickets', ticket.id), {
          id: ticket.id,
          ticketNumber: ticket.ticketNumber,
          qrToken: ticket.qrToken,
          bookingId: ticket.bookingId,
          tripId: ticket.tripId,
          driverId: ticket.driverId,
          driverName: ticket.driverName,
          ...(ticket.driverPhotoURL ? { driverPhotoURL: ticket.driverPhotoURL } : {}),
          passengerId: ticket.passengerId,
          passengerName: ticket.passengerName,
          ...(ticket.passengerPhone ? { passengerPhone: ticket.passengerPhone } : {}),
          vehicleType: ticket.vehicleType,
          ...(ticket.vehicleInfo ? { vehicleInfo: ticket.vehicleInfo } : {}),
          originCity: ticket.originCity,
          destinationCity: ticket.destinationCity,
          departureDate: ticket.departureDate,
          departureTime: ticket.departureTime,
          departureTimestamp: ticket.departureTimestamp,
          departureLocation: ticket.departureLocation,
          pickupAddress: ticket.pickupAddress,
          ...(ticket.pickupReference ? { pickupReference: ticket.pickupReference } : {}),
          ...(ticket.dropoffLocation ? { dropoffLocation: ticket.dropoffLocation } : {}),
          boardingModality: ticket.boardingModality,
          seatNumber: ticket.seatNumber,
          totalSeatsInBooking: ticket.totalSeatsInBooking,
          unitPrice: ticket.unitPrice,
          totalBookingValue: ticket.totalBookingValue,
          status: 'reserved',
          purchasedAt: serverTimestamp(),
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
          driverName: cleanDriverName,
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

    return { bookingId, chatId, trip: resolvedTrip, tickets: issuedTickets };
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

      const ticketIds = Array.isArray(booking.ticketIds) ? booking.ticketIds : [];
      const ticketSnaps =
        ticketIds.length > 0
          ? await Promise.all(
              ticketIds.map((tid) => tx.get(doc(db, 'scheduledTripTickets', tid)))
            )
          : [];

      const check = canPassengerCancelBooking(booking, trip, activeUid);
      if (!check.allowed) {
        throw new Error(check.reason || 'Não foi possível cancelar esta reserva.');
      }

      const seatsToReleaseCount = Math.max(1, booking.seatsReserved || 1);
      const currentSeatStatuses = resolveTripSeatStatuses(trip);
      let seatsToRelease =
        booking.seatNumbers && booking.seatNumbers.length > 0 ? booking.seatNumbers : [];
      if (seatsToRelease.length === 0) {
        seatsToRelease = Object.entries(currentSeatStatuses)
          .filter(([, st]) => st === 'reserved')
          .slice(0, seatsToReleaseCount)
          .map(([k]) => Number(k));
      }

      const nextSeatStatuses = releaseSeatsFromSeatStatuses({
        currentStatuses: currentSeatStatuses,
        seatNumbers: seatsToRelease,
        totalSeats: trip.totalSeats,
      });

      const deltaRes = computeTripStateAfterSeatDelta(
        trip,
        seatsToReleaseCount,
        nextSeatStatuses
      );
      if (!deltaRes.valid) {
        throw new Error('Não foi possível atualizar a disponibilidade de vagas.');
      }

      const nextSummary = summarizeSeatStatuses(nextSeatStatuses, trip.totalSeats);
      const nowIso = new Date().toISOString();
      const nextSeatHistory = appendSeatHistory(
        trip.seatHistory,
        seatsToRelease.map((seatNum) => ({
          at: nowIso,
          seatNumber: seatNum,
          action: 'released' as const,
          actorId: activeUid,
          actorRole: 'passenger' as const,
        })),
        60
      );

      stage = 'tx_update_trip';
      failingPath = `scheduledTrips/${params.tripId}`;
      tx.update(tripRef, {
        availableSeats: deltaRes.nextAvailableSeats,
        availableSeatNumbers: nextSummary.availableSeatNumbers,
        seatStatuses: nextSeatStatuses,
        seatHistory: nextSeatHistory,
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

      stage = 'tx_update_tickets';
      for (const tSnap of ticketSnaps) {
        if (!tSnap.exists()) continue;
        const tData = mapScheduledTicketDoc(tSnap.data());
        if (tData.status === 'reserved') {
          failingPath = `scheduledTripTickets/${tSnap.id}`;
          tx.update(tSnap.ref, {
            status: 'cancelled',
            cancelledAt: serverTimestamp(),
            ttlDeleteAt: cancelRetentionAt,
            updatedAt: serverTimestamp(),
          });
        }
      }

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

export async function validateScheduledTicketAtomic(params: {
  tripId: string;
  driverId: string;
  ticketId: string;
}): Promise<{ ticket: ScheduledTripTicket; trip: ScheduledTrip }> {
  const activeUid = auth.currentUser?.uid;
  const tripRef = doc(db, 'scheduledTrips', params.tripId);
  const ticketRef = doc(db, 'scheduledTripTickets', params.ticketId);
  let stage = 'auth_check';
  let failingPath = `scheduledTripTickets/${params.ticketId}`;

  if (!activeUid) {
    const err = new Error('unauthenticated');
    logScheduledFirestoreError({
      action: 'validate_ticket',
      stage,
      path: failingPath,
      error: err,
      tripId: params.tripId,
      driverId: params.driverId,
    });
    throw createScheduledDiagnosticError({
      error: err,
      action: 'validate_ticket',
      stage,
      path: failingPath,
      userMessageOverride: 'Sua sessão expirou. Faça login novamente para validar esta passagem.',
    });
  }

  if (activeUid !== params.driverId) {
    const err = new Error('auth-uid-mismatch');
    logScheduledFirestoreError({
      action: 'validate_ticket',
      stage,
      path: failingPath,
      error: err,
      tripId: params.tripId,
      driverId: params.driverId,
    });
    throw createScheduledDiagnosticError({
      error: err,
      action: 'validate_ticket',
      stage,
      path: failingPath,
      userMessageOverride: 'Apenas o motorista responsável pode validar passagens desta viagem.',
    });
  }

  try {
    let validatedTicket!: ScheduledTripTicket;
    let updatedTrip!: ScheduledTrip;

    await runTransaction(db, async (tx) => {
      stage = 'tx_get';
      failingPath = `scheduledTripTickets/${params.ticketId}`;
      const [tripSnap, ticketSnap] = await Promise.all([tx.get(tripRef), tx.get(ticketRef)]);

      if (!tripSnap.exists()) {
        failingPath = `scheduledTrips/${params.tripId}`;
        throw new Error('Viagem agendada não encontrada.');
      }
      if (!ticketSnap.exists()) {
        throw new Error('Passagem digital não encontrada no servidor.');
      }

      const trip = mapScheduledTripDoc(tripSnap.data());
      const ticket = mapScheduledTicketDoc(ticketSnap.data());

      if (trip.driverId !== activeUid || ticket.driverId !== activeUid) {
        throw new Error('Apenas o motorista responsável por esta viagem pode validar passagens.');
      }
      if (ticket.tripId !== trip.id) {
        throw new Error('Esta passagem pertence a outra viagem agendada.');
      }
      if (ticket.status === 'validated') {
        throw new Error(
          `A passagem ${ticket.ticketNumber} (Assento ${ticket.seatNumber}) já foi validada e não pode ser reutilizada.`
        );
      }
      if (ticket.status === 'cancelled') {
        throw new Error(
          `A passagem ${ticket.ticketNumber} foi cancelada e não permite embarque.`
        );
      }
      if (ticket.status === 'completed') {
        throw new Error(`Esta viagem já foi encerrada.`);
      }

      const nextSeatStatuses = markSeatValidatedInStatuses({
        currentStatuses: resolveTripSeatStatuses(trip),
        seatNumber: ticket.seatNumber,
        totalSeats: trip.totalSeats,
      });

      const nowIso = new Date().toISOString();
      const nextSeatHistory = appendSeatHistory(
        trip.seatHistory,
        [
          {
            at: nowIso,
            seatNumber: ticket.seatNumber,
            action: 'validated',
            actorId: activeUid,
            actorRole: 'driver',
          },
        ],
        60
      );

      validatedTicket = {
        ...ticket,
        status: 'validated',
        validatedAt: nowIso,
        validatedBy: activeUid,
        updatedAt: nowIso,
      };
      updatedTrip = {
        ...trip,
        seatStatuses: nextSeatStatuses,
        seatHistory: nextSeatHistory,
        updatedAt: nowIso,
      };

      stage = 'tx_update_ticket';
      failingPath = `scheduledTripTickets/${params.ticketId}`;
      tx.update(ticketRef, {
        status: 'validated',
        validatedAt: serverTimestamp(),
        validatedBy: activeUid,
        updatedAt: serverTimestamp(),
      });

      stage = 'tx_update_trip';
      failingPath = `scheduledTrips/${params.tripId}`;
      tx.update(tripRef, {
        seatStatuses: nextSeatStatuses,
        seatHistory: nextSeatHistory,
        updatedAt: serverTimestamp(),
      });
    });

    return { ticket: validatedTicket, trip: updatedTrip };
  } catch (error) {
    if (isScheduledDiagnosticError(error)) throw error;
    const code = logScheduledFirestoreError({
      action: 'validate_ticket',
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
      action: 'validate_ticket',
      stage,
      path: failingPath,
    });
  }
}

