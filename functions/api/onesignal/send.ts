/**
 * Cloudflare Pages Edge Function: POST /api/onesignal/send
 *
 * Secure server-side proxy for OneSignal REST API v1.
 * Configure ONESIGNAL_APP_ID and ONESIGNAL_REST_API_KEY in Cloudflare Pages:
 * Dashboard -> Pages -> piramobi-beta -> Settings -> Environment Variables (Encrypted).
 */

interface Env {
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

export const onRequestPost = async (context: {
  request: Request;
  env: Env;
}): Promise<Response> => {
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

  let payload: OneSignalRequestBody;
  try {
    payload = (await context.request.json()) as OneSignalRequestBody;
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

  const oneSignalBody: Record<string, unknown> = {
    app_id: appId,
    target_channel: 'push',
    headings: { pt: title, en: title },
    contents: { pt: body, en: body },
    url: new URL(context.request.url).origin,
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
