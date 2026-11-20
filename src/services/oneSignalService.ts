/**
 * OneSignal Push Service for PiraMobi Beta (Cloudflare Pages + Median.co Android + Web).
 *
 * Security rule: NEVER place ONESIGNAL_REST_API_KEY in frontend code.
 * All push deliveries go through the secure server endpoint `/api/onesignal/send`
 * (Cloudflare Pages Function in production, Express route in local dev).
 */

import type { UserRole } from '../types';
import {
  isMedianApp,
  logoutMedianOneSignal,
  syncMedianOneSignalIdentity,
} from './medianBridge';

export type RidePushEventType =
  | 'ride_requested'
  | 'ride_accepted'
  | 'driver_arriving'
  | 'driver_arrived'
  | 'ride_started'
  | 'ride_completed'
  | 'ride_cancelled'
  | 'test';

export interface OneSignalDispatchPayload {
  eventType: RidePushEventType;
  title: string;
  body: string;
  externalUserIds?: string[];
  targetRole?: UserRole;
  rideId?: string;
  idempotencyKey?: string;
}

export interface OneSignalDispatchResult {
  ok: boolean;
  delivered?: boolean;
  id?: string;
  recipients?: number;
  error?: string;
}

const dispatchedKeys = new Set<string>();

export const PUBLIC_ONESIGNAL_APP_ID = '7297a4aa-e120-4cf3-8a74-3c77376d80b2';

export function getPublicOneSignalAppId(): string {
  const envId =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_ONESIGNAL_APP_ID as string | undefined)
      : undefined;
  if (!envId || envId === 'SEU_ONESIGNAL_APP_ID') return PUBLIC_ONESIGNAL_APP_ID;
  return envId.trim();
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
 * Syncs the authenticated Firebase user with OneSignal.
 * - Inside Median.co Android APK: uses Median Native OneSignal SDK Bridge.
 * - In standard browser: prepares external_id association when OneSignal Web SDK is loaded.
 */
export async function syncOneSignalUser(params: {
  uid: string;
  role: UserRole;
}): Promise<{ channel: 'median_native' | 'web'; synced: boolean; subscriptionId: string | null }> {
  if (isMedianApp()) {
    const res = await syncMedianOneSignalIdentity({
      uid: params.uid,
      role: params.role,
      city: 'pirapemas-ma',
    });
    return {
      channel: 'median_native',
      synced: res.synced,
      subscriptionId: res.subscriptionId,
    };
  }

  return {
    channel: 'web',
    synced: Boolean(getPublicOneSignalAppId()),
    subscriptionId: null,
  };
}

export function clearOneSignalUser(): void {
  if (isMedianApp()) {
    logoutMedianOneSignal();
  }
}

/**
 * Sends a push notification through the secure backend route (`/api/onesignal/send`).
 * Deduplicates by `idempotencyKey` to prevent duplicate notifications for the same ride event.
 */
export async function dispatchOneSignalPush(
  payload: OneSignalDispatchPayload
): Promise<OneSignalDispatchResult> {
  const key =
    payload.idempotencyKey ||
    (payload.eventType === 'test'
      ? `piramobi_test_${Date.now()}`
      : buildPushIdempotencyKey(
          payload.eventType,
          payload.rideId,
          payload.externalUserIds?.[0] || payload.targetRole
        ));

  if (payload.eventType !== 'test' && shouldSkipDuplicatePush(key)) {
    return { ok: true, delivered: false };
  }

  try {
    const res = await fetch('/api/onesignal/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...payload,
        idempotencyKey: key,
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
