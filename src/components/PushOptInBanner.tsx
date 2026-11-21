import { useState } from 'react';
import { BellRing } from 'lucide-react';
import { isMedianApp } from '../services/medianBridge';
import type { UserRole } from '../types';
import {
  evaluatePushProtectionState,
  isPushLockedInStorage,
  lockPushInStorage,
  type BrowserPushPermission,
} from '../utils/pushLock';

interface PushOptInBannerProps {
  role: UserRole;
  onEnablePush: () => Promise<void>;
}

export function PushOptInBanner({ role, onEnablePush }: PushOptInBannerProps) {
  const [busy, setBusy] = useState(false);
  const [activatedNow, setActivatedNow] = useState(false);

  const runningInsideMedian = isMedianApp();
  const supportsBrowserNotif = typeof window !== 'undefined' && 'Notification' in window;
  const permission: BrowserPushPermission = supportsBrowserNotif
    ? Notification.permission
    : 'unsupported';

  const { canPromptFirstEntry } = evaluatePushProtectionState({
    runningInMedianApp: runningInsideMedian,
    browserPermission: permission,
    hasRegisteredToken: false,
    storedLockFlag: isPushLockedInStorage(),
  });

  if (activatedNow || !canPromptFirstEntry) {
    return null;
  }

  const copy =
    role === 'driver'
      ? 'Ative as notificações para receber chamadas de corrida na hora.'
      : 'Ative as notificações para acompanhar quando o motorista aceitar e chegar.';

  const handleActivate = async () => {
    setBusy(true);
    try {
      await onEnablePush();
      if (supportsBrowserNotif && Notification.permission === 'granted') {
        lockPushInStorage();
        setActivatedNow(true);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-[#16233B] border-b border-[#283B5E] px-4 py-2.5 text-xs text-slate-100">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <BellRing className="w-4 h-4 text-blue-400 shrink-0" />
          <span className="truncate font-medium">{copy}</span>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={handleActivate}
          className="min-h-[34px] px-3.5 rounded-lg bg-[#2563EB] text-white font-semibold hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
        >
          {busy ? 'Ativando...' : 'Ativar alertas'}
        </button>
      </div>
    </div>
  );
}
