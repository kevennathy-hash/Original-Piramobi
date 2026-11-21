import { useState } from 'react';
import { BellRing, CheckCircle2, Lock, Send } from 'lucide-react';
import { isMedianApp } from '../services/medianBridge';
import type { PushTokenRecord } from '../types';
import {
  evaluatePushProtectionState,
  isPushLockedInStorage,
  lockPushInStorage,
  type BrowserPushPermission,
} from '../utils/pushLock';

interface PushNotificationPanelProps {
  pushTokens: PushTokenRecord[];
  onRegisterWebPush: () => Promise<void>;
  onRegisterExpoToken: (deviceId: string) => Promise<void>;
  onSendTestPush: () => Promise<{ ok: boolean; message: string }>;
}

export function PushNotificationPanel({
  pushTokens,
  onRegisterWebPush,
  onSendTestPush,
}: PushNotificationPanelProps) {
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [justLocked, setJustLocked] = useState(false);

  const runningInApp = isMedianApp();
  const browserPermission: BrowserPushPermission =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported';

  const { isEnabled, isLocked } = evaluatePushProtectionState({
    runningInMedianApp: runningInApp,
    browserPermission,
    hasRegisteredToken: pushTokens.length > 0,
    storedLockFlag: isPushLockedInStorage() || justLocked,
  });

  const handleActivate = async () => {
    if (isEnabled && isLocked) return;
    setFeedback(null);
    setBusy(true);
    try {
      await onRegisterWebPush();
      const grantedNow =
        runningInApp ||
        (typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted');
      if (grantedNow) {
        lockPushInStorage();
        setJustLocked(true);
      }
      setFeedback({
        type: browserPermission === 'denied' && !runningInApp ? 'error' : 'ok',
        text:
          browserPermission === 'denied' && !runningInApp
            ? 'Permissão bloqueada no aparelho. Libere as notificações nas configurações do navegador ou celular.'
            : 'Alertas ativados permanentemente neste aparelho. Não podem ser desativados dentro do app.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTestPush = async () => {
    setFeedback(null);
    setBusy(true);
    try {
      const result = await onSendTestPush();
      setFeedback({ type: result.ok ? 'ok' : 'error', text: result.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-4 sm:p-5 rounded-2xl pm-subcard border space-y-3.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-400 flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-display text-sm font-bold">
              Alertas em tempo real
            </h3>
            <p className="text-xs pm-text-muted mt-0.5">
              Avisos instantâneos de novas corridas, aceitação e chegada do motorista.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isEnabled ? (
            <div
              data-testid="push-locked-status"
              className="min-h-[40px] px-3.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap select-none"
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Ativo (protegido)</span>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={handleActivate}
              data-testid="push-activate-btn"
              className="min-h-[40px] px-3.5 rounded-xl border pm-input text-xs font-semibold active:scale-[0.98] transition-all whitespace-nowrap"
            >
              {busy ? 'Ativando...' : 'Ativar notificações'}
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={handleTestPush}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] disabled:opacity-60 active:scale-[0.98] transition-all flex items-center gap-1.5 whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            Testar alerta
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3 rounded-xl text-xs border ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex items-center gap-1.5 pt-2 border-t pm-divider text-xs pm-text-muted">
        <CheckCircle2
          className={`w-3.5 h-3.5 shrink-0 ${
            isEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
          }`}
        />
        <span>
          {isEnabled
            ? 'Notificações ativadas permanentemente. Não é possível desativar alertas dentro do aplicativo.'
            : 'Toque em "Ativar notificações" para habilitar alertas obrigatórios de corrida.'}
        </span>
      </div>
    </div>
  );
}
