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
}

declare global {
  interface Window {
    median?: MedianGlobal;
    gonative?: MedianGlobal;
    median_onesignal_info?: (info: MedianOneSignalInfo) => void;
    median_onesignal_push_opened?: (payload: Record<string, unknown>) => void;
    gonative_onesignal_push_opened?: (payload: Record<string, unknown>) => void;
  }
}

export function getMedianBridge(): MedianGlobal | null {
  if (typeof window === 'undefined') return null;
  return window.median || window.gonative || null;
}

export function registerMedianPushOpenHandlers(
  onOpened?: (payload: Record<string, unknown>) => void
): void {
  if (typeof window === 'undefined') return;
  const handler = (payload: Record<string, unknown>) => {
    try {
      window.focus?.();
      onOpened?.(payload || {});
    } catch {
      // ignore bridge callback errors
    }
  };
  window.median_onesignal_push_opened = handler;
  window.gonative_onesignal_push_opened = handler;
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

export function getMedianBackgroundGpsStatusNotice(): {
  isMedianWebView: boolean;
  message: string;
} {
  const insideMedian = isMedianApp();
  if (!insideMedian) {
    return {
      isMedianWebView: false,
      message:
        'Rastreamento GPS ativo com o navegador em primeiro plano. No aplicativo Android compilado pelo Median.co, o rastreamento contínuo com tela bloqueada depende do plugin nativo Background Location e de teste em aparelho físico.',
    };
  }
  return {
    isMedianWebView: true,
    message:
      'Executando no WebView nativo Median.co. A precisão em primeiro plano utiliza o GPS do Android; envio contínuo em segundo plano exige o plugin nativo Background Location ativado no painel do Median.co e validação em APK físico.',
  };
}
