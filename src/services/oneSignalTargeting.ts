import type { UserRole } from '../types';
import {
  buildPushNavigationMetadata,
  type PushNavigationScreen,
} from '../utils/pushDeepLink';

export type PushTargetAudience = 'all' | 'passenger' | 'driver' | 'online_drivers' | 'admin';

export interface OneSignalTargetInput {
  externalUserIds?: string[];
  targetAudience?: PushTargetAudience;
  targetRole?: UserRole;
}

export interface OneSignalTargetClause {
  include_aliases?: { external_id: string[] };
  included_segments?: string[];
  filters?: Array<
    | { field: 'tag'; key: string; relation: '='; value: string }
    | { operator: 'AND' | 'OR' }
  >;
}

/**
 * Pure helper that converts PiraMobi recipient targeting into the exact
 * OneSignal REST API v1 targeting fields (`include_aliases`, `included_segments`, or `filters`).
 */
export function buildOneSignalTargetClause(
  input: OneSignalTargetInput
): OneSignalTargetClause | null {
  const externalIds = Array.isArray(input.externalUserIds)
    ? Array.from(
        new Set(
          input.externalUserIds
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            .map((id) => id.trim())
        )
      ).slice(0, 50)
    : [];

  if (externalIds.length > 0) {
    return {
      include_aliases: { external_id: externalIds },
    };
  }

  const audience = input.targetAudience || input.targetRole;
  if (!audience) {
    return null;
  }

  if (audience === 'all') {
    return {
      included_segments: ['Subscribed Users'],
    };
  }

  if (audience === 'online_drivers') {
    return {
      filters: [
        { field: 'tag', key: 'role', relation: '=', value: 'driver' },
        { operator: 'AND' },
        { field: 'tag', key: 'driver_online', relation: '=', value: 'true' },
      ],
    };
  }

  return {
    filters: [{ field: 'tag', key: 'role', relation: '=', value: audience }],
  };
}

export const DEFAULT_PRODUCTION_APP_URL = 'https://original-piramobi.kevennathy.workers.dev/';

/**
 * Resolves the canonical public PiraMobi HTTPS URL used for web push links and assets.
 */
export function resolveCanonicalAppUrl(
  envAppUrl?: string | null,
  requestOrigin?: string | null
): string {
  const candidate = (envAppUrl || '').trim() || (requestOrigin || '').trim();
  if (candidate && /^https?:\/\//i.test(candidate)) {
    return candidate.endsWith('/') ? candidate : `${candidate}/`;
  }
  return DEFAULT_PRODUCTION_APP_URL;
}

/**
 * Builds the OneSignal REST API v1 notification body.
 * IMPORTANT: Intentionally sets `web_url` ONLY (and omits top-level `url`)
 * so that Android native push notifications inside the Median.co APK open
 * the app cleanly instead of redirecting the user to an external browser.
 */
export function buildOneSignalNotificationPayload(params: {
  appId: string;
  title: string;
  body: string;
  targetClause: OneSignalTargetClause;
  canonicalAppUrl: string;
  eventType?: string;
  rideId?: string;
  tripId?: string;
  bookingId?: string;
  chatId?: string;
  screen?: PushNavigationScreen | string;
  targetUrl?: string;
  userRole?: UserRole;
  idempotencyUuid?: string;
  ttlSeconds?: number;
}): Record<string, unknown> {
  const cleanBase = params.canonicalAppUrl.replace(/\/+$/, '');
  const nav = buildPushNavigationMetadata({
    eventType: params.eventType,
    rideId: params.rideId,
    tripId: params.tripId,
    bookingId: params.bookingId,
    chatId: params.chatId,
    screen: params.screen,
    targetUrl: params.targetUrl,
    userRole: params.userRole,
  });
  const fullWebUrl = `${cleanBase}${nav.targetUrl}`;

  const payload: Record<string, unknown> = {
    app_id: params.appId,
    target_channel: 'push',
    headings: { pt: params.title, en: params.title },
    contents: { pt: params.body, en: params.body },
    web_url: fullWebUrl,
    chrome_web_icon: `${cleanBase}/pwa-192x192.png`,
    chrome_web_badge: `${cleanBase}/pwa-192x192.png`,
    android_accent_color: 'FF2563EB',
    ttl: params.ttlSeconds ?? 300,
    data: {
      type: nav.type,
      eventType: nav.type,
      screen: nav.screen,
      targetUrl: nav.targetUrl,
      tripId: nav.tripId || '',
      bookingId: nav.bookingId || '',
      rideId: nav.rideId || '',
      chatId: nav.chatId || '',
      userRole: nav.userRole || '',
      app: 'piramobi-beta',
    },
    priority: 10,
    ...params.targetClause,
  };

  if (params.idempotencyUuid) {
    payload.external_id = params.idempotencyUuid;
  }

  return payload;
}
