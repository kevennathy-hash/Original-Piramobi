/**
 * OneSignal Push Service for PiraMobi Beta (Cloudflare Workers + Median.co Android + Web/PWA).
 *
 * Security rule: NEVER place ONESIGNAL_REST_API_KEY in frontend code.
 * All push deliveries go through the secure server endpoint `/api/onesignal/send`
 * (Cloudflare Worker in production, Express route in local dev).
 */

import type {
  FirebaseMonitoringResponse,
  MonitoringPeriod,
  UserRole,
} from '../types';
import { auth } from '../firebase/config';
import {
  isMedianApp,
  logoutMedianOneSignal,
  syncMedianOneSignalIdentity,
  updateMedianOneSignalTags,
} from './medianBridge';
import type { PushTargetAudience } from './oneSignalTargeting';
import { lockPushInStorage } from '../utils/pushLock';
import {
  buildPushNavigationMetadata,
  type PushNavigationScreen,
} from '../utils/pushDeepLink';

export type { PushTargetAudience } from './oneSignalTargeting';

export type RidePushEventType =
  | 'ride_requested'
  | 'ride_accepted'
  | 'driver_arriving'
  | 'driver_nearby'
  | 'driver_arrived'
  | 'ride_started'
  | 'ride_completed'
  | 'ride_cancelled'
  | 'ride_chat'
  | 'driver_approved'
  | 'moderation_notice'
  | 'commission_confirmed'
  | 'scheduled_trip_booked'
  | 'scheduled_trip_booking_cancelled'
  | 'scheduled_trip_cancelled'
  | 'scheduled_trip_updated'
  | 'scheduled_trip_started'
  | 'scheduled_trip_completed'
  | 'scheduled_trip_chat'
  | 'scheduled_ticket_issued'
  | 'scheduled_ticket_validated'
  | 'broadcast'
  | 'test';

export interface OneSignalDispatchPayload {
  eventType: RidePushEventType;
  title: string;
  body: string;
  externalUserIds?: string[];
  targetRole?: UserRole;
  targetAudience?: PushTargetAudience;
  rideId?: string;
  tripId?: string;
  bookingId?: string;
  chatId?: string;
  screen?: PushNavigationScreen;
  targetUrl?: string;
  userRole?: UserRole;
  idempotencyKey?: string;
}

export interface OneSignalDispatchResult {
  ok: boolean;
  delivered?: boolean;
  id?: string;
  recipients?: number;
  error?: string;
}

interface OneSignalWebSDK {
  init: (config: Record<string, unknown>) => Promise<void>;
  login: (externalId: string) => Promise<void>;
  logout: () => Promise<void>;
  User?: {
    addTags?: (tags: Record<string, string>) => Promise<void> | void;
    PushSubscription?: {
      id?: string | null;
      optedIn?: boolean;
      optIn?: () => Promise<void>;
    };
  };
  Notifications?: {
    permission?: boolean;
    requestPermission?: () => Promise<void>;
    addEventListener?: (
      event: 'click',
      listener: (eventPayload: Record<string, unknown>) => void
    ) => void;
    removeEventListener?: (
      event: 'click',
      listener: (eventPayload: Record<string, unknown>) => void
    ) => void;
  };
}

declare global {
  interface Window {
    OneSignal?: OneSignalWebSDK;
    OneSignalDeferred?: Array<(oneSignal: OneSignalWebSDK) => void | Promise<void>>;
  }
}

const dispatchedKeys = new Set<string>();
let webSdkInitPromise: Promise<OneSignalWebSDK | null> | null = null;
let activeWebClickListener: ((payload: Record<string, unknown>) => void) | null = null;
const bufferedWebClickEvents: Record<string, unknown>[] = [];
let webClickListenerAttached = false;

export function registerOneSignalPushClickListener(
  onClick: (payload: Record<string, unknown>) => void
): () => void {
  activeWebClickListener = onClick;
  while (bufferedWebClickEvents.length > 0) {
    const ev = bufferedWebClickEvents.shift();
    if (ev) {
      try {
        onClick(ev);
      } catch {
        // ignore replay errors
      }
    }
  }
  return () => {
    if (activeWebClickListener === onClick) {
      activeWebClickListener = null;
    }
  };
}

export const PUBLIC_ONESIGNAL_APP_ID = '7297a4aa-e120-4cf3-8a74-3c77376d80b2';

export function getPublicOneSignalAppId(): string {
  const envId =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_ONESIGNAL_APP_ID as string | undefined)
      : undefined;
  if (!envId || envId === 'SEU_ONESIGNAL_APP_ID') return PUBLIC_ONESIGNAL_APP_ID;
  return envId.trim();
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Converts any deterministic string into a valid RFC 4122 UUID v4 format required by OneSignal's
 * `external_id` / `idempotency_key` API parameter.
 */
export function toOneSignalUuid(input: string): string {
  const clean = input.trim();
  if (UUID_REGEX.test(clean)) return clean.toLowerCase();
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x243f6a88;
  let h4 = 0xb7e15162;
  for (let i = 0; i < clean.length; i++) {
    const c = clean.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x01000193);
    h3 = Math.imul(h3 ^ (c * 31 + i), 0x01000193);
    h4 = Math.imul(h4 ^ (c * 131 + i), 0x01000193);
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  const raw = `${hex(h1)}${hex(h2)}${hex(h3)}${hex(h4)}`;
  const variantNibble = ((parseInt(raw[16], 16) & 0x3) | 0x8).toString(16);
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-4${raw.slice(13, 16)}-${variantNibble}${raw.slice(17, 20)}-${raw.slice(20, 32)}`;
}

export function buildPushIdempotencyKey(
  eventType: RidePushEventType,
  rideId?: string,
  targetId?: string
): string {
  const safeRide = (rideId || 'general').replace(/[^a-zA-Z0-9_-]/g, '');
  const safeTarget = (targetId || 'all').replace(/[^a-zA-Z0-9_-]/g, '');
  return `piramobi_${eventType}_${safeRide}_${safeTarget}`;
}

export function shouldSkipDuplicatePush(idempotencyKey: string): boolean {
  if (!idempotencyKey) return false;
  if (dispatchedKeys.has(idempotencyKey)) return true;
  dispatchedKeys.add(idempotencyKey);
  if (dispatchedKeys.size > 200) {
    const first = dispatchedKeys.values().next().value;
    if (first) dispatchedKeys.delete(first);
  }
  return false;
}

export function clearPushDeduplicationCache(): void {
  dispatchedKeys.clear();
}

/**
 * Lazily loads and initializes OneSignal Web SDK v16 when running in a standard
 * HTTPS browser / PWA (outside Median.co native WebView).
 * Fails gracefully on local preview / restricted iframe environments without throwing.
 */
export async function ensureOneSignalWebSdk(): Promise<OneSignalWebSDK | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  if (isMedianApp()) return null;

  const isLocalHost =
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  if (window.location.protocol !== 'https:' && !isLocalHost) {
    return null;
  }

  if (webSdkInitPromise) return webSdkInitPromise;

  webSdkInitPromise = new Promise<OneSignalWebSDK | null>((resolve) => {
    const appId = getPublicOneSignalAppId();
    if (!appId) {
      resolve(null);
      return;
    }

    const timeout = window.setTimeout(() => resolve(null), 8000);

    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal) => {
      try {
        await OneSignal.init({
          appId,
          allowLocalhostAsSecureOrigin: true,
          serviceWorkerPath: 'push/onesignal/OneSignalSDKWorker.js',
          serviceWorkerParam: { scope: '/push/onesignal/' },
        });
        if (!webClickListenerAttached && OneSignal.Notifications?.addEventListener) {
          webClickListenerAttached = true;
          OneSignal.Notifications.addEventListener('click', (eventPayload) => {
            const safePayload =
              eventPayload && typeof eventPayload === 'object' ? eventPayload : {};
            if (activeWebClickListener) {
              activeWebClickListener(safePayload);
            } else {
              bufferedWebClickEvents.push(safePayload);
              if (bufferedWebClickEvents.length > 10) {
                bufferedWebClickEvents.shift();
              }
            }
          });
        }
        window.clearTimeout(timeout);
        resolve(OneSignal);
      } catch {
        window.clearTimeout(timeout);
        resolve(null);
      }
    });

    if (!document.querySelector('script[data-piramobi-onesignal-sdk="true"]')) {
      const script = document.createElement('script');
      script.src = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
      script.defer = true;
      script.async = true;
      script.dataset.piramobiOnesignalSdk = 'true';
      script.onerror = () => {
        window.clearTimeout(timeout);
        resolve(null);
      };
      document.head.appendChild(script);
    }
  });

  return webSdkInitPromise;
}

/**
 * Syncs the authenticated Firebase user with OneSignal.
 * - Inside Median.co Android APK: uses Median Native OneSignal SDK Bridge.
 * - In standard browser / PWA: initializes OneSignal Web SDK v16, binds external_id, and sets role tags.
 */
export async function syncOneSignalUser(params: {
  uid: string;
  role: UserRole;
  online?: boolean;
}): Promise<{ channel: 'median_native' | 'web'; synced: boolean; subscriptionId: string | null }> {
  if (isMedianApp()) {
    const res = await syncMedianOneSignalIdentity({
      uid: params.uid,
      role: params.role,
      city: 'pirapemas-ma',
      online: params.online,
    });
    if (res.synced) {
      lockPushInStorage();
    }
    return {
      channel: 'median_native',
      synced: res.synced,
      subscriptionId: res.subscriptionId,
    };
  }

  const sdk = await ensureOneSignalWebSdk();
  if (!sdk) {
    return {
      channel: 'web',
      synced: false,
      subscriptionId: null,
    };
  }

  try {
    await sdk.login(params.uid);
    await sdk.User?.addTags?.({
      role: params.role,
      city: 'pirapemas-ma',
      app: 'piramobi-beta',
      driver_online: params.role === 'driver' && params.online ? 'true' : 'false',
    });
    if (
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'
    ) {
      lockPushInStorage();
      if (sdk.User?.PushSubscription?.optedIn === false) {
        await sdk.User.PushSubscription.optIn?.();
      }
    }
    const subId = sdk.User?.PushSubscription?.id || null;
    return {
      channel: 'web',
      synced: true,
      subscriptionId: subId && subId.length >= 8 ? subId : null,
    };
  } catch {
    return {
      channel: 'web',
      synced: false,
      subscriptionId: null,
    };
  }
}

/**
 * Requests push notification permission on both Median Android and Web/PWA.
 */
export async function requestOneSignalPushPermission(): Promise<{
  granted: boolean;
  subscriptionId: string | null;
}> {
  if (isMedianApp()) {
    const bridge = typeof window !== 'undefined' ? window.median || window.gonative : null;
    try {
      bridge?.onesignal?.register?.();
      const info = bridge?.onesignal?.onesignalInfo
        ? await bridge.onesignal.onesignalInfo()
        : null;
      const subId = info?.subscription?.id || info?.oneSignalUserId || null;
      lockPushInStorage();
      return { granted: true, subscriptionId: subId };
    } catch {
      return { granted: false, subscriptionId: null };
    }
  }

  const sdk = await ensureOneSignalWebSdk();
  if (sdk?.Notifications?.requestPermission) {
    try {
      await sdk.Notifications.requestPermission();
      await sdk.User?.PushSubscription?.optIn?.();
      const granted =
        sdk.Notifications.permission === true ||
        (typeof Notification !== 'undefined' && Notification.permission === 'granted');
      if (granted) lockPushInStorage();
      const subId = sdk.User?.PushSubscription?.id || null;
      return { granted, subscriptionId: subId && subId.length >= 8 ? subId : null };
    } catch {
      // Fallback to native Notification API below
    }
  }

  if (typeof window !== 'undefined' && 'Notification' in window) {
    try {
      const perm =
        Notification.permission === 'granted'
          ? 'granted'
          : await Notification.requestPermission();
      const granted = perm === 'granted';
      if (granted) lockPushInStorage();
      return { granted, subscriptionId: null };
    } catch {
      return { granted: false, subscriptionId: null };
    }
  }

  return { granted: false, subscriptionId: null };
}

/**
 * Keeps the `driver_online` segmentation tag synchronized on Median Android and Web/PWA
 * so ride alerts and admin broadcasts can target online drivers accurately.
 */
export async function updateDriverOnlinePushTag(online: boolean): Promise<void> {
  const value = online ? 'true' : 'false';
  if (isMedianApp()) {
    updateMedianOneSignalTags({ driver_online: value });
    return;
  }
  const sdk = await ensureOneSignalWebSdk();
  try {
    await sdk?.User?.addTags?.({ driver_online: value });
  } catch {
    // Non-blocking tag sync
  }
}

export function clearOneSignalUser(): void {
  if (isMedianApp()) {
    logoutMedianOneSignal();
    return;
  }
  if (typeof window !== 'undefined' && window.OneSignal?.logout) {
    window.OneSignal.logout().catch(() => {});
  }
}

async function buildAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const token = await auth.currentUser?.getIdToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Non-blocking when in sandbox/offline mode
  }
  return headers;
}

/**
 * Sends a push notification through the secure backend route (`/api/onesignal/send`).
 * Deduplicates by `idempotencyKey` to prevent duplicate notifications for the same ride event.
 */
export async function dispatchOneSignalPush(
  payload: OneSignalDispatchPayload
): Promise<OneSignalDispatchResult> {
  const isUniqueSend = payload.eventType === 'test' || payload.eventType === 'broadcast';
  const nav = buildPushNavigationMetadata({
    eventType: payload.eventType,
    rideId: payload.rideId,
    tripId: payload.tripId,
    bookingId: payload.bookingId,
    chatId: payload.chatId,
    screen: payload.screen,
    targetUrl: payload.targetUrl,
    userRole: payload.userRole || payload.targetRole,
  });
  const entityRef = nav.chatId || nav.bookingId || nav.tripId || nav.rideId;
  const key =
    payload.idempotencyKey ||
    (isUniqueSend
      ? `piramobi_${payload.eventType}_${Date.now()}`
      : buildPushIdempotencyKey(
          payload.eventType,
          entityRef,
          payload.externalUserIds?.[0] || payload.targetAudience || payload.targetRole
        ));

  if (!isUniqueSend && shouldSkipDuplicatePush(key)) {
    return { ok: true, delivered: false };
  }

  try {
    const headers = await buildAuthHeaders();
    const res = await fetch('/api/onesignal/send', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ...payload,
        screen: nav.screen,
        targetUrl: nav.targetUrl,
        ...(nav.tripId ? { tripId: nav.tripId } : {}),
        ...(nav.bookingId ? { bookingId: nav.bookingId } : {}),
        ...(nav.rideId ? { rideId: nav.rideId } : {}),
        ...(nav.chatId ? { chatId: nav.chatId } : {}),
        ...(nav.userRole ? { userRole: nav.userRole } : {}),
        idempotencyKey: toOneSignalUuid(key),
      }),
    });

    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      id?: string;
      recipients?: number;
      error?: string;
    };

    if (!res.ok || !json.ok) {
      return {
        ok: false,
        delivered: false,
        error: json.error || `Falha no envio OneSignal (HTTP ${res.status}).`,
      };
    }

    return {
      ok: true,
      delivered: true,
      id: json.id,
      recipients: json.recipients,
    };
  } catch (err) {
    return {
      ok: false,
      delivered: false,
      error: err instanceof Error ? err.message : 'Erro de rede ao acionar OneSignal.',
    };
  }
}

export async function fetchFirebaseMonitoringMetrics(
  period: MonitoringPeriod
): Promise<FirebaseMonitoringResponse> {
  const headers = await buildAuthHeaders();
  if (!headers.Authorization) {
    return {
      ok: true,
      period,
      fetchedAt: new Date().toISOString(),
      projectId: 'round-inkwell-p83d0',
      cloudMonitoringConfigured: false,
      cloudMonitoringError:
        'Sessão Firebase Auth do administrador não autenticada neste ambiente. Entre como administrador no Firebase para consultar métricas oficiais do Google Cloud Monitoring.',
      reads: { available: false, value: null, reason: 'Métrica indisponível' },
      writes: { available: false, value: null, reason: 'Métrica indisponível' },
      deletes: { available: false, value: null, reason: 'Métrica indisponível' },
      storageBytes: { available: false, value: null, reason: 'Métrica indisponível' },
      timeSeries: [],
      quotas: {
        planLabel: 'Referência Spark / Free Tier Firestore',
        dailyReadLimit: 50000,
        dailyWriteLimit: 20000,
        dailyDeleteLimit: 20000,
        storageLimitBytes: 1024 * 1024 * 1024,
        readUtilizationPercent: null,
        writeUtilizationPercent: null,
        deleteUtilizationPercent: null,
        storageUtilizationPercent: null,
      },
    };
  }

  try {
    const res = await fetch(`/api/firebase/monitoring?period=${encodeURIComponent(period)}`, {
      method: 'GET',
      headers,
    });
    const json = (await res.json().catch(() => null)) as
      | (FirebaseMonitoringResponse & { error?: string })
      | null;
    if (!res.ok || !json || !json.ok) {
      return {
        ok: false,
        period,
        fetchedAt: new Date().toISOString(),
        projectId: 'round-inkwell-p83d0',
        cloudMonitoringConfigured: false,
        cloudMonitoringError:
          json?.error || `Erro ao consultar monitoramento no servidor (HTTP ${res.status}).`,
        reads: { available: false, value: null, reason: 'Métrica indisponível' },
        writes: { available: false, value: null, reason: 'Métrica indisponível' },
        deletes: { available: false, value: null, reason: 'Métrica indisponível' },
        storageBytes: { available: false, value: null, reason: 'Métrica indisponível' },
        timeSeries: [],
        quotas: {
          planLabel: 'Referência Spark / Free Tier Firestore',
          dailyReadLimit: 50000,
          dailyWriteLimit: 20000,
          dailyDeleteLimit: 20000,
          storageLimitBytes: 1024 * 1024 * 1024,
          readUtilizationPercent: null,
          writeUtilizationPercent: null,
          deleteUtilizationPercent: null,
          storageUtilizationPercent: null,
        },
      };
    }
    return json;
  } catch (err) {
    return {
      ok: false,
      period,
      fetchedAt: new Date().toISOString(),
      projectId: 'round-inkwell-p83d0',
      cloudMonitoringConfigured: false,
      cloudMonitoringError:
        err instanceof Error ? err.message : 'Erro de rede ao consultar monitoramento do Firebase.',
      reads: { available: false, value: null, reason: 'Métrica indisponível' },
      writes: { available: false, value: null, reason: 'Métrica indisponível' },
      deletes: { available: false, value: null, reason: 'Métrica indisponível' },
      storageBytes: { available: false, value: null, reason: 'Métrica indisponível' },
      timeSeries: [],
      quotas: {
        planLabel: 'Referência Spark / Free Tier Firestore',
        dailyReadLimit: 50000,
        dailyWriteLimit: 20000,
        dailyDeleteLimit: 20000,
        storageLimitBytes: 1024 * 1024 * 1024,
        readUtilizationPercent: null,
        writeUtilizationPercent: null,
        deleteUtilizationPercent: null,
        storageUtilizationPercent: null,
      },
    };
  }
}
