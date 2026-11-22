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
} from './src/services/cloudMonitoringServer.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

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

  /**
   * Real server-side proxy to the free Expo Push Service (exp.host).
   * Avoids browser CORS restrictions when sending push notifications
   * to Android APKs built with Expo / EAS Build.
   */
  app.post('/api/push/send', async (req, res) => {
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

      const stringTokens = tokens.filter((t): t is string => typeof t === 'string');
      const messages = buildExpoPushMessages(stringTokens, {
        title,
        body,
        data,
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

    const {
      eventType,
      title,
      body,
      externalUserIds,
      targetRole,
      targetAudience,
      rideId,
      idempotencyKey,
    } = req.body as {
      eventType?: string;
      title?: string;
      body?: string;
      externalUserIds?: unknown;
      targetRole?: 'passenger' | 'driver' | 'admin';
      targetAudience?: 'all' | 'passenger' | 'driver' | 'online_drivers' | 'admin';
      rideId?: string;
      idempotencyKey?: string;
    };

    if (typeof title !== 'string' || typeof body !== 'string' || !title.trim() || !body.trim()) {
      res.status(400).json({ ok: false, error: 'Informe title e body para enviar a notificação.' });
      return;
    }

    const externalIds = Array.isArray(externalUserIds)
      ? Array.from(
          new Set(
            externalUserIds
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
              .map((id) => id.trim())
          )
        ).slice(0, 50)
      : [];

    const privilegedEvents = new Set(['driver_approved', 'moderation_notice', 'broadcast']);
    if (eventType && privilegedEvents.has(eventType) && req.headers.authorization) {
      const authResult = await verifyFirebaseAdminBearer(
        req.headers.authorization,
        process.env.FIREBASE_WEB_API_KEY
      );
      if (!authResult.ok) {
        res.status(authResult.status).json({ ok: false, error: authResult.error });
        return;
      }
    }

    const payload: Record<string, unknown> = {
      app_id: appId,
      target_channel: 'push',
      headings: { pt: title.trim().slice(0, 120), en: title.trim().slice(0, 120) },
      contents: { pt: body.trim().slice(0, 400), en: body.trim().slice(0, 400) },
      ttl: eventType && privilegedEvents.has(eventType) ? 86400 : 300,
      data: {
        eventType: eventType || 'system',
        rideId: rideId || '',
        app: 'piramobi-beta',
      },
      priority: 10,
    };

    if (typeof idempotencyKey === 'string' && idempotencyKey.trim()) {
      const clean = idempotencyKey.trim();
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean)) {
        payload.external_id = clean.toLowerCase();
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
        payload.external_id = `${raw.slice(0, 8)}-${raw.slice(8, 12)}-4${raw.slice(13, 16)}-${variantNibble}${raw.slice(17, 20)}-${raw.slice(20, 32)}`;
      }
    }

    const audience = targetAudience || targetRole;
    if (externalIds.length > 0) {
      payload.include_aliases = { external_id: externalIds };
    } else if (audience === 'all') {
      payload.included_segments = ['Subscribed Users'];
    } else if (audience === 'online_drivers') {
      payload.filters = [
        { field: 'tag', key: 'role', relation: '=', value: 'driver' },
        { operator: 'AND' },
        { field: 'tag', key: 'driver_online', relation: '=', value: 'true' },
      ];
    } else if (audience) {
      payload.filters = [{ field: 'tag', key: 'role', relation: '=', value: audience }];
    } else {
      res.status(400).json({ ok: false, error: 'Informe externalUserIds, targetAudience ou targetRole.' });
      return;
    }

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
}

startServer();
