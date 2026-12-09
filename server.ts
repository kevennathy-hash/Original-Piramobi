import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  buildExpoPushMessages,
  EXPO_PUSH_API_URL,
  parseExpoPushTickets,
} from './src/services/expoPush.ts';
import {
  buildFirebaseMonitoringReport,
  verifyFirebaseAdminBearer,
  verifyFirebaseUserBearer,
} from './src/services/cloudMonitoringServer.ts';
import { runScheduledTripReconciliation } from './src/services/scheduledAutomationServer.ts';
import {
  buildOneSignalNotificationPayload,
  buildOneSignalTargetClause,
  resolveCanonicalAppUrl,
} from './src/services/oneSignalTargeting.ts';
import {
  calculateRideFinancialSplit,
  DEFAULT_COMMISSION_PERCENT,
  formatCompetenceMonth,
  getCommissionRecordId,
} from './src/utils/driverFinance.ts';
import { evaluateOneSignalPushAuthPolicy } from './src/utils/securityPrivacy.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(self), microphone=(), camera=(self)');
    next();
  });

  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'piramobi-beta-push-server' });
  });

  app.get('/api/firebase/monitoring', async (req, res) => {
    const authResult = await verifyFirebaseAdminBearer(
      req.headers.authorization,
      process.env.FIREBASE_WEB_API_KEY
    );
    if (!authResult.ok) {
      res.status(authResult.status).json({ ok: false, error: authResult.error });
      return;
    }
    const period = typeof req.query.period === 'string' ? req.query.period : '24h';
    const report = await buildFirebaseMonitoringReport({
      periodParam: period,
      env: {
        GCP_SERVICE_ACCOUNT_JSON: process.env.GCP_SERVICE_ACCOUNT_JSON,
        GCP_MONITORING_PROJECT_ID: process.env.GCP_MONITORING_PROJECT_ID,
        FIREBASE_WEB_API_KEY: process.env.FIREBASE_WEB_API_KEY,
      },
    });
    res.json(report);
  });

  app.post('/api/scheduled-trips/reconcile', async (req, res) => {
    const authResult = await verifyFirebaseUserBearer(
      req.headers.authorization,
      process.env.FIREBASE_WEB_API_KEY
    );
    if (!authResult.ok) {
      res.status(authResult.status).json({ ok: false, error: authResult.error });
      return;
    }
    try {
      const summary = await runScheduledTripReconciliation({
        GCP_SERVICE_ACCOUNT_JSON: process.env.GCP_SERVICE_ACCOUNT_JSON,
        ONESIGNAL_APP_ID: process.env.ONESIGNAL_APP_ID,
        ONESIGNAL_REST_API_KEY: process.env.ONESIGNAL_REST_API_KEY,
        APP_URL: process.env.APP_URL,
      });
      res.json(summary);
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Falha ao reconciliar viagens agendadas.',
      });
    }
  });

  app.post('/api/finance/calculate', async (req, res) => {
    const authResult = await verifyFirebaseUserBearer(
      req.headers.authorization,
      process.env.FIREBASE_WEB_API_KEY
    );
    if (!authResult.ok) {
      res.status(authResult.status).json({ ok: false, error: authResult.error });
      return;
    }

    const body = req.body as {
      rideId?: unknown;
      grossAmount?: unknown;
      commissionRate?: unknown;
      completedAt?: unknown;
    };
    const rideId = typeof body.rideId === 'string' ? body.rideId.trim().slice(0, 120) : '';
    const grossAmount =
      typeof body.grossAmount === 'number' ? body.grossAmount : Number(body.grossAmount);
    const commissionRate =
      typeof body.commissionRate === 'number' && Number.isFinite(body.commissionRate)
        ? body.commissionRate
        : DEFAULT_COMMISSION_PERCENT;

    if (!rideId || !/^[a-zA-Z0-9_-]{4,120}$/.test(rideId)) {
      res.status(400).json({ ok: false, error: 'Identificador da corrida inválido.' });
      return;
    }
    if (!Number.isFinite(grossAmount) || grossAmount <= 0 || grossAmount > 100000) {
      res.status(400).json({ ok: false, error: 'Valor bruto da corrida inválido.' });
      return;
    }
    if (commissionRate < 0 || commissionRate > 50) {
      res.status(400).json({ ok: false, error: 'Percentual de comissão fora da faixa permitida.' });
      return;
    }

    const completedAtRaw =
      typeof body.completedAt === 'string' && !Number.isNaN(new Date(body.completedAt).getTime())
        ? new Date(body.completedAt).toISOString()
        : new Date().toISOString();
    const split = calculateRideFinancialSplit(grossAmount, commissionRate);

    res.json({
      ok: true,
      uid: authResult.uid,
      commissionId: getCommissionRecordId(rideId),
      competenceMonth: formatCompetenceMonth(completedAtRaw),
      grossAmount: split.grossAmount,
      commissionRate: split.commissionRate,
      commissionAmount: split.commissionAmount,
      netAmount: split.netAmount,
    });
  });

  /**
   * Real server-side proxy to the free Expo Push Service (exp.host).
   * Avoids browser CORS restrictions when sending push notifications
   * to Android APKs built with Expo / EAS Build.
   */
  app.post('/api/push/send', async (req, res) => {
    const authResult = await verifyFirebaseUserBearer(
      req.headers.authorization,
      process.env.FIREBASE_WEB_API_KEY
    );
    if (!authResult.ok) {
      res.status(authResult.status).json({ ok: false, error: authResult.error });
      return;
    }

    try {
      const { tokens, title, body, data } = req.body as {
        tokens?: unknown;
        title?: unknown;
        body?: unknown;
        data?: Record<string, string | number | boolean | undefined>;
      };

      if (!Array.isArray(tokens) || typeof title !== 'string' || typeof body !== 'string') {
        res.status(400).json({
          ok: false,
          error: 'Informe tokens (array), title e body para enviar a notificação push.',
        });
        return;
      }

      if (tokens.length > 50) {
        res.status(400).json({
          ok: false,
          error: 'Limite máximo de 50 tokens por envio excedido.',
        });
        return;
      }

      const sanitizedData: Record<string, string | number | boolean> | undefined =
        data && typeof data === 'object' && !Array.isArray(data)
          ? Object.fromEntries(
              Object.entries(data)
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
        res.status(400).json({
          ok: false,
          error:
            'Nenhum token no formato ExponentPushToken[...] encontrado. Use o token gerado pelo APK do Expo.',
        });
        return;
      }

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

      res.status(expoResponse.ok ? 200 : 502).json({
        ok: expoResponse.ok,
        summary,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro interno ao enviar push via Expo.',
      });
    }
  });

  /**
   * Secure server-side proxy for OneSignal REST API v1 (mirrors Cloudflare Pages
   * Function `functions/api/onesignal/send.ts` for local development).
   */
  app.post('/api/onesignal/send', async (req, res) => {
    const {
      eventType,
      title,
      body,
      externalUserIds,
      targetRole,
      targetAudience,
      rideId,
      tripId,
      bookingId,
      chatId,
      screen,
      targetUrl,
      userRole,
      idempotencyKey,
    } = (req.body || {}) as {
      eventType?: string;
      title?: string;
      body?: string;
      externalUserIds?: unknown;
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
    };

    const policy = evaluateOneSignalPushAuthPolicy({
      eventType,
      targetAudience,
      targetRole,
      externalUserIds: Array.isArray(externalUserIds)
        ? externalUserIds.filter((id): id is string => typeof id === 'string')
        : undefined,
    });
    const authResult = policy.requireAdminAuth
      ? await verifyFirebaseAdminBearer(
          req.headers.authorization,
          process.env.FIREBASE_WEB_API_KEY
        )
      : await verifyFirebaseUserBearer(
          req.headers.authorization,
          process.env.FIREBASE_WEB_API_KEY
        );
    if (!authResult.ok) {
      res.status(authResult.status).json({ ok: false, error: authResult.error });
      return;
    }

    const appId = (process.env.ONESIGNAL_APP_ID || '').trim();
    const restApiKey = (process.env.ONESIGNAL_REST_API_KEY || '').trim();

    if (!appId || !restApiKey || appId === 'SEU_ONESIGNAL_APP_ID') {
      res.status(503).json({
        ok: false,
        error:
          'OneSignal não configurado no servidor. Defina ONESIGNAL_APP_ID e ONESIGNAL_REST_API_KEY nas variáveis de ambiente.',
      });
      return;
    }

    if (typeof title !== 'string' || typeof body !== 'string' || !title.trim() || !body.trim()) {
      res.status(400).json({ ok: false, error: 'Informe title e body para enviar a notificação.' });
      return;
    }
    const privilegedEvents = new Set(['driver_approved', 'moderation_notice', 'broadcast']);

    const targetClause = buildOneSignalTargetClause({
      externalUserIds: Array.isArray(externalUserIds)
        ? externalUserIds.filter((id): id is string => typeof id === 'string')
        : undefined,
      targetAudience,
      targetRole,
    });

    if (!targetClause) {
      res.status(400).json({ ok: false, error: 'Informe externalUserIds, targetAudience ou targetRole.' });
      return;
    }

    let idempotencyUuid: string | undefined;
    if (typeof idempotencyKey === 'string' && idempotencyKey.trim()) {
      const clean = idempotencyKey.trim();
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean)) {
        idempotencyUuid = clean.toLowerCase();
      } else {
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
        idempotencyUuid = `${raw.slice(0, 8)}-${raw.slice(8, 12)}-4${raw.slice(13, 16)}-${variantNibble}${raw.slice(17, 20)}-${raw.slice(20, 32)}`;
      }
    }

    const canonicalAppUrl = resolveCanonicalAppUrl(process.env.APP_URL, undefined);
    const payload = buildOneSignalNotificationPayload({
      appId,
      title: title.trim().slice(0, 120),
      body: body.trim().slice(0, 400),
      targetClause,
      canonicalAppUrl,
      eventType,
      rideId,
      tripId,
      bookingId,
      chatId,
      screen,
      targetUrl,
      userRole: userRole || targetRole,
      idempotencyUuid,
      ttlSeconds: eventType && privilegedEvents.has(eventType) ? 86400 : 300,
    });

    try {
      const upstream = await fetch('https://api.onesignal.com/notifications', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Authorization: `Key ${restApiKey}`,
        },
        body: JSON.stringify(payload),
      });
      const json = (await upstream.json().catch(() => ({}))) as {
        id?: string;
        recipients?: number;
        errors?: unknown;
      };
      if (!upstream.ok) {
        res.status(502).json({ ok: false, error: 'Erro retornado pelo OneSignal.', details: json.errors });
        return;
      }
      res.json({ ok: true, id: json.id || '', recipients: json.recipients || 0 });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro interno ao enviar push via OneSignal.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PiraMobi Beta server running on http://0.0.0.0:${PORT}`);
  });

  if ((process.env.GCP_SERVICE_ACCOUNT_JSON || '').trim()) {
    const runReconcile = () => {
      runScheduledTripReconciliation({
        GCP_SERVICE_ACCOUNT_JSON: process.env.GCP_SERVICE_ACCOUNT_JSON,
        ONESIGNAL_APP_ID: process.env.ONESIGNAL_APP_ID,
        ONESIGNAL_REST_API_KEY: process.env.ONESIGNAL_REST_API_KEY,
        APP_URL: process.env.APP_URL,
      }).catch((err) => {
        console.warn('[PiraMobi Scheduled Reconcile Background Warning]', err);
      });
    };
    setTimeout(runReconcile, 5000);
    setInterval(runReconcile, 60_000);
  }
}

startServer();
