import { useState } from 'react';
import { BellRing, CheckCircle2, Send } from 'lucide-react';
import { isMedianApp } from '../services/medianBridge';
import type { PushTokenRecord } from '../types';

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

  const runningInApp = isMedianApp();
  const browserPermission =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported';

  const isEnabled = runningInApp || browserPermission === 'granted' || pushTokens.length > 0;

  const handleActivate = async () => {
    setFeedback(null);
    setBusy(true);
    try {
      await onRegisterWebPush();
      setFeedback({
        type: 'ok',
        text:
          browserPermission === 'denied' && !runningInApp
            ? 'Permissão bloqueada no aparelho. Libere as notificações nas configurações do celular.'
            : 'Alertas de corrida ativados neste aparelho.',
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
    <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#0A0D14] text-white flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4 text-blue-400" />
          </div>
          <div>
            <h3 className="font-display text-sm font-bold text-[#0A0D14]">
              Alertas em tempo real
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Receba avisos instantâneos sobre novas corridas, chegada do motorista e atualizações.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleActivate}
            className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-[#0A0D14] active:scale-[0.98] transition-all whitespace-nowrap"
          >
            {isEnabled ? 'Notificações ativas' : 'Ativar notificações'}
          </button>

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
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200 text-xs text-slate-600">
        <CheckCircle2 className={`w-3.5 h-3.5 ${isEnabled ? 'text-emerald-600' : 'text-slate-400'}`} />
        <span>
          {isEnabled
            ? 'Este aparelho está pronto para receber alertas do PiraMobi.'
            : 'Toque em "Ativar notificações" para receber alertas de corrida.'}
        </span>
      </div>
    </div>
  );
}
