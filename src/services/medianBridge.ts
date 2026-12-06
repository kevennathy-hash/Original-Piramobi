/**
 * Median.co (antigo GoNative) — Official JavaScript Bridge Wrapper.
 * Safely detects Median Android/iOS native WebView and falls back gracefully
 * when running in standard mobile/desktop browsers.
 */

export interface MedianOneSignalInfo {
  oneSignalUserId?: string;
  oneSignalPushToken?: string;
  oneSignalSubscribed?: boolean;
  subscription?: {
    id?: string;
    token?: string;
    optedIn?: boolean;
  };
}

interface MedianGlobal {
  statusbar?: {
    set: (opts: { style?: 'light' | 'dark'; color?: string; overlay?: boolean }) => void;
  };
  window?: {
    open: (opts: { url: string; mode?: 'external' | 'appbrowser' | 'internal' }) => void;
  };
  permissions?: {
    status: (permissions: string[]) => Promise<Record<string, string>>;
  };
  onesignal?: {
    register?: () => void;
    login?: (externalId: string) => void;
    logout?: () => void;
    onesignalInfo?: () => Promise<MedianOneSignalInfo>;
    tags?: {
      setTags?: (opts: { tags: Record<string, string> }) => void;
      deleteTags?: (opts: { tags: string[] }) => void;
    };
  };
  android?: {
    screen?: {
      keepScreenOn?: () => void;
      keepScreenNormal?: () => void;
    };
  };
  backgroundLocation?: {
    start?: (opts?: {
      callbackFunction?: string;
      callback?: (data: MedianBackgroundLocationPayload) => void;
      iosBackgroundIndicator?: boolean;
      iosPauseAutomatically?: boolean;
      iosDistanceFilter?: number;
      iosDesiredAccuracy?: 'best' | 'nearestTenMeters' | 'hundredMeters';
      androidInterval?: number;
      androidFastestInterval?: number;
      androidNotificationTitle?: string;
      androidNotificationText?: string;
    }) => void;
    stop?: () => void;
  };
}

export interface MedianBackgroundLocationPayload {
  latitude?: number;
  longitude?: number;
  lat?: number;
  lng?: number;
  accuracy?: number;
  speed?: number;
  heading?: number;
  timestamp?: number;
}

declare global {
  interface Window {
    median?: MedianGlobal;
    gonative?: MedianGlobal;
    median_onesignal_info?: (info: MedianOneSignalInfo) => void;
    median_onesignal_push_opened?: (payload: Record<string, unknown>) => void;
    gonative_onesignal_push_opened?: (payload: Record<string, unknown>) => void;
    median_geolocation?: (payload: MedianBackgroundLocationPayload) => void;
    gonative_geolocation?: (payload: MedianBackgroundLocationPayload) => void;
  }
}

export function getMedianBridge(): MedianGlobal | null {
  if (typeof window === 'undefined') return null;
  return window.median || window.gonative || null;
}

let activeMedianPushListener: ((payload: Record<string, unknown>) => void) | null = null;
const bufferedMedianPushPayloads: Record<string, unknown>[] = [];
let medianGlobalHookAttached = false;

function ensureMedianPushOpenHooksAttached(): void {
  if (typeof window === 'undefined' || medianGlobalHookAttached) return;
  const handler = (payload: Record<string, unknown>) => {
    try {
      window.focus?.();
      const safePayload = payload && typeof payload === 'object' ? payload : {};
      if (activeMedianPushListener) {
        activeMedianPushListener(safePayload);
      } else {
        bufferedMedianPushPayloads.push(safePayload);
        if (bufferedMedianPushPayloads.length > 10) {
          bufferedMedianPushPayloads.shift();
        }
      }
    } catch {
      // ignore bridge callback errors
    }
  };
  window.median_onesignal_push_opened = handler;
  window.gonative_onesignal_push_opened = handler;
  medianGlobalHookAttached = true;
}

if (typeof window !== 'undefined') {
  ensureMedianPushOpenHooksAttached();
}

export function registerMedianPushOpenHandlers(
  onOpened?: (payload: Record<string, unknown>) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  ensureMedianPushOpenHooksAttached();
  if (!onOpened) {
    return () => {};
  }
  activeMedianPushListener = onOpened;
  while (bufferedMedianPushPayloads.length > 0) {
    const next = bufferedMedianPushPayloads.shift();
    if (next) {
      try {
        onOpened(next);
      } catch {
        // ignore listener replay errors
      }
    }
  }
  return () => {
    if (activeMedianPushListener === onOpened) {
      activeMedianPushListener = null;
    }
  };
}

export function isMedianApp(userAgent?: string): boolean {
  if (typeof window !== 'undefined' && (window.median || window.gonative)) {
    return true;
  }
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  return /median|gonative/i.test(ua);
}

/**
 * Configures Android/iOS native status bar when running inside Median.co.
 */
export function configureMedianStatusBar(
  opts: { style?: 'light' | 'dark'; color?: string; overlay?: boolean } = {
    style: 'dark',
    color: '#FFFFFF',
    overlay: false,
  }
): boolean {
  const bridge = getMedianBridge();
  if (!bridge?.statusbar?.set) return false;
  try {
    bridge.statusbar.set(opts);
    return true;
  } catch {
    return false;
  }
}

/**
 * Opens external navigation apps (Google Maps, Waze, WhatsApp) outside the
 * Median WebView so Android launches the native app cleanly.
 */
export function openExternalUrl(url: string): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  const bridge = getMedianBridge();
  if (bridge?.window?.open) {
    try {
      bridge.window.open({ url, mode: 'external' });
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof window !== 'undefined') {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
    return true;
  }
  return false;
}

/**
 * Extracts a normalized OneSignal device/subscription ID from Median's native SDK response.
 */
export function extractMedianOneSignalId(info: MedianOneSignalInfo | null | undefined): string | null {
  if (!info) return null;
  const id = info.subscription?.id || info.oneSignalUserId || info.subscription?.token || info.oneSignalPushToken;
  if (typeof id !== 'string') return null;
  const trimmed = id.trim();
  return trimmed.length >= 8 ? trimmed : null;
}

/**
 * Associates the authenticated Firebase user with Median's native OneSignal SDK
 * and sets role/city tags for segmented push notifications.
 */
export async function syncMedianOneSignalIdentity(params: {
  uid: string;
  role: 'passenger' | 'driver' | 'admin';
  city?: string;
  online?: boolean;
}): Promise<{ synced: boolean; subscriptionId: string | null }> {
  registerMedianPushOpenHandlers();
  const bridge = getMedianBridge();
  if (!bridge?.onesignal) {
    return { synced: false, subscriptionId: null };
  }
  try {
    bridge.onesignal.register?.();
    bridge.onesignal.login?.(params.uid);
    bridge.onesignal.tags?.setTags?.({
      tags: {
        role: params.role,
        city: params.city || 'pirapemas-ma',
        app: 'piramobi-beta',
        driver_online: params.role === 'driver' && params.online ? 'true' : 'false',
      },
    });
    let subscriptionId: string | null = null;
    if (bridge.onesignal.onesignalInfo) {
      const info = await bridge.onesignal.onesignalInfo();
      subscriptionId = extractMedianOneSignalId(info);
    }
    return { synced: true, subscriptionId };
  } catch {
    return { synced: false, subscriptionId: null };
  }
}

export function updateMedianOneSignalTags(tags: Record<string, string>): boolean {
  const bridge = getMedianBridge();
  if (!bridge?.onesignal?.tags?.setTags) return false;
  try {
    bridge.onesignal.tags.setTags({ tags });
    return true;
  } catch {
    return false;
  }
}

export function logoutMedianOneSignal(): boolean {
  const bridge = getMedianBridge();
  if (!bridge?.onesignal?.logout) return false;
  try {
    bridge.onesignal.logout();
    return true;
  } catch {
    return false;
  }
}

/**
 * Keeps screen awake during active driver shifts / navigation in Median Android.
 */
export function setMedianKeepScreenOn(keepOn: boolean): boolean {
  const bridge = getMedianBridge();
  if (!bridge?.android?.screen) return false;
  try {
    if (keepOn) {
      bridge.android.screen.keepScreenOn?.();
    } else {
      bridge.android.screen.keepScreenNormal?.();
    }
    return true;
  } catch {
    return false;
  }
}

export async function checkMedianLocationPermission(): Promise<'granted' | 'denied' | 'unknown'> {
  const bridge = getMedianBridge();
  if (!bridge?.permissions?.status) return 'unknown';
  try {
    const res = await bridge.permissions.status(['location']);
    const val = String(res?.location || '').toLowerCase();
    if (val === 'granted' || val === 'true') return 'granted';
    if (val === 'denied' || val === 'false') return 'denied';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

export function registerMedianBackgroundLocationListener(
  onLocation: (coord: {
    lat: number;
    lng: number;
    accuracy?: number;
    speed?: number | null;
    heading?: number | null;
    timestampMs: number;
  }) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (payload: MedianBackgroundLocationPayload | null | undefined) => {
    if (!payload) return;
    const rawLat = typeof payload.latitude === 'number' ? payload.latitude : payload.lat;
    const rawLng = typeof payload.longitude === 'number' ? payload.longitude : payload.lng;
    if (
      typeof rawLat !== 'number' ||
      typeof rawLng !== 'number' ||
      !Number.isFinite(rawLat) ||
      !Number.isFinite(rawLng)
    ) {
      return;
    }
    onLocation({
      lat: Number(rawLat.toFixed(6)),
      lng: Number(rawLng.toFixed(6)),
      accuracy: typeof payload.accuracy === 'number' ? Math.round(payload.accuracy) : undefined,
      speed: typeof payload.speed === 'number' ? payload.speed : null,
      heading: typeof payload.heading === 'number' ? payload.heading : null,
      timestampMs: typeof payload.timestamp === 'number' ? payload.timestamp : Date.now(),
    });
  };
  window.median_geolocation = handler;
  window.gonative_geolocation = handler;
  return () => {
    if (window.median_geolocation === handler) {
      delete window.median_geolocation;
    }
    if (window.gonative_geolocation === handler) {
      delete window.gonative_geolocation;
    }
  };
}

export function startMedianBackgroundLocation(opts?: {
  notificationTitle?: string;
  notificationText?: string;
  intervalMs?: number;
}): boolean {
  const bridge = getMedianBridge();
  if (!bridge?.backgroundLocation?.start) return false;
  try {
    const interval = opts?.intervalMs ?? 8000;
    bridge.backgroundLocation.start({
      callbackFunction: 'median_geolocation',
      iosBackgroundIndicator: true,
      iosPauseAutomatically: false,
      iosDistanceFilter: 15,
      iosDesiredAccuracy: 'best',
      androidInterval: interval,
      androidFastestInterval: Math.max(4000, Math.round(interval / 2)),
      androidNotificationTitle: opts?.notificationTitle || 'PiraMobi · Turno em andamento',
      androidNotificationText:
        opts?.notificationText ||
        'Localização ativa em segundo plano para navegação e corridas.',
    });
    return true;
  } catch {
    return false;
  }
}

export function stopMedianBackgroundLocation(): boolean {
  const bridge = getMedianBridge();
  if (!bridge?.backgroundLocation?.stop) return false;
  try {
    bridge.backgroundLocation.stop();
    return true;
  } catch {
    return false;
  }
}

export function syncMedianBackgroundLocation(params: {
  enabled: boolean;
  inActiveRide?: boolean;
}): boolean {
  if (!isMedianApp()) return false;
  if (params.enabled) {
    return startMedianBackgroundLocation({
      notificationTitle: params.inActiveRide
        ? 'PiraMobi · Corrida em andamento'
        : 'PiraMobi · Motorista online',
      notificationText: params.inActiveRide
        ? 'Rastreamento ativo em segundo plano até a conclusão da corrida.'
        : 'Recebendo solicitações e mantendo rota atualizada mesmo com a tela bloqueada.',
      intervalMs: params.inActiveRide ? 6000 : 12000,
    });
  }
  return stopMedianBackgroundLocation();
}

export function getMedianBackgroundGpsStatusNotice(options?: {
  backgroundTrackingActive?: boolean;
}): {
  isMedianWebView: boolean;
  backgroundPluginAvailable: boolean;
  headline: string;
  message: string;
} {
  const insideMedian = isMedianApp();
  const bridge = getMedianBridge();
  const backgroundPluginAvailable = Boolean(bridge?.backgroundLocation?.start);

  if (!insideMedian) {
    return {
      isMedianWebView: false,
      backgroundPluginAvailable: false,
      headline: 'Localização ativa',
      message: 'Sua localização está sendo atualizada automaticamente durante o atendimento.',
    };
  }

  if (options?.backgroundTrackingActive && backgroundPluginAvailable) {
    return {
      isMedianWebView: true,
      backgroundPluginAvailable: true,
      headline: 'Localização em segundo plano ativa',
      message:
        'Sua localização continua sendo atualizada automaticamente durante seu turno ou corrida, mesmo com a tela bloqueada.',
    };
  }

  return {
    isMedianWebView: true,
    backgroundPluginAvailable,
    headline: 'Localização ativa no aplicativo',
    message: 'Sua localização será atualizada automaticamente enquanto estiver online ou em corrida.',
  };
}
