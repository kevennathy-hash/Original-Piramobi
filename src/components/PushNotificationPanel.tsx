import React, { useState } from 'react';
import { BellRing, CheckCircle2, Send, Smartphone } from 'lucide-react';
import { isValidExpoPushToken } from '../services/expoPush';
import type { PushTokenRecord } from '../types';

interface PushNotificationPanelProps {
  pushTokens: PushTokenRecord[];
  onRegisterWebPush: () => Promise<void>;
  onRegisterExpoToken: (expoToken: string) => Promise<void>;
  onSendTestPush: () => Promise<{ ok: boolean; message: string }>;
}

export function PushNotificationPanel({
  pushTokens,
  onRegisterWebPush,
  onRegisterExpoToken,
  onSendTestPush,
}: PushNotificationPanelProps) {
  const [expoTokenInput, setExpoTokenInput] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const browserPermission =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported';

  const androidTokens = pushTokens.filter((t) => t.platform === 'android' && t.active);

  const handleSaveExpoToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const trimmed = expoTokenInput.trim();
    if (!isValidExpoPushToken(trimmed)) {
      setFeedback({
        type: 'error',
        text: 'Formato inválido. O token gerado pelo Expo APK começa com ExponentPushToken[...].',
      });
      return;
    }
    setBusy(true);
    try {
      await onRegisterExpoToken(trimmed);
      setExpoTokenInput('');
      setFeedback({
        type: 'ok',
        text: 'Dispositivo Android (Expo) vinculado! As notificações de corrida serão enviadas para este APK.',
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
    <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#0A0D14] text-white flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4 text-blue-400" />
          </div>
          <div>
            <h3 className="font-display text-sm font-bold text-[#0A0D14]">
              Notificações Push (Expo APK + Navegador)
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Envio gratuito via Expo Push Service (FCM v1) no Android e alertas em tempo real no app.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setFeedback(null);
              await onRegisterWebPush();
              setFeedback({
                type: 'ok',
                text:
                  browserPermission === 'denied'
                    ? 'Permissão bloqueada no navegador. Libere nas configurações do site.'
                    : 'Notificações ativadas para este dispositivo.',
              });
            }}
            className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-[#0A0D14] hover:bg-slate-100 transition-colors whitespace-nowrap"
          >
            {browserPermission === 'granted' ? 'Navegador ativo' : 'Ativar no navegador'}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={handleTestPush}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            Enviar push de teste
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

      {/* Link Real Android APK Expo Push Token */}
      <form onSubmit={handleSaveExpoToken} className="space-y-2">
        <label
          htmlFor="expo-push-token-input"
          className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
        >
          <Smartphone className="w-3.5 h-3.5 text-[#2563EB]" />
          Vincular token do APK Android (Expo Push)
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            id="expo-push-token-input"
            type="text"
            value={expoTokenInput}
            onChange={(e) => setExpoTokenInput(e.target.value)}
            placeholder="ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]"
            className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-xs font-mono focus:outline-none focus:border-[#2563EB]"
          />
          <button
            type="submit"
            disabled={busy || !expoTokenInput.trim()}
            className="min-h-[42px] px-4 rounded-xl bg-[#0A0D14] text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            Vincular APK
          </button>
        </div>
      </form>

      {/* Registered Devices Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 text-xs text-slate-600">
        <span className="flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          <strong>{pushTokens.length}</strong> dispositivo{pushTokens.length === 1 ? '' : 's'}{' '}
          registrado{pushTokens.length === 1 ? '' : 's'} ({androidTokens.length} Android Expo)
        </span>
        <span className="font-mono text-[11px] text-slate-500">
          Canal Android: piramobi-corridas
        </span>
      </div>

      {pushTokens.length > 0 && (
        <div className="space-y-1.5">
          {pushTokens.slice(0, 4).map((tok) => (
            <div
              key={tok.id}
              className="px-3 py-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2 text-[11px]"
            >
              <span className="font-semibold text-[#0A0D14] uppercase">
                {tok.platform === 'android' ? 'Android (Expo APK)' : tok.platform}
              </span>
              <span className="font-mono text-slate-500 truncate max-w-[240px]">
                {tok.token}
              </span>
            </div>
          ))}
        </div>
      )}

      <details className="text-xs text-slate-600">
        <summary className="cursor-pointer font-semibold text-[#2563EB] hover:underline">
          Como gerar o APK Android com Push ativo no Expo (EAS Build)
        </summary>
        <ol className="list-decimal list-inside space-y-1 mt-2 text-[11px] leading-relaxed text-slate-600">
          <li>
            No Firebase Console, adicione o app Android{' '}
            <code className="font-mono bg-white px-1 py-0.5 rounded border border-slate-200">
              com.piramobi.app
            </code>{' '}
            e baixe o <code className="font-mono bg-white px-1 py-0.5 rounded border border-slate-200">google-services.json</code> para a raiz do projeto.
          </li>
          <li>
            No terminal, rode{' '}
            <code className="font-mono bg-white px-1 py-0.5 rounded border border-slate-200">
              eas credentials
            </code>{' '}
            (Android → Push Notifications / FCM v1) e envie a chave de conta de serviço do Firebase.
          </li>
          <li>
            Gere o APK com{' '}
            <code className="font-mono bg-white px-1 py-0.5 rounded border border-slate-200">
              eas build --platform android --profile preview
            </code>
            . O app solicitará permissão automaticamente e enviará o{' '}
            <code className="font-mono">ExponentPushToken</code> para o Firestore.
          </li>
        </ol>
      </details>
    </div>
  );
}
