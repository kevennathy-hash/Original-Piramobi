import type {
  ModerationPenaltyType,
  ReportCategory,
  ReportRecord,
  ReportStatus,
  UserModerationStatus,
  UserProfile,
} from '../types';

export const REPORT_CATEGORY_LABELS: Record<ReportCategory, string> = {
  inappropriate_behavior: 'Comportamento inadequado',
  verbal_aggression: 'Agressão verbal',
  threats: 'Ameaças',
  harassment: 'Assédio',
  discrimination: 'Discriminação',
  disrespect: 'Falta de respeito',
  payment_issues: 'Problemas com pagamento',
  false_information: 'Informações falsas',
  app_misuse: 'Uso indevido do aplicativo',
  other: 'Outro motivo',
};

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  open: 'Recebida',
  in_review: 'Em análise',
  upheld: 'Procedente',
  dismissed: 'Improcedente',
  archived: 'Arquivada',
};

export const PENALTY_TYPE_LABELS: Record<ModerationPenaltyType, string> = {
  warning: 'Advertência',
  temporary_block: 'Bloqueio temporário',
  suspension: 'Suspensão por período determinado',
  permanent_ban: 'Banimento definitivo',
};

export const USER_MODERATION_STATUS_LABELS: Record<UserModerationStatus, string> = {
  active: 'Regular',
  warned: 'Advertido',
  temporarily_blocked: 'Bloqueio temporário',
  suspended: 'Suspenso',
  banned: 'Banido definitivamente',
};

function parseIsoMs(iso?: string): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Evaluates whether a user is currently restricted from accessing operational features
 * (requesting rides, accepting rides, going online) based on active status and penalty windows.
 * Note: 'warned' does not restrict access; 'temporarily_blocked' and 'suspended' respect [startsAt, endsAt).
 */
export function isUserCurrentlyRestricted(
  user:
    | Pick<
        UserProfile,
        'active' | 'moderationStatus' | 'moderationStartsAt' | 'moderationEndsAt'
      >
    | null
    | undefined,
  nowMs = Date.now()
): boolean {
  if (!user) return true;
  const status = user.moderationStatus;

  if (status === 'banned') return true;

  if (status === 'temporarily_blocked' || status === 'suspended') {
    const startMs = parseIsoMs(user.moderationStartsAt);
    const endMs = parseIsoMs(user.moderationEndsAt);
    if (startMs !== null && nowMs < startMs) {
      return false;
    }
    if (endMs !== null && nowMs >= endMs) {
      return false;
    }
    return true;
  }

  return user.active === false;
}

export function validatePenaltyInput(params: {
  penaltyType: ModerationPenaltyType;
  reason: string;
  startsAt?: string;
  endsAt?: string;
  permanentBanConfirmed?: boolean;
}): { valid: boolean; error?: string } {
  if (params.reason.trim().length < 5) {
    return {
      valid: false,
      error: 'Informe um motivo detalhado (mínimo 5 caracteres) para registrar na trilha de auditoria.',
    };
  }

  if (params.penaltyType === 'temporary_block' || params.penaltyType === 'suspension') {
    const startMs = parseIsoMs(params.startsAt);
    const endMs = parseIsoMs(params.endsAt);
    if (startMs === null || endMs === null) {
      return {
        valid: false,
        error: 'Informe data e horário de início e término para bloqueio temporário ou suspensão.',
      };
    }
    if (endMs <= startMs) {
      return {
        valid: false,
        error: 'A data e horário de término devem ser posteriores ao início.',
      };
    }
  }

  if (params.penaltyType === 'permanent_ban' && !params.permanentBanConfirmed) {
    return {
      valid: false,
      error: 'O banimento definitivo exige confirmação adicional do administrador.',
    };
  }

  return { valid: true };
}

export function mapPenaltyToUserModeration(params: {
  penaltyType: ModerationPenaltyType;
  reason: string;
  startsAt?: string;
  endsAt?: string;
  adminId: string;
  nowIso?: string;
}): {
  active: boolean;
  moderationStatus: UserModerationStatus;
  moderationReason: string;
  moderationStartsAt?: string;
  moderationEndsAt?: string;
  moderationUpdatedAt: string;
  moderationUpdatedBy: string;
} {
  const nowIso = params.nowIso || new Date().toISOString();
  const cleanReason = params.reason.trim().slice(0, 300);

  if (params.penaltyType === 'warning') {
    return {
      active: true,
      moderationStatus: 'warned',
      moderationReason: cleanReason,
      moderationUpdatedAt: nowIso,
      moderationUpdatedBy: params.adminId,
    };
  }

  if (params.penaltyType === 'permanent_ban') {
    return {
      active: false,
      moderationStatus: 'banned',
      moderationReason: cleanReason,
      moderationStartsAt: nowIso,
      moderationUpdatedAt: nowIso,
      moderationUpdatedBy: params.adminId,
    };
  }

  return {
    active: false,
    moderationStatus:
      params.penaltyType === 'temporary_block' ? 'temporarily_blocked' : 'suspended',
    moderationReason: cleanReason,
    moderationStartsAt: params.startsAt || nowIso,
    moderationEndsAt: params.endsAt,
    moderationUpdatedAt: nowIso,
    moderationUpdatedBy: params.adminId,
  };
}

export function filterReports(
  reports: ReportRecord[],
  filters: {
    category?: ReportCategory | 'all';
    status?: ReportStatus | 'all';
  }
): ReportRecord[] {
  return reports.filter((r) => {
    if (filters.category && filters.category !== 'all' && r.category !== filters.category) {
      return false;
    }
    if (filters.status && filters.status !== 'all' && r.status !== filters.status) {
      return false;
    }
    return true;
  });
}

export function sanitizeEvidenceText(raw: string): string {
  return raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 500);
}
