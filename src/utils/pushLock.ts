export const PUSH_LOCK_STORAGE_KEY = 'piramobi_push_locked_v1';
export const PUSH_PROMPT_SEEN_KEY = 'piramobi_push_prompt_seen_v1';

export type BrowserPushPermission = 'default' | 'granted' | 'denied' | 'unsupported';

export interface PushProtectionState {
  isEnabled: boolean;
  isLocked: boolean;
  canPromptFirstEntry: boolean;
}

/**
 * Determines whether push notifications are already active and locked against
 * disabling inside the app, and whether the first-entry prompt should be shown.
 */
export function evaluatePushProtectionState(params: {
  runningInMedianApp: boolean;
  browserPermission: BrowserPushPermission;
  hasRegisteredToken: boolean;
  storedLockFlag: boolean;
}): PushProtectionState {
  const { runningInMedianApp, browserPermission, hasRegisteredToken, storedLockFlag } = params;

  const isEnabled =
    runningInMedianApp ||
    browserPermission === 'granted' ||
    (hasRegisteredToken && browserPermission !== 'denied') ||
    (storedLockFlag && browserPermission !== 'denied');

  // Once accepted/enabled, notifications remain permanently locked inside the app.
  const isLocked = isEnabled || storedLockFlag;

  // Show first-entry modal/prompt when browser permission has not been decided yet
  // and the user has not already locked push acceptance.
  const canPromptFirstEntry =
    !runningInMedianApp && browserPermission === 'default' && !storedLockFlag;

  return {
    isEnabled,
    isLocked,
    canPromptFirstEntry,
  };
}

export function isPushLockedInStorage(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(PUSH_LOCK_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function lockPushInStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PUSH_LOCK_STORAGE_KEY, '1');
    window.localStorage.setItem(PUSH_PROMPT_SEEN_KEY, '1');
  } catch {
    // Ignore storage quota errors
  }
}
