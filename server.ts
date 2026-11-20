import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  buildExpoPushMessages,
  EXPO_PUSH_API_URL,
  parseExpoPushTickets,
} from './src/services/expoPush.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'piramobi-beta-push-server' });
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
