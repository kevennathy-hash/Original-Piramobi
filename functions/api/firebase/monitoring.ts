import {
  buildFirebaseMonitoringReport,
  verifyFirebaseAdminBearer,
  type ServerMonitoringEnv,
} from '../../../src/services/cloudMonitoringServer';

interface Env extends ServerMonitoringEnv {
  ONESIGNAL_APP_ID?: string;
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

export const onRequestGet = async (context: {
  request: Request;
  env: Env;
}): Promise<Response> => {
  const authResult = await verifyFirebaseAdminBearer(
    context.request.headers.get('Authorization'),
    context.env.FIREBASE_WEB_API_KEY
  );
  if (!authResult.ok) {
    return jsonResponse({ ok: false, error: authResult.error }, authResult.status);
  }

  const url = new URL(context.request.url);
  const report = await buildFirebaseMonitoringReport({
    periodParam: url.searchParams.get('period'),
    env: context.env,
  });

  return jsonResponse(report as unknown as Record<string, unknown>, 200);
};
