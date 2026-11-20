/**
 * Cloudflare Worker entry point for PiraMobi Beta (Static Assets + OneSignal Edge API).
 *
 * Works seamlessly with Cloudflare's default Git deployment:
 *   Build command:  npm run build
 *   Deploy command: npx wrangler deploy
 */

interface WorkerEnv {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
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

async function handleOneSignalSend(request: Request, env: WorkerEnv): Promise<Response> {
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

  let payload: OneSignalRequestBody;
  try {
    payload = (await request.json()) as OneSignalRequestBody;
  } catch {
    return jsonResponse({ ok: false, error: 'JSON inválido na requisição.' }, 400);
  }

  const title = typeof payload.title === 'string' ? payload.title.trim().slice(0, 120) : '';
  const body = typeof payload.body === 'string' ? payload.body.trim().slice(0, 400) : '';
  if (!title || !body) {
    return jsonResponse({ ok: false, error: 'Informe title e body para enviar a notificação.' }, 400);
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

  const appUrl = new URL(request.url).origin;

  const oneSignalBody: Record<string, unknown> = {
    app_id: appId,
    target_channel: 'push',
    headings: { pt: title, en: title },
    contents: { pt: body, en: body },
    url: appUrl,
    data: {
      eventType: payload.eventType || 'system',
      rideId: payload.rideId || '',
      app: 'piramobi-beta',
    },
    priority: 10,
  };

  if (payload.idempotencyKey && typeof payload.idempotencyKey === 'string') {
    oneSignalBody.external_id = payload.idempotencyKey.slice(0, 64);
  }

  const audience = payload.targetAudience || payload.targetRole;

  if (externalIds.length > 0) {
    oneSignalBody.include_aliases = { external_id: externalIds };
  } else if (audience === 'all') {
    oneSignalBody.included_segments = ['Subscribed Users'];
  } else if (audience === 'online_drivers') {
    oneSignalBody.filters = [
      { field: 'tag', key: 'role', relation: '=', value: 'driver' },
      { operator: 'AND' },
      { field: 'tag', key: 'driver_online', relation: '=', value: 'true' },
    ];
  } else if (audience) {
    oneSignalBody.filters = [
      { field: 'tag', key: 'role', relation: '=', value: audience },
    ];
  } else {
    return jsonResponse(
      { ok: false, error: 'Informe externalUserIds, targetAudience ou targetRole para segmentar o push.' },
      400
    );
  }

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

    if (url.pathname === '/api/onesignal/send' && request.method === 'POST') {
      return handleOneSignalSend(request, env);
    }

    return env.ASSETS.fetch(request);
  },
};
