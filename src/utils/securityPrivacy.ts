import type { PaymentMethod } from '../types';
import type { PushTargetAudience } from '../services/oneSignalTargeting';

export const SENSITIVE_LOCAL_CACHE_KEYS = [
  'piramobi_route_cache_v1',
  'piramobi_geocode_cache_v1',
  'piramobi_offline_ride_routes_v1',
] as const;

export interface MinimalStorageLike {
  removeItem(key: string): void;
}

/**
 * Allows only safe HTTPS image URLs or same-origin relative asset paths.
 * Blocks `javascript:`, `data:`, `vbscript:`, `file:`, and insecure external URLs.
 */
export function sanitizeSafeImageUrl(url?: string | null): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 500) return '';

  // Allow relative same-origin static assets (e.g. "/piramobi-icon.png") but block protocol-relative "//..."
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

/**
 * Masks Brazilian phone numbers for display privacy, keeping only area code
 * and the final 4 digits visible until explicitly revealed during an active ride.
 */
export function maskPhoneBR(phone?: string | null): string {
  if (typeof phone !== 'string') return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return phone.trim() ? '••••' : '';

  const tail = digits.slice(-4);
  if (digits.length >= 10) {
    const ddd = digits.slice(0, 2);
    const hiddenCount = Math.max(4, digits.length - 6);
    return `(${ddd}) ${'•'.repeat(hiddenCount)}-${tail}`;
  }
  return `${'•'.repeat(Math.max(4, digits.length - 4))}-${tail}`;
}

/**
 * Reduces a full name to first name + surname initial (e.g. "Maria Silva" -> "Maria S.")
 * on open ride cards before a driver accepts, protecting passenger identity at broadcast time.
 */
export function formatDisplayFirstNameInitial(fullName?: string | null): string {
  const clean = (fullName || '').trim().replace(/\s+/g, ' ');
  if (!clean) return 'Passageiro';
  const parts = clean.split(' ');
  if (parts.length === 1) return parts[0];
  const initial = parts[1].charAt(0).toUpperCase();
  return initial ? `${parts[0]} ${initial}.` : parts[0];
}

/**
 * Ensures the driver's Pix key is attached to a ride ONLY when payment method is Pix.
 * Cash rides never expose or store the driver's Pix key.
 */
export function shouldExposeDriverPixKeyOnRide(paymentMethod?: PaymentMethod | null): boolean {
  return paymentMethod === 'pix';
}

/**
 * Removes locally cached route polylines, geocoded addresses, and offline ride corridors
 * on logout so shared devices never retain trip history traces.
 */
export function clearSensitiveLocalCaches(storage?: MinimalStorageLike | null): void {
  let target = storage;
  if (target === undefined) {
    try {
      target = typeof window !== 'undefined' ? window.localStorage : null;
    } catch {
      target = null;
    }
  }
  if (!target) return;
  for (const key of SENSITIVE_LOCAL_CACHE_KEYS) {
    try {
      target.removeItem(key);
    } catch {
      // Ignore storage errors silently
    }
  }
}

const ADMIN_ONLY_PUSH_EVENTS = new Set(['driver_approved', 'moderation_notice', 'broadcast']);
const ADMIN_ONLY_AUDIENCES = new Set<string>(['all', 'passenger', 'driver', 'admin']);

export interface PushEndpointAuthRequirement {
  requireUserAuth: true;
  requireAdminAuth: boolean;
}

/**
 * Single source of truth for authorization checks on push notification endpoints
 * (`/api/onesignal/send` and `/api/push/send`) across Express, Cloudflare Worker, and Pages Functions.
 */
export function evaluateOneSignalPushAuthPolicy(params: {
  eventType?: string;
  targetAudience?: PushTargetAudience | string;
  targetRole?: string;
  externalUserIds?: string[];
}): PushEndpointAuthRequirement {
  const eventType = (params.eventType || '').trim();
  const audience = (params.targetAudience || '').trim();
  const role = (params.targetRole || '').trim();
  const hasExplicitUserIds = Array.isArray(params.externalUserIds) && params.externalUserIds.length > 0;

  const isPrivilegedEvent = ADMIN_ONLY_PUSH_EVENTS.has(eventType);
  const isWideAudienceBroadcast =
    ADMIN_ONLY_AUDIENCES.has(audience) || (!hasExplicitUserIds && Boolean(role));

  return {
    requireUserAuth: true,
    requireAdminAuth: isPrivilegedEvent || isWideAudienceBroadcast,
  };
}
