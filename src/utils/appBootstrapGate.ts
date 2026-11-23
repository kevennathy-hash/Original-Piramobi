import type { AppEnvironmentMode, DriverProfile, UserProfile } from '../types';
import { canDriverOperate } from './driverApproval';
import { isUserCurrentlyRestricted } from './moderation';

export type AppGateScreen =
  | 'splash'
  | 'login'
  | 'complete_profile'
  | 'restricted'
  | 'driver_pending'
  | 'workspace';

export interface AppBootstrapGateInput {
  envMode: AppEnvironmentMode | null;
  authSettled: boolean;
  hasAuthUser: boolean;
  profileChecked: boolean;
  profileFetchError?: boolean;
  user: UserProfile | null;
  driverProfileChecked: boolean;
  driver: DriverProfile | null;
  nowMs?: number;
}

/**
 * Resolves which top-level screen App should render without flashing
 * AuthOnboarding or DriverPendingApprovalScreen while initial Firebase Auth
 * or Firestore profile documents are still hydrating.
 */
export function resolveAppBootstrapGate(input: AppBootstrapGateInput): AppGateScreen {
  const nowMs = input.nowMs ?? Date.now();

  if (input.envMode === 'sandbox') {
    if (!input.user) return 'splash';
    if (input.user.role !== 'admin' && isUserCurrentlyRestricted(input.user, nowMs)) {
      return 'restricted';
    }
    if (input.user.role === 'driver' && !canDriverOperate(input.driver, input.user, nowMs)) {
      return 'driver_pending';
    }
    return 'workspace';
  }

  // Firebase / cold startup: never show login before Auth persistence finishes settling
  if (!input.authSettled) {
    return 'splash';
  }

  // Only show login screen once auth is settled and there is genuinely no logged-in user
  if (!input.hasAuthUser) {
    return 'login';
  }

  // User is authenticated: wait on Splash until users/{uid} finishes loading
  if (!input.profileChecked) {
    return 'splash';
  }

  // On transient profile fetch failure, stay on splash/retry state rather than prompting CompleteProfile
  if (input.profileFetchError && !input.user) {
    return 'splash';
  }

  // First-time Google sign-in where users/{uid} genuinely does not exist yet
  if (!input.user) {
    return 'complete_profile';
  }

  if (input.user.role !== 'admin' && isUserCurrentlyRestricted(input.user, nowMs)) {
    return 'restricted';
  }

  // Driver security gate: wait for drivers/{uid} before deciding pending vs workspace
  if (input.user.role === 'driver') {
    if (!input.driverProfileChecked) {
      return 'splash';
    }
    if (!canDriverOperate(input.driver, input.user, nowMs)) {
      return 'driver_pending';
    }
  }

  return 'workspace';
}
