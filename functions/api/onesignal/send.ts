/**
 * Cloudflare Pages Edge Function: POST /api/onesignal/send
 *
 * Secure server-side proxy for OneSignal REST API v1.
 * Configure ONESIGNAL_APP_ID and ONESIGNAL_REST_API_KEY in Cloudflare Pages:
 * Dashboard -> Pages -> piramobi-beta -> Settings -> Environment Variables (Encrypted).
 */

import {
  verifyFirebaseAdminBearer,
  verifyFirebaseUserBearer,
} from '../../../src/services/cloudMonitoringServer';
import {
  buildOneSignalNotificationPayload,
  buildOneSignalTargetClause,
  resolveCanonicalAppUrl,
} from '../../../src/services/oneSignalTargeting';
import { evaluateOneSignalPushAuthPolicy } from '../../../src/utils/securityPrivacy';

interface Env {
  ONESIGNAL_APP_ID?: string;
  ONESIGNAL_REST_API_KEY?: string;
  FIREBASE_WEB_API_KEY?: string;
  APP_URL?: string;
}

interface OneSignalRequestBody {
  eventType?: string;
  title?: string;
  body?: string;
  externalUserIds?: string[];
  targetRole?: 'passenger' | 'driver' | 'admin';
  targetAudience?: 'all' | 'passenger' | 'driver' | 'online_drivers' | 'admin';
  rideId?: string;
  tripId?: string;
  bookingId?: string;
  chatId?: string;
  screen?: string;
  targetUrl?: string;
  userRole?: 'passenger' | 'driver' | 'admin';
  idempotencyKey?: string;
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export const onRequestPost = async (context: {
  request: Request;
  env: Env;
}): Promise<Response> => {
  let payload: OneSignalRequestBody = {};
  try {
    payload = (await context.request.json()) as OneSignalRequestBody;
  } catch {
    return jsonResponse({ ok: false, error: 'JSON inválido na requisição.' }, 400);
  }

  const policy = evaluateOneSignalPushAuthPolicy({
    eventType: payload.eventType,
    targetAudience: payload.targetAudience,
    targetRole: payload.targetRole,
    externalUserIds: payload.externalUserIds,
  });
  const authResult = policy.requireAdminAuth
    ? await verifyFirebaseAdminBearer(
        context.request.headers.get('Authorization'),
        context.env.FIREBASE_WEB_API_KEY
      )
    : await verifyFirebaseUserBearer(
        context.request.headers.get('Authorization'),
        context.env.FIREBASE_WEB_API_KEY
      );
  if (!authResult.ok) {
    return jsonResponse({ ok: false, error: authResult.error }, authResult.status);
  }

  const appId = (context.env.ONESIGNAL_APP_ID || '').trim();
  const restApiKey = (context.env.ONESIGNAL_REST_API_KEY || '').trim();

  if (!appId || !restApiKey || appId === 'SEU_ONESIGNAL_APP_ID') {
    return jsonResponse(
      {
        ok: false,
        error:
          'OneSignal não configurado no backend. Defina ONESIGNAL_APP_ID e ONESIGNAL_REST_API_KEY nas variáveis de ambiente do Cloudflare.',
      },
      503
    );
  }

  const title = typeof payload.title === 'string' ? payload.title.trim().slice(0, 120) : '';
  const body = typeof payload.body === 'string' ? payload.body.trim().slice(0, 400) : '';
  if (!title || !body) {
    return jsonResponse({ ok: false, error: 'Informe title e body para enviar a notificação.' }, 400);
  }

  const toOneSignalUuid = (input: string): string => {
    const clean = input.trim();
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean)) {
      return clean.toLowerCase();
    }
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
  };

  const privilegedEvents = new Set(['driver_approved', 'moderation_notice', 'broadcast']);

  const targetClause = buildOneSignalTargetClause({
    externalUserIds: payload.externalUserIds,
    targetAudience: payload.targetAudience,
    targetRole: payload.targetRole,
  });

  if (!targetClause) {
    return jsonResponse(
      { ok: false, error: 'Informe externalUserIds, targetAudience ou targetRole para segmentar o push.' },
      400
    );
  }

  const canonicalAppUrl = resolveCanonicalAppUrl(
    context.env.APP_URL,
    new URL(context.request.url).origin
  );

  const oneSignalBody = buildOneSignalNotificationPayload({
    appId,
    title,
    body,
    targetClause,
    canonicalAppUrl,
    eventType: payload.eventType,
    rideId: payload.rideId,
    tripId: payload.tripId,
    bookingId: payload.bookingId,
    chatId: payload.chatId,
    screen: payload.screen,
    targetUrl: payload.targetUrl,
    userRole: payload.userRole || payload.targetRole,
    idempotencyUuid:
      payload.idempotencyKey && typeof payload.idempotencyKey === 'string'
        ? toOneSignalUuid(payload.idempotencyKey)
        : undefined,
    ttlSeconds: payload.eventType && privilegedEvents.has(payload.eventType) ? 86400 : 300,
  });

  try {
    const upstream = await fetch('https://api.onesignal.com/notifications', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Authorization: `Key ${restApiKey}`,
      },
      body: JSON.stringify(oneSignalBody),
    });

    const result = (await upstream.json().catch(() => ({}))) as {
      id?: string;
      recipients?: number;
      errors?: unknown;
    };

    if (!upstream.ok) {
      return jsonResponse(
        {
          ok: false,
          error: 'Erro retornado pela API do OneSignal.',
          details: result.errors,
        },
        502
      );
    }

    return jsonResponse({
      ok: true,
      id: result.id || '',
      recipients: typeof result.recipients === 'number' ? result.recipients : 0,
    });
  } catch (err) {
    return jsonResponse(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Erro interno ao contatar OneSignal.',
      },
      500
    );
  }
};
