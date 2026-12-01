import type {
  DriverCommissionRecord,
  PaymentMethod,
  RatingRecord,
  Ride,
  RideStatus,
  UserRatingSummary,
  VehicleCategory,
} from '../types';
import {
  calculateRideFinancialSplit,
  DEFAULT_COMMISSION_PERCENT,
  formatCompetenceMonth,
  getCommissionRecordId,
} from './driverFinance';
import {
  isOfflineOrNetworkError,
  isPermissionDeniedError,
  isRideUnavailableOrTerminalError,
} from './rideResponseActions';

function cleanBoundedText(raw: unknown, fallback: string, maxLen: number): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return fallback.slice(0, maxLen);
  return trimmed.slice(0, maxLen);
}

export interface SanitizedCommissionScalarPayload {
  id: string;
  rideId: string;
  driverId: string;
  driverName: string;
  passengerName: string;
  originAddress: string;
  destinationAddress: string;
  vehicleType: VehicleCategory;
  paymentMethod: PaymentMethod;
  competenceMonth: string;
  grossAmount: number;
  commissionRate: number;
  commissionAmount: number;
  netAmount: number;
  status: 'pending';
}

/**
 * Builds a sanitized scalar commission payload matching all firestore.rules
 * `isValidDriverCommission` string length, bounds, and arithmetic constraints.
 */
export function buildCommissionScalarPayload(params: {
  ride: Pick<
    Ride,
    | 'id'
    | 'driverId'
    | 'driverName'
    | 'passengerName'
    | 'origin'
    | 'destination'
    | 'vehicleType'
    | 'paymentMethod'
    | 'estimatedPrice'
    | 'finalPrice'
  >;
  authoritativeGrossAmount?: number;
  commissionRate?: number;
  completedAtIso: string;
}): SanitizedCommissionScalarPayload {
  const { ride } = params;
  const driverId = (ride.driverId || '').trim();
  if (!driverId) {
    throw new Error('Corrida sem motorista vinculado não pode gerar comissão.');
  }

  const grossRaw =
    typeof params.authoritativeGrossAmount === 'number' &&
    Number.isFinite(params.authoritativeGrossAmount) &&
    params.authoritativeGrossAmount >= 0
      ? params.authoritativeGrossAmount
      : typeof ride.finalPrice === 'number' &&
          Number.isFinite(ride.finalPrice) &&
          ride.finalPrice >= 0
        ? ride.finalPrice
        : ride.estimatedPrice;

  const split = calculateRideFinancialSplit(
    grossRaw,
    params.commissionRate ?? DEFAULT_COMMISSION_PERCENT
  );

  return {
    id: getCommissionRecordId(ride.id),
    rideId: ride.id.trim(),
    driverId,
    driverName: cleanBoundedText(ride.driverName, 'Motorista PiraMobi', 100),
    passengerName: cleanBoundedText(ride.passengerName, 'Passageiro', 100),
    originAddress: cleanBoundedText(ride.origin?.address, 'Pirapemas - MA', 240),
    destinationAddress: cleanBoundedText(ride.destination?.address, 'Destino', 240),
    vehicleType: ride.vehicleType === 'moto' ? 'moto' : 'car',
    paymentMethod: ride.paymentMethod === 'cash' ? 'cash' : 'pix',
    competenceMonth: formatCompetenceMonth(params.completedAtIso),
    grossAmount: split.grossAmount,
    commissionRate: split.commissionRate,
    commissionAmount: split.commissionAmount,
    netAmount: split.netAmount,
    status: 'pending',
  };
}

export type AtomicCompletionDecision =
  | { action: 'complete_and_record' }
  | { action: 'recover_finance' }
  | { action: 'noop_already_recorded' };

/**
 * Resolves the idempotent atomic state transition for completing a ride and
 * recording its financial ledger entry.
 */
export function resolveAtomicRideCompletionDecision(params: {
  callerUid: string;
  isVerifiedAdmin?: boolean;
  rideDriverId?: string | null;
  rideStatus: RideStatus;
  commissionExists: boolean;
}): AtomicCompletionDecision {
  const uid = params.callerUid.trim();
  if (!uid) {
    throw new Error(
      'Sua sessão de autenticação expirou. Faça login novamente para finalizar a corrida.'
    );
  }
  const assignedDriver = (params.rideDriverId || '').trim();
  if (!params.isVerifiedAdmin && (!assignedDriver || assignedDriver !== uid)) {
    throw new Error('Somente o motorista responsável por esta corrida pode finalizá-la.');
  }

  if (params.rideStatus === 'cancelled' || params.rideStatus === 'expired') {
    throw new Error('Esta corrida foi cancelada ou expirada e não pode ser finalizada.');
  }

  if (params.rideStatus === 'completed') {
    return params.commissionExists
      ? { action: 'noop_already_recorded' }
      : { action: 'recover_finance' };
  }

  if (params.rideStatus !== 'in_progress') {
    throw new Error(
      'Inicie a viagem com o passageiro embarcado antes de finalizar a corrida.'
    );
  }

  return { action: 'complete_and_record' };
}

export function computeNextDriverTotals(
  current: { totalRides?: unknown; totalEarnings?: unknown } | null | undefined,
  netAmount: number
): { totalRides: number; totalEarnings: number } {
  const prevRidesRaw = Number(current?.totalRides ?? 0);
  const prevRides = Number.isFinite(prevRidesRaw) && prevRidesRaw >= 0 ? Math.round(prevRidesRaw) : 0;
  const prevEarningsRaw = Number(current?.totalEarnings ?? 0);
  const prevEarnings =
    Number.isFinite(prevEarningsRaw) && prevEarningsRaw >= 0 ? prevEarningsRaw : 0;
  const safeNet = Number.isFinite(netAmount) && netAmount >= 0 ? netAmount : 0;
  return {
    totalRides: prevRides + 1,
    totalEarnings: Number((prevEarnings + safeNet).toFixed(2)),
  };
}

export interface RatingValidationResult {
  allowed: boolean;
  reason?: string;
  ratingId: string;
  targetUserId: string;
  safeScore: number;
}

/**
 * Validates bidirectional ride rating rules client-side prior to atomic Firestore transaction.
 */
export function validateBidirectionalRatingInput(params: {
  callerUid: string;
  rideId: string;
  raterRole: 'passenger' | 'driver';
  passengerId: string;
  driverId: string;
  rideStatus: RideStatus;
  ridePassengerId: string;
  rideDriverId?: string | null;
  score: number;
  alreadyRatedFlag?: boolean;
}): RatingValidationResult {
  const uid = params.callerUid.trim();
  const ratingId = `rat_${params.raterRole === 'driver' ? 'd' : 'p'}_${params.rideId.trim()}`;
  const targetUserId =
    params.raterRole === 'driver' ? params.ridePassengerId : (params.rideDriverId || params.driverId);

  if (!uid) {
    return {
      allowed: false,
      reason: 'Sua sessão de autenticação expirou. Faça login novamente para enviar a avaliação.',
      ratingId,
      targetUserId,
      safeScore: 5,
    };
  }

  if (!Number.isFinite(params.score) || params.score < 1 || params.score > 5) {
    return {
      allowed: false,
      reason: 'Selecione uma nota válida entre 1 e 5 estrelas.',
      ratingId,
      targetUserId,
      safeScore: 5,
    };
  }
  const safeScore = Math.min(5, Math.max(1, Math.round(params.score)));

  if (params.rideStatus !== 'completed') {
    return {
      allowed: false,
      reason: 'Somente corridas concluídas podem receber avaliações.',
      ratingId,
      targetUserId,
      safeScore,
    };
  }

  if (params.raterRole === 'passenger') {
    if (params.ridePassengerId !== uid || params.passengerId !== uid) {
      return {
        allowed: false,
        reason: 'Você só pode avaliar o motorista das corridas em que participou como passageiro.',
        ratingId,
        targetUserId,
        safeScore,
      };
    }
    if (!params.rideDriverId || params.rideDriverId !== params.driverId) {
      return {
        allowed: false,
        reason: 'Motorista da corrida inválido ou não atribuído.',
        ratingId,
        targetUserId,
        safeScore,
      };
    }
  } else {
    if (!params.rideDriverId || params.rideDriverId !== uid || params.driverId !== uid) {
      return {
        allowed: false,
        reason: 'Você só pode avaliar o passageiro das corridas em que atuou como motorista.',
        ratingId,
        targetUserId,
        safeScore,
      };
    }
    if (!params.ridePassengerId || params.ridePassengerId !== params.passengerId) {
      return {
        allowed: false,
        reason: 'Passageiro da corrida inválido.',
        ratingId,
        targetUserId,
        safeScore,
      };
    }
  }

  if (params.alreadyRatedFlag) {
    return {
      allowed: false,
      reason: 'Você já enviou sua avaliação para esta corrida.',
      ratingId,
      targetUserId,
      safeScore,
    };
  }

  return {
    allowed: true,
    ratingId,
    targetUserId,
    safeScore,
  };
}

export function computeUpdatedUserRatingSummary(
  existing:
    | {
        uid?: string;
        averageRating?: unknown;
        totalRatings?: unknown;
        lastRatingId?: unknown;
      }
    | null
    | undefined,
  params: {
    targetUserId: string;
    ratingId: string;
    score: number;
  }
): {
  changed: boolean;
  uid: string;
  averageRating: number;
  totalRatings: number;
  lastRatingId: string;
} {
  const safeScore = Math.min(5, Math.max(1, Math.round(params.score)));
  const prevCountRaw = Number(existing?.totalRatings ?? 0);
  const prevCount =
    Number.isFinite(prevCountRaw) && prevCountRaw > 0 ? Math.round(prevCountRaw) : 0;
  const prevAvgRaw = Number(existing?.averageRating ?? safeScore);
  const prevAvg =
    Number.isFinite(prevAvgRaw) && prevAvgRaw >= 1 && prevAvgRaw <= 5 ? prevAvgRaw : safeScore;

  if (
    existing &&
    typeof existing.lastRatingId === 'string' &&
    existing.lastRatingId === params.ratingId &&
    prevCount >= 1
  ) {
    return {
      changed: false,
      uid: params.targetUserId,
      averageRating: prevAvg,
      totalRatings: prevCount,
      lastRatingId: params.ratingId,
    };
  }

  if (!existing || prevCount === 0) {
    return {
      changed: true,
      uid: params.targetUserId,
      averageRating: safeScore,
      totalRatings: 1,
      lastRatingId: params.ratingId,
    };
  }

  const nextCount = prevCount + 1;
  const rawNextAvg = (prevAvg * prevCount + safeScore) / nextCount;
  const nextAvg = Math.min(5, Math.max(1, Number(rawNextAvg.toFixed(2))));
  return {
    changed: true,
    uid: params.targetUserId,
    averageRating: nextAvg,
    totalRatings: nextCount,
    lastRatingId: params.ratingId,
  };
}

/**
 * Resolves live display average & count from userRatings summary + received ratings list,
 * preventing frozen averages when ratings update or after login/logout.
 */
export function resolveLiveRatingStats(params: {
  summary?: UserRatingSummary | null;
  receivedRatings: Array<Pick<RatingRecord, 'score'>>;
  fallbackAverage?: number;
}): { average: number; count: number } {
  const listCount = params.receivedRatings.length;
  const summaryCount = params.summary?.totalRatings ?? 0;

  if (params.summary && summaryCount > 0 && summaryCount >= listCount) {
    return {
      average: params.summary.averageRating,
      count: summaryCount,
    };
  }

  if (listCount > 0) {
    const sum = params.receivedRatings.reduce((acc, r) => acc + r.score, 0);
    return {
      average: Number((sum / listCount).toFixed(2)),
      count: listCount,
    };
  }

  const fallback =
    typeof params.fallbackAverage === 'number' &&
    Number.isFinite(params.fallbackAverage) &&
    params.fallbackAverage > 0
      ? params.fallbackAverage
      : 5.0;

  return {
    average: fallback,
    count: 0,
  };
}

export function formatRideCompletionErrorBR(error: unknown): string {
  if (isOfflineOrNetworkError(error)) {
    return 'Sem conexão estável para finalizar a corrida no servidor. Verifique seu sinal e tente novamente.';
  }
  if (isPermissionDeniedError(error)) {
    return 'Não foi possível concluir a finalização e o registro financeiro no servidor por permissão insuficiente. Tente atualizar o app ou entrar novamente.';
  }
  if (isRideUnavailableOrTerminalError(error)) {
    return 'Esta corrida já foi encerrada ou não está mais em andamento.';
  }
  if (error instanceof Error && error.message && !error.message.trim().startsWith('{')) {
    return error.message;
  }
  return 'Não foi possível finalizar a corrida agora. Tente novamente em instantes.';
}

export function formatRatingErrorBR(error: unknown): string {
  if (isOfflineOrNetworkError(error)) {
    return 'Sem conexão com a internet para enviar sua avaliação. Tente novamente em instantes.';
  }
  if (isPermissionDeniedError(error)) {
    return 'Não foi possível salvar a avaliação no servidor. Verifique se a corrida foi concluída e se você é participante dela.';
  }
  if (error instanceof Error && error.message && !error.message.trim().startsWith('{')) {
    return error.message;
  }
  return 'Não foi possível enviar sua avaliação agora. Tente novamente.';
}

export function toDriverCommissionRecordFromScalar(
  scalar: SanitizedCommissionScalarPayload,
  completedAtIso: string
): DriverCommissionRecord {
  return {
    ...scalar,
    rideCompletedAt: completedAtIso,
    createdAt: completedAtIso,
    updatedAt: completedAtIso,
  };
}
