import { useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { isMedianApp } from '../services/medianBridge';
import type { UserRole } from '../types';

interface PushOptInBannerProps {
  role: UserRole;
  onEnablePush: () => Promise<void>;
}

export function PushOptInBanner({ role, onEnablePush }: PushOptInBannerProps) {
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);

  const runningInsideMedian = isMedianApp();
  const supportsBrowserNotif = typeof window !== 'undefined' && 'Notification' in window;
  const permission = supportsBrowserNotif ? Notification.permission : 'unsupported';

  // Only show in web/PWA browsers when permission has not been decided yet.
  // Inside Median Android, native push permission is handled by the OneSignal SDK directly.
  if (dismissed || runningInsideMedian || !supportsBrowserNotif || permission !== 'default') {
    return null;
  }

  const copy =
    role === 'driver'
      ? 'Ative as notificações push para receber chamadas de corrida na hora.'
      : 'Ative as notificações push para saber quando o motorista aceitar e chegar.';

  const handleActivate = async () => {
    setBusy(true);
    try {
      await onEnablePush();
      setDismissed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-blue-50 border-b border-blue-200 px-4 py-2.5 text-xs text-blue-950">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <BellRing className="w-4 h-4 text-[#2563EB] shrink-0" />
          <span className="truncate font-medium">{copy}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={handleActivate}
            className="min-h-[32px] px-3 rounded-lg bg-[#2563EB] text-white font-semibold hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            {busy ? 'Ativando...' : 'Ativar alertas'}
          </button>
          <button
            type="button"
            aria-label="Fechar aviso de notificações"
            onClick={() => setDismissed(true)}
            className="p-1 text-blue-700 hover:text-blue-950"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
