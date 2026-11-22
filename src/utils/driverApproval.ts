import type { DriverApprovalStatus, DriverProfile, UserProfile } from '../types';
import { isUserCurrentlyRestricted } from './moderation';

export const DEFAULT_INITIAL_DRIVER_APPROVAL: DriverApprovalStatus = 'pending_approval';

export const DRIVER_APPROVAL_TITLE = 'Cadastro em análise.';

export const DRIVER_APPROVAL_PENDING_MESSAGE =
  'Seu cadastro foi recebido com sucesso! Nossa equipe está analisando suas informações. Assim que seu cadastro for aprovado, você receberá uma notificação e poderá começar a utilizar o PiraMobi.';

export const DRIVER_APPROVED_PUSH_TITLE = 'Cadastro aprovado no PiraMobi!';

export const DRIVER_APPROVED_PUSH_BODY =
  'Parabéns! Seu cadastro no PiraMobi foi aprovado. Agora você já pode ficar online e começar a receber corridas!';

export const DRIVER_APPROVAL_STATUS_LABELS: Record<DriverApprovalStatus, string> = {
  pending_approval: 'Aguardando aprovação',
  approved: 'Aprovado',
  rejected: 'Rejeitado',
  correction_requested: 'Correção solicitada',
};

export function normalizeDriverApprovalStatus(
  status?: DriverApprovalStatus
): DriverApprovalStatus {
  if (
    status === 'approved' ||
    status === 'rejected' ||
    status === 'correction_requested' ||
    status === 'pending_approval'
  ) {
    return status;
  }
  return 'pending_approval';
}

export function isDriverApproved(
  driver: Pick<DriverProfile, 'approvalStatus'> | null | undefined
): boolean {
  if (!driver) return false;
  return driver.approvalStatus === 'approved';
}

export function canDriverOperate(
  driver: Pick<DriverProfile, 'approvalStatus'> | null | undefined,
  user: Pick<
    UserProfile,
    'active' | 'moderationStatus' | 'moderationStartsAt' | 'moderationEndsAt'
  > | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!isDriverApproved(driver)) return false;
  if (!user) return false;
  return !isUserCurrentlyRestricted(user, nowMs);
}

export function getApprovalPushPayload(params: {
  driverId: string;
  reviewedAt?: string;
}) {
  const version = (params.reviewedAt || 'v1').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  return {
    eventType: 'driver_approved' as const,
    title: DRIVER_APPROVED_PUSH_TITLE,
    body: DRIVER_APPROVED_PUSH_BODY,
    externalUserIds: [params.driverId],
    idempotencyKey: `driver_approved_${params.driverId}_${version}`,
  };
}
