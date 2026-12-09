/**
 * Cloudflare Worker entry point for PiraMobi Beta (Static Assets + Edge APIs).
 *
 * Works seamlessly with Cloudflare's default Git deployment:
 *   Build command:  npm run build
 *   Deploy command: npx wrangler deploy
 */

import {
  buildFirebaseMonitoringReport,
  verifyFirebaseAdminBearer,
  verifyFirebaseUserBearer,
  type ServerMonitoringEnv,
} from '../src/services/cloudMonitoringServer';
import {
  runScheduledTripReconciliation,
  type ScheduledAutomationEnv,
} from '../src/services/scheduledAutomationServer';
import {
  buildExpoPushMessages,
  EXPO_PUSH_API_URL,
  parseExpoPushTickets,
} from '../src/services/expoPush';
import {
  buildOneSignalNotificationPayload,
  buildOneSignalTargetClause,
  resolveCanonicalAppUrl,
} from '../src/services/oneSignalTargeting';
import {
  calculateRideFinancialSplit,
  DEFAULT_COMMISSION_PERCENT,
  formatCompetenceMonth,
  getCommissionRecordId,
} from '../src/utils/driverFinance';
import { evaluateOneSignalPushAuthPolicy } from '../src/utils/securityPrivacy';

interface WorkerEnv extends ServerMonitoringEnv, ScheduledAutomationEnv {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
  APP_URL?: string;
  ONESIGNAL_APP_ID?: string;
  ONESIGNAL_REST_API_KEY?: string;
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
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'geolocation=(self), microphone=(), camera=()',
    },
  });
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toOneSignalUuid(input: string): string {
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

async function handleFinanceCalculate(request: Request, env: WorkerEnv): Promise<Response> {
  const authResult = await verifyFirebaseUserBearer(
    request.headers.get('Authorization'),
    env.FIREBASE_WEB_API_KEY
  );
  if (!authResult.ok) {
    return jsonResponse({ ok: false, error: authResult.error }, authResult.status);
  }

  let body: {
    rideId?: unknown;
    grossAmount?: unknown;
    commissionRate?: unknown;
    completedAt?: unknown;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonResponse({ ok: false, error: 'JSON inválido na requisição.' }, 400);
  }

  const rideId = typeof body.rideId === 'string' ? body.rideId.trim().slice(0, 120) : '';
  const grossAmount =
    typeof body.grossAmount === 'number' ? body.grossAmount : Number(body.grossAmount);
  const commissionRate =
    typeof body.commissionRate === 'number' && Number.isFinite(body.commissionRate)
      ? body.commissionRate
      : DEFAULT_COMMISSION_PERCENT;

  if (!rideId || !/^[a-zA-Z0-9_-]{4,120}$/.test(rideId)) {
    return jsonResponse({ ok: false, error: 'Identificador da corrida inválido.' }, 400);
  }
  if (!Number.isFinite(grossAmount) || grossAmount <= 0 || grossAmount > 100000) {
    return jsonResponse({ ok: false, error: 'Valor bruto da corrida inválido.' }, 400);
  }
  if (commissionRate < 0 || commissionRate > 50) {
    return jsonResponse({ ok: false, error: 'Percentual de comissão fora da faixa permitida.' }, 400);
  }

  const completedAtRaw =
    typeof body.completedAt === 'string' && !Number.isNaN(new Date(body.completedAt).getTime())
      ? new Date(body.completedAt).toISOString()
      : new Date().toISOString();
  const split = calculateRideFinancialSplit(grossAmount, commissionRate);

  return jsonResponse({
    ok: true,
    uid: authResult.uid,
    commissionId: getCommissionRecordId(rideId),
    competenceMonth: formatCompetenceMonth(completedAtRaw),
    grossAmount: split.grossAmount,
    commissionRate: split.commissionRate,
    commissionAmount: split.commissionAmount,
    netAmount: split.netAmount,
  });
}

async function handleExpoPushSend(request: Request, env: WorkerEnv): Promise<Response> {
  const authResult = await verifyFirebaseUserBearer(
    request.headers.get('Authorization'),
    env.FIREBASE_WEB_API_KEY
  );
  if (!authResult.ok) {
    return jsonResponse({ ok: false, error: authResult.error }, authResult.status);
  }

  let bodyPayload: {
    tokens?: unknown;
    title?: unknown;
    body?: unknown;
    data?: unknown;
  } = {};
  try {
    bodyPayload = (await request.json()) as typeof bodyPayload;
  } catch {
    return jsonResponse({ ok: false, error: 'JSON inválido na requisição.' }, 400);
  }

  const { tokens, title, body, data } = bodyPayload;
  if (!Array.isArray(tokens) || typeof title !== 'string' || typeof body !== 'string') {
    return jsonResponse(
      { ok: false, error: 'Informe tokens (array), title e body para enviar a notificação push.' },
      400
    );
  }
  if (tokens.length > 50) {
    return jsonResponse({ ok: false, error: 'Limite máximo de 50 tokens por envio excedido.' }, 400);
  }

  const sanitizedData: Record<string, string | number | boolean> | undefined =
    data && typeof data === 'object' && !Array.isArray(data)
      ? Object.fromEntries(
          Object.entries(data as Record<string, unknown>)
            .slice(0, 20)
            .filter(
              (entry): entry is [string, string | number | boolean] =>
                typeof entry[1] === 'string' ||
                typeof entry[1] === 'number' ||
                typeof entry[1] === 'boolean'
            )
            .map(([k, v]) => [
              k.slice(0, 64),
              typeof v === 'string' ? v.slice(0, 240) : v,
            ])
        )
      : undefined;

  const stringTokens = tokens.filter((t): t is string => typeof t === 'string');
  const messages = buildExpoPushMessages(stringTokens, {
    title,
    body,
    data: sanitizedData,
  });

  if (messages.length === 0) {
    return jsonResponse(
      {
        ok: false,
        error:
          'Nenhum token no formato ExponentPushToken[...] encontrado. Use o token gerado pelo APK do Expo.',
      },
      400
    );
  }

  try {
    const expoResponse = await fetch(EXPO_PUSH_API_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Accept-encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(messages),
    });

    const rawJson = await expoResponse.json();
    const summary = parseExpoPushTickets(
      messages.map((m) => m.to),
      rawJson
    );

    return jsonResponse(
      { ok: expoResponse.ok, summary },
      expoResponse.ok ? 200 : 502
    );
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : 'Erro interno ao enviar push via Expo.' },
      500
    );
  }
}

async function handleOneSignalSend(request: Request, env: WorkerEnv): Promise<Response> {
  let payload: OneSignalRequestBody = {};
  try {
    payload = (await request.json()) as OneSignalRequestBody;
  } catch {
    return jsonResponse({ ok: false, error: 'JSON inválido na requisição.' }, 400);
  }

  const externalIds = Array.isArray(payload.externalUserIds)
    ? Array.from(
        new Set(
          payload.externalUserIds
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            .map((id) => id.trim())
        )
      ).slice(0, 50)
    : [];

  const policy = evaluateOneSignalPushAuthPolicy({
    eventType: payload.eventType,
    targetAudience: payload.targetAudience,
    targetRole: payload.targetRole,
    externalUserIds: externalIds,
  });
  const authResult = policy.requireAdminAuth
    ? await verifyFirebaseAdminBearer(
        request.headers.get('Authorization'),
        env.FIREBASE_WEB_API_KEY
      )
    : await verifyFirebaseUserBearer(
        request.headers.get('Authorization'),
        env.FIREBASE_WEB_API_KEY
      );
  if (!authResult.ok) {
    return jsonResponse({ ok: false, error: authResult.error }, authResult.status);
  }

  const appId = (env.ONESIGNAL_APP_ID || '').trim();
  const restApiKey = (env.ONESIGNAL_REST_API_KEY || '').trim();

  if (!appId || !restApiKey || appId === 'SEU_ONESIGNAL_APP_ID') {
    return jsonResponse(
      {
        ok: false,
        error:
          'OneSignal não configurado no Cloudflare. Defina ONESIGNAL_APP_ID e ONESIGNAL_REST_API_KEY em Settings -> Variables and Secrets.',
      },
      503
    );
  }

  const title = typeof payload.title === 'string' ? payload.title.trim().slice(0, 120) : '';
  const body = typeof payload.body === 'string' ? payload.body.trim().slice(0, 400) : '';
  if (!title || !body) {
    return jsonResponse({ ok: false, error: 'Informe title e body para enviar a notificação.' }, 400);
  }

  const targetClause = buildOneSignalTargetClause({
    externalUserIds: externalIds,
    targetAudience: payload.targetAudience,
    targetRole: payload.targetRole,
  });

  if (!targetClause) {
    return jsonResponse(
      { ok: false, error: 'Informe externalUserIds, targetAudience ou targetRole para segmentar o push.' },
      400
    );
  }

  const privilegedEvents = new Set(['driver_approved', 'moderation_notice', 'broadcast']);
  const canonicalAppUrl = resolveCanonicalAppUrl(env.APP_URL, new URL(request.url).origin);
  const idempotencyUuid =
    payload.idempotencyKey && typeof payload.idempotencyKey === 'string'
      ? toOneSignalUuid(payload.idempotencyKey)
      : undefined;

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
    idempotencyUuid,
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
        { ok: false, error: 'Erro retornado pela API do OneSignal.', details: result.errors },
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
      { ok: false, error: err instanceof Error ? err.message : 'Erro interno ao contatar OneSignal.' },
      500
    );
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/health') {
      return jsonResponse({ ok: true, service: 'piramobi-beta-cloudflare' });
    }

    if (url.pathname === '/api/firebase/monitoring' && request.method === 'GET') {
      const authResult = await verifyFirebaseAdminBearer(
        request.headers.get('Authorization'),
        env.FIREBASE_WEB_API_KEY
      );
      if (!authResult.ok) {
        return jsonResponse({ ok: false, error: authResult.error }, authResult.status);
      }
      const report = await buildFirebaseMonitoringReport({
        periodParam: url.searchParams.get('period'),
        env,
      });
      return jsonResponse(report as unknown as Record<string, unknown>, 200);
    }

    if (url.pathname === '/api/finance/calculate' && request.method === 'POST') {
      return handleFinanceCalculate(request, env);
    }

    if (url.pathname === '/api/push/send' && request.method === 'POST') {
      return handleExpoPushSend(request, env);
    }

    if (url.pathname === '/api/scheduled-trips/reconcile' && request.method === 'POST') {
      const authResult = await verifyFirebaseUserBearer(
        request.headers.get('Authorization'),
        env.FIREBASE_WEB_API_KEY
      );
      if (!authResult.ok) {
        return jsonResponse({ ok: false, error: authResult.error }, authResult.status);
      }
      const summary = await runScheduledTripReconciliation(env);
      return jsonResponse(summary as unknown as Record<string, unknown>, 200);
    }

    if (url.pathname === '/api/onesignal/send' && request.method === 'POST') {
      return handleOneSignalSend(request, env);
    }

    return env.ASSETS.fetch(request);
  },

  async scheduled(_controller: unknown, env: WorkerEnv): Promise<void> {
    await runScheduledTripReconciliation(env).catch((err) => {
      console.error('[PiraMobi Worker Cron Scheduled Error]', err);
    });
  },
};
