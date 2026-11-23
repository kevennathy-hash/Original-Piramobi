import type { AppEnvironmentMode, UserRole } from '../types';

export const DEFAULT_MAINTENANCE_MESSAGE =
  'O PiraMobi está passando por uma manutenção e atualização neste momento para melhorar sua experiência. Voltaremos em instantes!';

export interface AdminIdentityInput {
  envMode: AppEnvironmentMode | null;
  userRole?: UserRole | null;
  userEmail?: string | null;
  adminEmail: string;
  sandboxAdminSession?: boolean;
}

/**
 * Only genuine Administrators (authenticated Admin in Firebase or an Admin-initiated Sandbox session)
 * are allowed to switch between Cliente (passenger), Motorista (driver), and Admin modes.
 * Regular passengers and drivers are strictly locked to their own workspace.
 */
export function isAdminIdentity(input: AdminIdentityInput): boolean {
  if (!input.envMode) return false;
  if (input.envMode === 'firebase') {
    if (input.userRole === 'admin') return true;
    const normalizedEmail = (input.userEmail || '').trim().toLowerCase();
    const normalizedAdmin = input.adminEmail.trim().toLowerCase();
    return Boolean(normalizedEmail && normalizedAdmin && normalizedEmail === normalizedAdmin);
  }
  return Boolean(input.sandboxAdminSession || input.userRole === 'admin');
}

export function canSwitchAppModes(input: AdminIdentityInput): boolean {
  return isAdminIdentity(input);
}

export function resolveEffectiveActiveRole(params: {
  isAdminSession: boolean;
  actualRole: UserRole;
  requestedViewRole?: UserRole | null;
}): UserRole {
  if (!params.isAdminSession) {
    return params.actualRole === 'admin' ? 'passenger' : params.actualRole;
  }
  if (
    params.requestedViewRole === 'passenger' ||
    params.requestedViewRole === 'driver' ||
    params.requestedViewRole === 'admin'
  ) {
    return params.requestedViewRole;
  }
  return params.actualRole;
}

export function shouldShowMaintenanceScreen(params: {
  maintenanceMode?: boolean;
  viewedRole: UserRole;
}): boolean {
  if (!params.maintenanceMode) return false;
  return params.viewedRole === 'passenger' || params.viewedRole === 'driver';
}

export function formatMaintenanceMessage(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  return trimmed.length > 0 ? trimmed.slice(0, 300) : DEFAULT_MAINTENANCE_MESSAGE;
}

export function resolveInitialSandboxBootstrap(search: string): {
  autostart: boolean;
  initialRole: UserRole;
  isAdminSession: boolean;
} {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const autostart = params.get('autostart') === '1';
  const roleParam = params.get('role');
  if (roleParam === 'passenger' || roleParam === 'driver') {
    return {
      autostart,
      initialRole: roleParam,
      isAdminSession: false,
    };
  }
  return {
    autostart,
    initialRole: 'admin',
    isAdminSession: true,
  };
}
