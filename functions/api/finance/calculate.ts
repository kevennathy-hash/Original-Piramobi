/**
 * Cloudflare Pages Edge Function: POST /api/finance/calculate
 *
 * Server-side deterministic calculation of PiraMobi 10% commission and driver net earnings.
 * Requires a valid Firebase ID token in Authorization Bearer header.
 */

import { verifyFirebaseUserBearer } from '../../../src/services/cloudMonitoringServer';
import {
  calculateRideFinancialSplit,
  DEFAULT_COMMISSION_PERCENT,
  formatCompetenceMonth,
  getCommissionRecordId,
} from '../../../src/utils/driverFinance';

interface Env {
  FIREBASE_WEB_API_KEY?: string;
}

interface FinanceCalculateBody {
  rideId?: unknown;
  grossAmount?: unknown;
  commissionRate?: unknown;
  completedAt?: unknown;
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
  const authResult = await verifyFirebaseUserBearer(
    context.request.headers.get('Authorization'),
    context.env.FIREBASE_WEB_API_KEY
  );
  if (!authResult.ok) {
    return jsonResponse({ ok: false, error: authResult.error }, authResult.status);
  }

  let body: FinanceCalculateBody;
  try {
    body = (await context.request.json()) as FinanceCalculateBody;
  } catch {
    return jsonResponse({ ok: false, error: 'JSON inválido na requisição.' }, 400);
  }

  const rideId = typeof body.rideId === 'string' ? body.rideId.trim().slice(0, 120) : '';
  const grossAmount = typeof body.grossAmount === 'number' ? body.grossAmount : Number(body.grossAmount);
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
};
