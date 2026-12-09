import type {
  AppNotification,
  Ride,
  ScheduledTrip,
  ScheduledTripBooking,
  ScheduledTripChat,
  UserRole,
} from '../types';
import { isRideChatAvailable } from './rideChat';

export type PushNavigationScreen =
  | 'passenger_home'
  | 'passenger_ride_chat'
  | 'driver_operation'
  | 'driver_ride_chat'
  | 'scheduled_search'
  | 'scheduled_bookings'
  | 'scheduled_booking_detail'
  | 'scheduled_driver_trips'
  | 'scheduled_driver_trip_detail'
  | 'scheduled_chat'
  | 'notifications';

export interface PushNavigationPayload {
  type: string;
  screen: PushNavigationScreen;
  targetUrl: string;
  tripId?: string;
  bookingId?: string;
  rideId?: string;
  chatId?: string;
  userRole?: 'passenger' | 'driver' | 'admin';
  receivedAtMs?: number;
}

export interface PushMetadataInput {
  eventType?: string;
  rideId?: string;
  tripId?: string;
  bookingId?: string;
  chatId?: string;
  screen?: string;
  targetUrl?: string;
  userRole?: UserRole;
}

export const PENDING_DEEP_LINK_STORAGE_KEY = 'piramobi_pending_deep_link_v1';
export const PENDING_DEEP_LINK_TTL_MS = 15 * 60 * 1000;

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

const VALID_SCREENS = new Set<PushNavigationScreen>([
  'passenger_home',
  'passenger_ride_chat',
  'driver_operation',
  'driver_ride_chat',
  'scheduled_search',
  'scheduled_bookings',
  'scheduled_booking_detail',
  'scheduled_driver_trips',
  'scheduled_driver_trip_detail',
  'scheduled_chat',
  'notifications',
]);

export function sanitizeNavigationEntityId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || !SAFE_ID_REGEX.test(trimmed)) return undefined;
  return trimmed;
}

export function sanitizeNavigationRole(
  value: unknown
): 'passenger' | 'driver' | 'admin' | undefined {
  if (value === 'passenger' || value === 'driver' || value === 'admin') {
    return value;
  }
  return undefined;
}

export function sanitizeNavigationScreen(value: unknown): PushNavigationScreen | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim() as PushNavigationScreen;
  return VALID_SCREENS.has(trimmed) ? trimmed : undefined;
}

/**
 * Accepts only internal same-origin relative paths (starting with `/` and never `//`)
 * or HTTPS URLs matching an allowed origin host. Blocks open redirects, `javascript:`,
 * `data:`, tokens, or arbitrary external domains.
 */
export function sanitizeInternalTargetPath(
  rawUrl: unknown,
  allowedOrigins: string[] = []
): string | undefined {
  if (typeof rawUrl !== 'string') return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) return undefined;

  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) return undefined;
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    const normalizedAllowed = new Set(
      allowedOrigins
        .map((o) => {
          try {
            return new URL(o).origin.toLowerCase();
          } catch {
            return '';
          }
        })
        .filter(Boolean)
    );
    if (normalizedAllowed.size > 0 && !normalizedAllowed.has(parsed.origin.toLowerCase())) {
      return undefined;
    }
    return `${parsed.pathname || '/'}${parsed.search || ''}`;
  } catch {
    return undefined;
  }
}

export function resolvePushTargetScreen(input: PushMetadataInput): {
  screen: PushNavigationScreen;
  userRole?: 'passenger' | 'driver' | 'admin';
} {
  const explicitScreen = sanitizeNavigationScreen(input.screen);
  const explicitRole = sanitizeNavigationRole(input.userRole);
  const eventType = (input.eventType || '').trim();

  if (explicitScreen) {
    return {
      screen: explicitScreen,
      userRole: explicitRole,
    };
  }

  switch (eventType) {
    case 'ride_requested':
      return { screen: 'driver_operation', userRole: 'driver' };
    case 'ride_accepted':
    case 'driver_en_route':
    case 'driver_arriving':
    case 'driver_nearby':
    case 'driver_arrived':
    case 'ride_started':
    case 'ride_completed':
      return { screen: 'passenger_home', userRole: 'passenger' };
    case 'ride_cancelled':
      return {
        screen: explicitRole === 'driver' ? 'driver_operation' : 'passenger_home',
        userRole: explicitRole || 'passenger',
      };
    case 'ride_chat':
      return {
        screen: explicitRole === 'driver' ? 'driver_ride_chat' : 'passenger_ride_chat',
        userRole: explicitRole || 'passenger',
      };
    case 'scheduled_trip_booked':
    case 'scheduled_trip_booking_cancelled':
      return {
        screen: 'scheduled_driver_trip_detail',
        userRole: 'driver',
      };
    case 'scheduled_trip_cancelled':
    case 'scheduled_trip_updated':
    case 'scheduled_trip_started':
    case 'scheduled_trip_completed':
    case 'scheduled_ticket_issued':
    case 'scheduled_ticket_validated':
      return {
        screen: 'scheduled_booking_detail',
        userRole: 'passenger',
      };
    case 'scheduled_trip_chat':
      return {
        screen: 'scheduled_chat',
        userRole: explicitRole,
      };
    case 'driver_approved':
    case 'commission_confirmed':
      return {
        screen: 'driver_operation',
        userRole: 'driver',
      };
    case 'moderation_notice':
    case 'admin_broadcast':
    case 'broadcast':
    case 'test':
      return {
        screen: 'notifications',
        userRole: explicitRole,
      };
    default:
      if (input.chatId && (input.tripId || input.bookingId)) {
        return { screen: 'scheduled_chat', userRole: explicitRole };
      }
      if (input.bookingId) {
        return {
          screen: explicitRole === 'driver' ? 'scheduled_driver_trip_detail' : 'scheduled_booking_detail',
          userRole: explicitRole || 'passenger',
        };
      }
      if (input.tripId) {
        return {
          screen: explicitRole === 'driver' ? 'scheduled_driver_trip_detail' : 'scheduled_search',
          userRole: explicitRole,
        };
      }
      if (input.rideId) {
        return {
          screen: explicitRole === 'driver' ? 'driver_operation' : 'passenger_home',
          userRole: explicitRole,
        };
      }
      return {
        screen: 'notifications',
        userRole: explicitRole,
      };
  }
}

export function buildPushNavigationTargetUrl(params: {
  type?: string;
  screen: PushNavigationScreen;
  tripId?: string;
  bookingId?: string;
  rideId?: string;
  chatId?: string;
  userRole?: 'passenger' | 'driver' | 'admin';
}): string {
  const qs = new URLSearchParams();
  qs.set('pm_screen', params.screen);
  if (params.type) qs.set('pm_type', params.type.slice(0, 64));
  if (params.userRole) qs.set('pm_role', params.userRole);
  if (params.tripId) qs.set('tripId', params.tripId);
  if (params.bookingId) qs.set('bookingId', params.bookingId);
  if (params.rideId) qs.set('rideId', params.rideId);
  if (params.chatId) qs.set('chatId', params.chatId);
  return `/?${qs.toString()}`;
}

export function buildPushNavigationMetadata(input: PushMetadataInput): PushNavigationPayload {
  const tripId = sanitizeNavigationEntityId(input.tripId);
  const bookingId = sanitizeNavigationEntityId(input.bookingId);
  const rideId = sanitizeNavigationEntityId(input.rideId);
  const chatId = sanitizeNavigationEntityId(input.chatId);
  const resolved = resolvePushTargetScreen({
    ...input,
    tripId,
    bookingId,
    rideId,
    chatId,
  });
  const type =
    typeof input.eventType === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(input.eventType.trim())
      ? input.eventType.trim()
      : 'system';

  const providedTarget = sanitizeInternalTargetPath(input.targetUrl);
  const targetUrl =
    providedTarget && providedTarget !== '/'
      ? providedTarget
      : buildPushNavigationTargetUrl({
          type,
          screen: resolved.screen,
          tripId,
          bookingId,
          rideId,
          chatId,
          userRole: resolved.userRole,
        });

  return {
    type,
    screen: resolved.screen,
    targetUrl,
    ...(tripId ? { tripId } : {}),
    ...(bookingId ? { bookingId } : {}),
    ...(rideId ? { rideId } : {}),
    ...(chatId ? { chatId } : {}),
    ...(resolved.userRole ? { userRole: resolved.userRole } : {}),
  };
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

export function parseDeepLinkFromSearchString(searchOrUrl: string): PushNavigationPayload | null {
  if (typeof searchOrUrl !== 'string' || !searchOrUrl.trim()) return null;
  let search = searchOrUrl.trim();
  if (search.includes('?')) {
    search = search.slice(search.indexOf('?'));
  } else if (!search.startsWith('?')) {
    return null;
  }

  const params = new URLSearchParams(search);
  const screen = sanitizeNavigationScreen(params.get('pm_screen') || params.get('screen'));
  const type =
    typeof params.get('pm_type') === 'string'
      ? params.get('pm_type')!.trim()
      : typeof params.get('type') === 'string'
        ? params.get('type')!.trim()
        : '';
  const tripId = sanitizeNavigationEntityId(params.get('tripId') || params.get('scheduledTripId'));
  const bookingId = sanitizeNavigationEntityId(
    params.get('bookingId') || params.get('scheduledBookingId')
  );
  const rideId = sanitizeNavigationEntityId(params.get('rideId'));
  const chatId = sanitizeNavigationEntityId(params.get('chatId') || params.get('scheduledChatId'));
  const userRole = sanitizeNavigationRole(params.get('pm_role') || params.get('userRole'));

  if (!screen && !type && !tripId && !bookingId && !rideId && !chatId) {
    return null;
  }

  return buildPushNavigationMetadata({
    eventType: type || undefined,
    screen,
    tripId,
    bookingId,
    rideId,
    chatId,
    userRole,
  });
}

/**
 * Normalizes click payloads coming from any channel:
 * - Median.co (`median_onesignal_push_opened` / `gonative_onesignal_push_opened`)
 * - OneSignal Web SDK v16 (`Notifications.addEventListener('click', event)`)
 * - Direct structured data objects
 */
export function parsePushDeepLinkFromEvent(
  raw: unknown,
  allowedOrigins: string[] = []
): PushNavigationPayload | null {
  const root = asRecord(raw);
  if (!root) return null;

  const notification = asRecord(root.notification);
  const result = asRecord(root.result);
  const additional =
    asRecord(root.additionalData) ||
    asRecord(root.customData) ||
    asRecord(root.data) ||
    asRecord(notification?.additionalData) ||
    asRecord(notification?.data) ||
    asRecord(asRecord(root.payload)?.additionalData) ||
    root;

  const candidateUrl =
    (typeof additional.targetUrl === 'string' && additional.targetUrl) ||
    (typeof root.targetUrl === 'string' && root.targetUrl) ||
    (typeof result?.url === 'string' && result.url) ||
    (typeof notification?.launchURL === 'string' && notification.launchURL) ||
    (typeof root.url === 'string' && root.url) ||
    '';

  const safePath = sanitizeInternalTargetPath(candidateUrl, allowedOrigins);
  const fromUrl = safePath ? parseDeepLinkFromSearchString(safePath) : null;

  const rawType =
    (typeof additional.type === 'string' && additional.type) ||
    (typeof additional.eventType === 'string' && additional.eventType) ||
    fromUrl?.type ||
    '';
  const rawScreen =
    sanitizeNavigationScreen(additional.screen) || fromUrl?.screen;
  const tripId =
    sanitizeNavigationEntityId(additional.tripId || additional.scheduledTripId) ||
    fromUrl?.tripId;
  const bookingId =
    sanitizeNavigationEntityId(additional.bookingId || additional.scheduledBookingId) ||
    fromUrl?.bookingId;
  const rideId = sanitizeNavigationEntityId(additional.rideId) || fromUrl?.rideId;
  const chatId =
    sanitizeNavigationEntityId(additional.chatId || additional.scheduledChatId) ||
    fromUrl?.chatId;
  const userRole =
    sanitizeNavigationRole(additional.userRole || additional.role) || fromUrl?.userRole;

  if (!rawScreen && !rawType && !tripId && !bookingId && !rideId && !chatId) {
    return null;
  }

  return buildPushNavigationMetadata({
    eventType: rawType || undefined,
    screen: rawScreen,
    tripId,
    bookingId,
    rideId,
    chatId,
    userRole,
    targetUrl: safePath,
  });
}

export function buildPushDeepLinkFromNotification(
  notif: AppNotification,
  roleHint?: UserRole
): PushNavigationPayload {
  return buildPushNavigationMetadata({
    eventType: notif.type,
    rideId: notif.rideId,
    tripId: notif.scheduledTripId,
    bookingId: notif.scheduledBookingId,
    chatId: notif.scheduledChatId,
    userRole: roleHint,
  });
}

export function stripPushDeepLinkSearchParams(search: string): string {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const keysToDelete = [
    'pm_screen',
    'pm_type',
    'pm_role',
    'screen',
    'tripId',
    'bookingId',
    'rideId',
    'chatId',
    'scheduledTripId',
    'scheduledBookingId',
    'scheduledChatId',
  ];
  keysToDelete.forEach((k) => params.delete(k));
  const next = params.toString();
  return next ? `/?${next}` : '/';
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function persistPendingDeepLink(
  payload: PushNavigationPayload,
  storage?: StorageLike | null,
  nowMs = Date.now()
): void {
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.sessionStorage
        : null;
  if (!targetStorage) return;
  try {
    targetStorage.setItem(
      PENDING_DEEP_LINK_STORAGE_KEY,
      JSON.stringify({
        ...payload,
        receivedAtMs: nowMs,
      })
    );
  } catch {
    // Ignore storage quota / restricted iframe errors
  }
}

export function readPendingDeepLink(
  storage?: StorageLike | null,
  nowMs = Date.now()
): PushNavigationPayload | null {
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.sessionStorage
        : null;
  if (!targetStorage) return null;
  try {
    const raw = targetStorage.getItem(PENDING_DEEP_LINK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PushNavigationPayload;
    if (!parsed || typeof parsed !== 'object') {
      targetStorage.removeItem(PENDING_DEEP_LINK_STORAGE_KEY);
      return null;
    }
    if (
      typeof parsed.receivedAtMs === 'number' &&
      nowMs - parsed.receivedAtMs > PENDING_DEEP_LINK_TTL_MS
    ) {
      targetStorage.removeItem(PENDING_DEEP_LINK_STORAGE_KEY);
      return null;
    }
    const normalized = parsePushDeepLinkFromEvent(parsed);
    if (!normalized) {
      targetStorage.removeItem(PENDING_DEEP_LINK_STORAGE_KEY);
      return null;
    }
    return normalized;
  } catch {
    return null;
  }
}

export function clearPendingDeepLink(storage?: StorageLike | null): void {
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.sessionStorage
        : null;
  if (!targetStorage) return;
  try {
    targetStorage.removeItem(PENDING_DEEP_LINK_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export interface DeepLinkHydrationState {
  ridesLoaded: boolean;
  openRidesLoaded: boolean;
  scheduledTripsLoaded: boolean;
  scheduledBookingsLoaded: boolean;
  scheduledChatsLoaded: boolean;
}

export type DeepLinkEvaluationResult =
  | { status: 'wait_for_hydration' }
  | { status: 'switch_role'; nextRole: 'passenger' | 'driver' }
  | {
      status: 'ready';
      passengerTab?: 'home' | 'scheduled' | 'history' | 'notifications' | 'profile';
      driverTab?: 'operation' | 'scheduled' | 'earnings' | 'vehicle' | 'notifications' | 'profile';
      focusScheduled?: { tripId?: string; bookingId?: string; chatId?: string };
      focusRideChatRideId?: string;
      fallbackNotice?: string;
    }
  | {
      status: 'denied';
      passengerTab?: 'home' | 'scheduled' | 'notifications';
      driverTab?: 'operation' | 'scheduled' | 'notifications';
      fallbackNotice: string;
    };

/**
 * Evaluates permissions, role compatibility, initial snapshot hydration, and
 * target document existence before navigating to any ride, booking, trip, or chat.
 */
export function evaluateDeepLinkAccessAndTarget(params: {
  payload: PushNavigationPayload;
  uid: string;
  activeRole: UserRole;
  canSwitchMode: boolean;
  hydration: DeepLinkHydrationState;
  rides: Ride[];
  openRides: Ride[];
  scheduledTrips: ScheduledTrip[];
  scheduledBookings: ScheduledTripBooking[];
  scheduledChats: ScheduledTripChat[];
}): DeepLinkEvaluationResult {
  const {
    payload,
    uid,
    activeRole,
    canSwitchMode,
    hydration,
    rides,
    openRides,
    scheduledTrips,
    scheduledBookings,
    scheduledChats,
  } = params;

  const targetRole = payload.userRole;

  if (targetRole === 'passenger' || targetRole === 'driver') {
    if (activeRole !== targetRole) {
      if (canSwitchMode) {
        return { status: 'switch_role', nextRole: targetRole };
      }
      return {
        status: 'denied',
        passengerTab: activeRole === 'passenger' ? 'home' : undefined,
        driverTab: activeRole === 'driver' ? 'operation' : undefined,
        fallbackNotice:
          'Esta notificação pertence a outro perfil de usuário e não pode ser aberta nesta conta.',
      };
    }
  }

  const effectiveRole: 'passenger' | 'driver' | 'admin' =
    activeRole === 'driver' ? 'driver' : activeRole === 'admin' ? 'admin' : 'passenger';

  if (effectiveRole === 'admin') {
    if (canSwitchMode) {
      if (
        payload.screen === 'driver_operation' ||
        payload.screen === 'driver_ride_chat' ||
        payload.screen === 'scheduled_driver_trips' ||
        payload.screen === 'scheduled_driver_trip_detail'
      ) {
        return { status: 'switch_role', nextRole: 'driver' };
      }
      if (
        payload.screen === 'passenger_home' ||
        payload.screen === 'passenger_ride_chat' ||
        payload.screen === 'scheduled_search' ||
        payload.screen === 'scheduled_bookings' ||
        payload.screen === 'scheduled_booking_detail'
      ) {
        return { status: 'switch_role', nextRole: 'passenger' };
      }
    }
    return { status: 'ready' };
  }

  // Scheduled Chat
  if (payload.screen === 'scheduled_chat') {
    if (!hydration.scheduledChatsLoaded) {
      return { status: 'wait_for_hydration' };
    }
    const chat = scheduledChats.find(
      (c) =>
        (payload.chatId && c.id === payload.chatId) ||
        (payload.bookingId && c.bookingId === payload.bookingId) ||
        (payload.tripId &&
          c.tripId === payload.tripId &&
          (c.passengerId === uid || c.driverId === uid))
    );
    if (!chat) {
      return {
        status: 'ready',
        passengerTab: effectiveRole === 'passenger' ? 'scheduled' : undefined,
        driverTab: effectiveRole === 'driver' ? 'scheduled' : undefined,
        fallbackNotice:
          'Esta conversa ou viagem agendada já foi encerrada ou removida após 24 horas.',
      };
    }
    if (chat.passengerId !== uid && chat.driverId !== uid) {
      return {
        status: 'denied',
        passengerTab: effectiveRole === 'passenger' ? 'scheduled' : undefined,
        driverTab: effectiveRole === 'driver' ? 'scheduled' : undefined,
        fallbackNotice: 'Você não tem permissão para acessar esta conversa.',
      };
    }
    return {
      status: 'ready',
      passengerTab: effectiveRole === 'passenger' ? 'scheduled' : undefined,
      driverTab: effectiveRole === 'driver' ? 'scheduled' : undefined,
      focusScheduled: {
        tripId: chat.tripId,
        bookingId: chat.bookingId,
        chatId: chat.id,
      },
    };
  }

  // Passenger Scheduled Booking Detail / List
  if (
    payload.screen === 'scheduled_booking_detail' ||
    payload.screen === 'scheduled_bookings'
  ) {
    if (effectiveRole !== 'passenger') {
      if (canSwitchMode) return { status: 'switch_role', nextRole: 'passenger' };
      return {
        status: 'denied',
        driverTab: 'operation',
        fallbackNotice: 'Esta reserva pertence ao perfil de passageiro.',
      };
    }
    if (!hydration.scheduledBookingsLoaded) {
      return { status: 'wait_for_hydration' };
    }
    if (!payload.bookingId && !payload.tripId) {
      return { status: 'ready', passengerTab: 'scheduled' };
    }
    const booking = scheduledBookings.find(
      (b) =>
        (payload.bookingId && b.id === payload.bookingId) ||
        (payload.tripId && b.tripId === payload.tripId && b.passengerId === uid)
    );
    if (!booking) {
      return {
        status: 'ready',
        passengerTab: 'scheduled',
        fallbackNotice:
          'Esta reserva ou viagem agendada já foi encerrada ou removida após 24 horas.',
      };
    }
    if (booking.passengerId !== uid) {
      return {
        status: 'denied',
        passengerTab: 'scheduled',
        fallbackNotice: 'Você não tem permissão para acessar esta reserva.',
      };
    }
    return {
      status: 'ready',
      passengerTab: 'scheduled',
      focusScheduled: {
        tripId: booking.tripId,
        bookingId: booking.id,
        chatId: payload.chatId,
      },
    };
  }

  // Driver Scheduled Trip Detail / List
  if (
    payload.screen === 'scheduled_driver_trip_detail' ||
    payload.screen === 'scheduled_driver_trips'
  ) {
    if (effectiveRole !== 'driver') {
      if (canSwitchMode) return { status: 'switch_role', nextRole: 'driver' };
      return {
        status: 'denied',
        passengerTab: 'home',
        fallbackNotice: 'Esta viagem pertence ao painel do motorista.',
      };
    }
    if (!hydration.scheduledTripsLoaded || !hydration.scheduledBookingsLoaded) {
      return { status: 'wait_for_hydration' };
    }
    if (!payload.tripId) {
      return { status: 'ready', driverTab: 'scheduled' };
    }
    const trip = scheduledTrips.find((t) => t.id === payload.tripId);
    if (!trip) {
      return {
        status: 'ready',
        driverTab: 'scheduled',
        fallbackNotice:
          'Esta viagem agendada já foi encerrada ou removida após 24 horas.',
      };
    }
    if (trip.driverId !== uid) {
      return {
        status: 'denied',
        driverTab: 'scheduled',
        fallbackNotice: 'Apenas o motorista responsável pode visualizar esta viagem.',
      };
    }
    return {
      status: 'ready',
      driverTab: 'scheduled',
      focusScheduled: {
        tripId: trip.id,
        bookingId: payload.bookingId,
        chatId: payload.chatId,
      },
    };
  }

  // Scheduled Search (Public trip link)
  if (payload.screen === 'scheduled_search') {
    if (!hydration.scheduledTripsLoaded) {
      return { status: 'wait_for_hydration' };
    }
    if (!payload.tripId) {
      return {
        status: 'ready',
        passengerTab: effectiveRole === 'passenger' ? 'scheduled' : undefined,
        driverTab: effectiveRole === 'driver' ? 'scheduled' : undefined,
      };
    }
    const trip = scheduledTrips.find((t) => t.id === payload.tripId);
    if (!trip || trip.status === 'cancelled' || trip.status === 'expired' || trip.status === 'completed') {
      return {
        status: 'ready',
        passengerTab: effectiveRole === 'passenger' ? 'scheduled' : undefined,
        driverTab: effectiveRole === 'driver' ? 'scheduled' : undefined,
        fallbackNotice:
          'Esta viagem agendada não está mais disponível para novas reservas.',
      };
    }
    return {
      status: 'ready',
      passengerTab: effectiveRole === 'passenger' ? 'scheduled' : undefined,
      driverTab: effectiveRole === 'driver' ? 'scheduled' : undefined,
      focusScheduled: { tripId: trip.id },
    };
  }

  // On-demand Ride Chat
  if (payload.screen === 'passenger_ride_chat' || payload.screen === 'driver_ride_chat') {
    if (!hydration.ridesLoaded) {
      return { status: 'wait_for_hydration' };
    }
    const ride = payload.rideId ? rides.find((r) => r.id === payload.rideId) : undefined;
    if (!ride) {
      return {
        status: 'ready',
        passengerTab: effectiveRole === 'passenger' ? 'home' : undefined,
        driverTab: effectiveRole === 'driver' ? 'operation' : undefined,
        fallbackNotice: 'Esta corrida não está mais disponível ou expirou do histórico.',
      };
    }
    if (ride.passengerId !== uid && ride.driverId !== uid) {
      return {
        status: 'denied',
        passengerTab: effectiveRole === 'passenger' ? 'home' : undefined,
        driverTab: effectiveRole === 'driver' ? 'operation' : undefined,
        fallbackNotice: 'Você não tem permissão para acessar esta corrida.',
      };
    }
    if (!isRideChatAvailable(ride)) {
      return {
        status: 'ready',
        passengerTab: effectiveRole === 'passenger' ? 'home' : undefined,
        driverTab: effectiveRole === 'driver' ? 'operation' : undefined,
        fallbackNotice:
          'O chat desta corrida foi encerrado após a conclusão ou cancelamento.',
      };
    }
    return {
      status: 'ready',
      passengerTab: effectiveRole === 'passenger' ? 'home' : undefined,
      driverTab: effectiveRole === 'driver' ? 'operation' : undefined,
      focusRideChatRideId: ride.id,
    };
  }

  // On-demand Passenger Home / Driver Operation
  if (payload.screen === 'passenger_home' || payload.screen === 'driver_operation') {
    if (payload.rideId) {
      const needsOpenRides =
        effectiveRole === 'driver' && payload.type === 'ride_requested';
      if (!hydration.ridesLoaded || (needsOpenRides && !hydration.openRidesLoaded)) {
        return { status: 'wait_for_hydration' };
      }

      const ownRide = rides.find((r) => r.id === payload.rideId);
      const openRide = needsOpenRides
        ? openRides.find((r) => r.id === payload.rideId)
        : undefined;

      if (!ownRide && !openRide) {
        return {
          status: 'ready',
          passengerTab: effectiveRole === 'passenger' ? 'home' : undefined,
          driverTab: effectiveRole === 'driver' ? 'operation' : undefined,
          fallbackNotice:
            payload.type === 'ride_requested'
              ? 'Esta solicitação de corrida já foi atendida ou expirou.'
              : 'Esta corrida não está mais disponível ou expirou do histórico.',
        };
      }
      if (ownRide && ownRide.passengerId !== uid && ownRide.driverId !== uid) {
        return {
          status: 'denied',
          passengerTab: effectiveRole === 'passenger' ? 'home' : undefined,
          driverTab: effectiveRole === 'driver' ? 'operation' : undefined,
          fallbackNotice: 'Você não tem permissão para acessar esta corrida.',
        };
      }
    }

    return {
      status: 'ready',
      passengerTab: effectiveRole === 'passenger' ? 'home' : undefined,
      driverTab: effectiveRole === 'driver' ? 'operation' : undefined,
    };
  }

  return {
    status: 'ready',
    passengerTab: effectiveRole === 'passenger' ? 'notifications' : undefined,
    driverTab: effectiveRole === 'driver' ? 'notifications' : undefined,
  };
}
